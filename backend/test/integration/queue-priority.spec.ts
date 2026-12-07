import http from 'node:http'
import { PrismaClient } from '@prisma/client'
import { loadEnv } from '../../src/config/env'
import { OutboxService } from '../../src/common/outbox/outbox.service'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { EventRouter } from '../../src/worker/event-router'
import { collectQueueStats, type QueueStats } from '../../src/worker/queue-monitor'
import { startWorker } from '../../src/worker'
import { CapturingSmsSender } from './helpers'

/**
 * Phase 24: emergency work must not wait behind ordinary work, and the backlog must be measurable.
 * SYNTHETIC LOAD ONLY (events of type `test.*` and an `emergency.*` event nobody handles): the numbers printed as `[perf]` are
 * measurements on a developer machine, not a service-level claim.
 */
jest.setTimeout(60_000)
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
let worker: Awaited<ReturnType<typeof startWorker>>
let prisma: PrismaService
const outbox = new OutboxService()
const seen: { type: string; at: number }[] = []
let failures = 0
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const SLOW_MS = 150
const BACKLOG = 240

beforeAll(async () => {
  const router = new EventRouter()
    .on('test.slow.event', async () => { await sleep(SLOW_MS); seen.push({ type: 'slow', at: Date.now() }) })
    .on('test.fail.event', async () => { failures++; throw new Error('synthetic failure') })
    .on('emergency.synthetic.probe', async () => { seen.push({ type: 'emergency', at: Date.now() }) })
  const base = loadEnv()
  prisma = new PrismaService()
  worker = await startWorker({ ...base, QUEUE_PREFIX: `${base.QUEUE_PREFIX}-prio`, WORKER_HEALTH_PORT: 3905 }, router, new CapturingSmsSender())
  await worker.eventsQueue.obliterate({ force: true }).catch(() => undefined)
  await worker.emergencyQueue.obliterate({ force: true }).catch(() => undefined)
  await migrator.$executeRaw`DELETE FROM outbox_events WHERE published_at IS NULL`
})
afterAll(async () => { await worker.stop(); await prisma.$disconnect(); await migrator.$disconnect() })

const getJson = (path: string) => new Promise<QueueStats>((resolve, reject) => http.get(`http://127.0.0.1:3905${path}`, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(JSON.parse(b) as QueueStats)) }).on('error', reject))

it('an emergency event jumps a backlog of ordinary events, at the relay and in the worker', async () => {
  await prisma.$transaction(async (tx) => { for (let i = 0; i < BACKLOG; i++) await outbox.add(tx, 'test.slow.event', { n: i }) }, { timeout: 60_000 })
  const t0 = Date.now()
  await prisma.$transaction((tx) => outbox.add(tx, 'emergency.synthetic.probe', { n: 1 })) // inserted AFTER the whole backlog
  for (let i = 0; i < 400 && !seen.some((s) => s.type === 'emergency'); i++) await sleep(25)
  const emergencyMs = (seen.find((s) => s.type === 'emergency')?.at ?? Infinity) - t0
  const slowDoneAtEmergency = seen.filter((s) => s.type === 'slow' && s.at <= t0 + emergencyMs).length
  // measured while the backlog is still draining. The oldest waiting job can be brand new right after the relay publishes a batch, so sample for a
  // bounded time until the backlog has visibly aged instead of trusting one instant.
  let stats = await getJson('/internal/queue-stats')
  for (let i = 0; i < 20 && !((stats.queues.find((q) => q.queue === 'domain-events')?.oldestWaitingAgeSeconds ?? 0) > 0); i++) { await sleep(100); stats = await getJson('/internal/queue-stats') }
  // the backlog alone needs about BACKLOG * SLOW_MS / 8 ≈ 4.5 s; the emergency event must not have waited for it
  process.stderr.write(`[perf] emergency_vs_backlog: ${JSON.stringify({ backlog: BACKLOG, slow_ms: SLOW_MS, emergency_ms: emergencyMs, ordinary_done_when_emergency_ran: slowDoneAtEmergency })}`)
  expect(emergencyMs).toBeLessThan(2000)
  expect(slowDoneAtEmergency).toBeLessThan(BACKLOG)
  const [events, emergency] = [stats.queues.find((q) => q.queue === 'domain-events'), stats.queues.find((q) => q.queue === 'emergency-events')]
  process.stderr.write(`[perf] queue_stats_under_load: ${JSON.stringify(stats)}`)
  expect(events?.waiting).toBeGreaterThan(0)
  expect(events?.oldestWaitingAgeSeconds).toBeGreaterThan(0)
  expect(emergency?.waiting).toBe(0)
  expect(emergency?.oldestWaitingAgeSeconds).toBe(0)
  for (let i = 0; i < 600 && seen.filter((s) => s.type === 'slow').length < BACKLOG; i++) await sleep(50)
  expect(seen.filter((s) => s.type === 'slow')).toHaveLength(BACKLOG) // nothing was dropped to make room
})

it('the monitor reports depth, oldest waiting age, retries, failures, processing time and oldest unpublished outbox age', async () => {
  const before = await collectQueueStats(prisma, [worker.eventsQueue, worker.emergencyQueue])
  expect(before.outbox.map((o) => o.class)).toEqual(['emergency', 'other'])
  await prisma.$transaction((tx) => outbox.add(tx, 'test.fail.event', { n: 1 }))
  for (let i = 0; i < 100 && failures < 1; i++) await sleep(100)
  expect(failures).toBeGreaterThanOrEqual(1)
  await sleep(300)
  const after = await collectQueueStats(prisma, [worker.eventsQueue, worker.emergencyQueue])
  const ev = after.queues.find((q) => q.queue === 'domain-events')
  expect(ev?.retrying).toBeGreaterThanOrEqual(1) // waiting out the exponential backoff
  expect(ev?.processingMsMax).toBeGreaterThanOrEqual(SLOW_MS * 0.8) // measured from the completed slow jobs
  expect(ev?.processingMsAvg).toBeGreaterThan(0)
  process.stderr.write(`[perf] queue_stats_after_failure: ${JSON.stringify(after)}`)
  // an unpublished outbox row (relay not yet run) is visible as outbox age: stop the relay, insert, measure, restart
  await worker.relay.stop()
  await prisma.$transaction((tx) => outbox.add(tx, 'emergency.synthetic.probe', { n: 2 }))
  await sleep(1200)
  const held = await collectQueueStats(prisma, [worker.eventsQueue, worker.emergencyQueue])
  expect(held.outbox.find((o) => o.class === 'emergency')).toMatchObject({ unpublished: 1 })
  expect(held.outbox.find((o) => o.class === 'emergency')?.oldestUnpublishedAgeSeconds).toBeGreaterThanOrEqual(1)
  worker.relay.start()
  for (let i = 0; i < 100; i++) { const s = await collectQueueStats(prisma, [worker.eventsQueue, worker.emergencyQueue]); if (s.outbox.find((o) => o.class === 'emergency')?.unpublished === 0) break; await sleep(100) }
  expect((await collectQueueStats(prisma, [worker.eventsQueue, worker.emergencyQueue])).outbox.find((o) => o.class === 'emergency')?.unpublished).toBe(0)
})

it('the stats endpoint serves counts and ages only (no payload, no identifier) on the loopback health port', async () => {
  const text = await new Promise<string>((resolve, reject) => http.get('http://127.0.0.1:3905/internal/queue-stats', (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(b)) }).on('error', reject))
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(['at', 'outbox', 'queues'])
  expect(text).not.toMatch(/payload|userId|subjectId|eventId/)
})

/**
 * DETERMINISTIC counterpart of the timing test above (Phase 25 review of Phase 24): no clock, no worker race. The relay is driven
 * by hand with recording queues, so the order in which rows are published is an exact assertion, not a measured latency.
 */
it('relay order is exact: an emergency row inserted after a backlog is published in the FIRST pass, ahead of every ordinary row, and the rest keep insertion order', async () => {
  await worker.relay.stop() // the worker's own relay must not compete for these rows
  try {
    await migrator.$executeRaw`DELETE FROM outbox_events WHERE published_at IS NULL`
    const ids: Record<string, string> = {}
    await prisma.$transaction(async (tx) => { for (let i = 0; i < 12; i++) await outbox.add(tx, 'test.order.event', { n: i }) })
    await prisma.$transaction(async (tx) => { await outbox.add(tx, 'emergency.synthetic.probe', { n: 99 }) })
    await prisma.$transaction(async (tx) => { await outbox.add(tx, 'emergency.synthetic.second', { n: 100 }) })
    const calls: { queue: 'ordinary' | 'emergency'; type: string; n: number; jobId: string }[] = []
    const recorder = (queue: 'ordinary' | 'emergency') => ({ add: async (type: string, data: { payload: { n: number } }, opts: { jobId: string }) => { calls.push({ queue, type, n: data.payload.n, jobId: opts.jobId }); return undefined } }) as never
    const { OutboxRelay } = await import('../../src/common/outbox/outbox.relay')
    const relay = new OutboxRelay(prisma, recorder('ordinary'), 1000, 5, recorder('emergency'))
    expect(await relay.drainOnce()).toBe(5)
    // pass 1 (batch of 5): both emergency rows first (insertion order), then the three OLDEST ordinary rows
    expect(calls.map((c) => `${c.queue}:${c.n}`)).toEqual(['emergency:99', 'emergency:100', 'ordinary:0', 'ordinary:1', 'ordinary:2'])
    expect(await relay.drainOnce()).toBe(5)
    expect(calls.slice(5).map((c) => c.n)).toEqual([3, 4, 5, 6, 7]) // ordinary rows keep their insertion order
    expect(await relay.drainOnce()).toBe(4)
    expect(calls.slice(10).map((c) => c.n)).toEqual([8, 9, 10, 11])
    expect(await relay.drainOnce()).toBe(0) // nothing is published twice
    expect(new Set(calls.map((c) => c.jobId)).size).toBe(calls.length) // one stable job id per row: a re-publication would be de-duplicated by the queue
    void ids
  } finally {
    worker.relay.start()
  }
})
