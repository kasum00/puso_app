import { performance } from 'node:perf_hooks'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AuditService } from '../../src/common/audit/audit.service'
import { RateLimiter } from '../../src/common/rate-limit/rate-limiter'
import { SystemClock } from '../../src/common/time/clock'
import type { Env } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { AccessPolicy } from '../../src/modules/access'
import { MetricCatalog } from '../../src/modules/health-data/metrics'
import { ReadsService } from '../../src/modules/health-data/reads.service'
import { rebuildRollups } from '../../src/modules/health-data/rollup'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness, type User } from './access-helpers'
import { batch, healthApi, iso, rec, D } from './health-helpers'

/**
 * Phase 22 storage/read performance on SYNTHETIC data (no real data, no production-scalability claim).
 *  - assertions are about SHAPE, not wall-clock: constant query counts, partition pruning, index use, rollup == independent aggregate;
 *  - timings are printed (`[perf] …`) for PHASE_22_REPORT and bounded only very loosely (a shared laptop is noisy).
 * The dataset is created and removed by this test; nothing is left behind.
 */
jest.setTimeout(600_000)

const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const sms = new CapturingSmsSender()
let app: NestExpressApplication
const { signUp } = harness(() => app, sms)
const hx = healthApi(() => app.getHttpServer())

const BG_USERS = 300
const BG_DAYS = 14
const HEAVY_DAYS = 60
const log = (k: string, v: unknown) => process.stdout.write(`[perf] ${k}: ${JSON.stringify(v)}\n`)
const sorted = (a: number[]) => [...a].sort((x, y) => x - y)
const p = (a: number[], q: number) => sorted(a)[Math.min(a.length - 1, Math.floor(a.length * q))] as number
const r2 = (n: number) => Math.round(n * 100) / 100
const time = async <T>(fn: () => Promise<T>): Promise<{ ms: number; out: T }> => { const t = performance.now(); const out = await fn(); return { ms: performance.now() - t, out } }
async function repeat(n: number, fn: () => Promise<unknown>): Promise<number[]> { const out: number[] = []; for (let i = 0; i < n; i++) out.push((await time(fn)).ms); return out }

async function cleanBackground(): Promise<void> {
  // Users that hold consent records cannot be erased (append-only ledger): clear their health data only.
  const kept = await migrator.$queryRaw<{ id: string }[]>`SELECT id::text FROM users u WHERE phone_e164 LIKE '+8470%' AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id)`
  for (const k of kept) await wipeHealth(k.id)
  await migrator.$executeRaw`DELETE FROM users u WHERE phone_e164 LIKE '+8470%' AND NOT EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id)` // cascades to health data, keys, rollups
}

/** Users with consent records cannot be erased (append-only ledger, account deletion is Phase 20/21 work): remove only their health data. */
async function wipeHealth(id: string): Promise<void> {
  for (const t of ['health_measurements', 'measurement_keys', 'measurement_revisions', 'ingestion_batches', 'measurement_rollups_hourly', 'measurement_rollups_daily']) {
    await migrator.$executeRawUnsafe(`DELETE FROM ${t} WHERE subject_user_id = '${id}'::uuid`)
  }
}

let heavy: User
let rows = 0

beforeAll(async () => {
  app = await startTestApp({ sms, env: { HEALTH_INGEST_FIXTURE_MODE: true, HEALTH_BASELINE_MIN_DAYS: 3 } })
  await cleanBackground()
  await migrator.$executeRaw`SELECT ensure_health_partitions((date_trunc('month', now()) - interval '3 months')::date, (date_trunc('month', now()) + interval '1 month')::date)`
  heavy = await signUp('Thử Tải Nặng')
  await migrator.$executeRaw`UPDATE users SET time_zone = 'UTC' WHERE id = ${heavy.userId}::uuid`
  // Heavy subject: heart rate every minute, SpO2 every 10 minutes, BP three times a day, for HEAVY_DAYS days.
  const hid = `'${heavy.userId}'::uuid`
  await migrator.$executeRawUnsafe(`
    INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, device_id, quality, verification, idempotency_key)
    SELECT ${hid}, 'heart_rate', 55 + (extract(epoch FROM t)::bigint / 60 % 40), 'bpm', t, 'watch', '00000000-0000-4000-8000-000000000001', 'good', 'device_reported', 'perf-hr-' || extract(epoch FROM t)::bigint
    FROM generate_series(date_trunc('minute', now()) - interval '${HEAVY_DAYS} days', date_trunc('minute', now()) - interval '1 minute', interval '1 minute') AS t`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, device_id, quality, verification, idempotency_key)
    SELECT ${hid}, 'spo2', 94 + (extract(epoch FROM t)::bigint / 600 % 6), '%', t, 'watch', '00000000-0000-4000-8000-000000000001', 'good', 'device_reported', 'perf-spo2-' || extract(epoch FROM t)::bigint
    FROM generate_series(date_trunc('minute', now()) - interval '${HEAVY_DAYS} days', date_trunc('minute', now()) - interval '1 minute', interval '10 minutes') AS t`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO health_measurements (subject_user_id, metric, value, value2, unit, measured_at, source, device_id, quality, verification, idempotency_key)
    SELECT ${hid}, 'blood_pressure', 110 + (extract(epoch FROM t)::bigint / 3600 % 30), 70 + (extract(epoch FROM t)::bigint / 3600 % 15), 'mmHg', t, 'cuff', '00000000-0000-4000-8000-000000000002', 'good', 'device_reported', 'perf-bp-' || extract(epoch FROM t)::bigint
    FROM generate_series(date_trunc('hour', now()) - interval '${HEAVY_DAYS} days', date_trunc('hour', now()) - interval '1 hour', interval '8 hours') AS t`)
  // Background subjects: heart rate every 10 minutes for BG_DAYS days (the "other people" the table must not scan).
  await migrator.$executeRawUnsafe(`
    INSERT INTO users (id, phone_e164, status, phone_verified_at)
    SELECT uuid_in(md5('hperf-bg-' || i)::cstring), '+8470' || lpad(i::text, 8, '0'), 'active', now() FROM generate_series(1, ${BG_USERS}) AS i`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, device_id, quality, verification, idempotency_key)
    SELECT u.id, 'heart_rate', 55 + (extract(epoch FROM t)::bigint / 600 % 40), 'bpm', t, 'watch', '00000000-0000-4000-8000-000000000001', 'good', 'device_reported', 'perf-bg-' || extract(epoch FROM t)::bigint
    FROM users u, generate_series(date_trunc('minute', now()) - interval '${BG_DAYS} days', date_trunc('minute', now()) - interval '1 minute', interval '10 minutes') AS t
    WHERE u.phone_e164 LIKE '+8470%'`)
  await migrator.$executeRawUnsafe('ANALYZE health_measurements')
  rows = (await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_measurements`)[0]?.n as unknown as number
})
afterAll(async () => {
  await cleanBackground()
  await wipeHealth(heavy.userId)
  await app.close()
  await migrator.$disconnect()
  redis.disconnect()
})
beforeEach(async () => { await sms.settled(); await resetRedis(redis) })

/** A reads service whose Prisma records every SQL statement: query counts must not depend on the amount of data. */
function counting() {
  const prisma = new PrismaService({ log: [{ emit: 'event', level: 'query' }] } as never)
  const queries: string[] = []
  ;(prisma as unknown as PrismaClient & { $on: (e: 'query', cb: (q: { query: string }) => void) => void }).$on('query', (q) => queries.push(q.query))
  const clock = new SystemClock()
  const policy = new AccessPolicy(prisma, clock, new AuditService(prisma), new RateLimiter(redis))
  const reads = new ReadsService(prisma, policy, clock, new MetricCatalog(prisma), { HEALTH_BASELINE_MIN_DAYS: 3 } as Env)
  return { prisma, queries, reads }
}
const CTX = { requestId: 'perf', ipHash: 'perf-ip-hash', clientLabel: 'perf' } as never
const relations = (plan: unknown): string[] => {
  const out: string[] = []
  const walk = (n: unknown): void => { if (n && typeof n === 'object') { const o = n as Record<string, unknown>; if (typeof o['Relation Name'] === 'string') out.push(o['Relation Name']); Object.values(o).forEach(walk) } }
  walk(plan)
  return out
}
const nodes = (plan: unknown): string[] => {
  const out: string[] = []
  const walk = (n: unknown): void => { if (n && typeof n === 'object') { const o = n as Record<string, unknown>; if (typeof o['Node Type'] === 'string' && /Scan/.test(o['Node Type'])) out.push(`${o['Node Type']}:${String(o['Relation Name'] ?? o['Index Name'] ?? '')}`); Object.values(o).forEach(walk) } }
  walk(plan)
  return out
}
const explain = async (sql: string) => (await migrator.$queryRawUnsafe<{ 'QUERY PLAN': unknown }[]>(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`))[0]?.['QUERY PLAN'] as unknown[]

describe('storage and read performance (synthetic)', () => {
  it('has the expected dataset and a stable rollup that equals an independent aggregate', async () => {
    const hr = HEAVY_DAYS * 24 * 60
    const heavyRows = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = ${heavy.userId}::uuid`)[0]?.n)
    expect(heavyRows).toBeGreaterThanOrEqual(hr)
    const start = performance.now()
    const to = new Date()
    for (let from = new Date(Date.now() - HEAVY_DAYS * D); from < to; from = new Date(from.getTime() + 100 * D)) await rebuildRollups(app.get(PrismaService), { subjectId: heavy.userId, metric: 'heart_rate', from, to })
    const rebuildMs = performance.now() - start
    const viaRollup = await migrator.$queryRaw<{ d: string; n: number; s: string }[]>`SELECT local_date::text AS d, sample_count AS n, sum_value::text AS s FROM measurement_rollups_daily WHERE subject_user_id = ${heavy.userId}::uuid AND metric = 'heart_rate' ORDER BY local_date`
    // Independent computation straight from the raw rows, written differently from the rollup (different grouping expression and cast).
    const direct = await migrator.$queryRaw<{ d: string; n: number; s: string }[]>`SELECT to_char(measured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS d, count(*)::int AS n, sum(value)::text AS s FROM health_measurements WHERE subject_user_id = ${heavy.userId}::uuid AND metric = 'heart_rate' AND deleted_at IS NULL GROUP BY 1 ORDER BY 1`
    expect(viaRollup.map((r) => [r.d, r.n, Number(r.s)])).toEqual(direct.map((r) => [r.d, r.n, Number(r.s)]))
    // Running it again changes nothing (idempotent), and the total is the raw row count (nothing double counted).
    await rebuildRollups(app.get(PrismaService), { subjectId: heavy.userId, metric: 'heart_rate', from: new Date(Date.now() - HEAVY_DAYS * D), to: new Date() })
    const total = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT sum(sample_count) AS n FROM measurement_rollups_daily WHERE subject_user_id = ${heavy.userId}::uuid AND metric = 'heart_rate'`)[0]?.n)
    expect(total).toBe(heavyRows - Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = ${heavy.userId}::uuid AND metric <> 'heart_rate'`)[0]?.n))
    await rebuildRollups(app.get(PrismaService), { subjectId: heavy.userId, metric: 'spo2', from: new Date(Date.now() - HEAVY_DAYS * D), to: new Date() }).catch(() => undefined)
    log('dataset', { rows_total: Number(rows), heavy_rows: heavyRows, background_users: BG_USERS, heavy_days: HEAVY_DAYS, partitions: (await migrator.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_inherits WHERE inhparent = 'health_measurements'::regclass`)[0]?.n })
    log('rollup', { rebuild_60d_minute_data_ms: r2(rebuildMs), daily_buckets: viaRollup.length })
  })

  it('latest, series and baselines use a constant number of queries, whatever the amount of data', async () => {
    const { reads, queries, prisma } = counting()
    const light = await signUp('Thử Nhẹ')
    await reads.latest(heavy.userId, heavy.userId, undefined, CTX) // warm-up: the metric catalogue is loaded once per process
    const run = async (_who: string, fn: () => Promise<unknown>) => { queries.length = 0; await fn(); return queries.length }
    const counts = {
      latest_heavy: await run(heavy.userId, () => reads.latest(heavy.userId, heavy.userId, undefined, CTX)),
      latest_empty: await run(light.userId, () => reads.latest(light.userId, light.userId, undefined, CTX)),
      series_day_heavy: await run(heavy.userId, () => reads.series(heavy.userId, heavy.userId, 'heart_rate', { resolution: 'day', from: iso(30 * D), to: iso(0) } as never, CTX)),
      series_day_empty: await run(light.userId, () => reads.series(light.userId, light.userId, 'heart_rate', { resolution: 'day', from: iso(30 * D), to: iso(0) } as never, CTX)),
      baselines_heavy: await run(heavy.userId, () => reads.baselines(heavy.userId, heavy.userId, CTX)),
      baselines_empty: await run(light.userId, () => reads.baselines(light.userId, light.userId, CTX)),
    }
    log('queries', counts)
    expect(counts.latest_heavy).toBe(counts.latest_empty)
    expect(counts.series_day_heavy).toBe(counts.series_day_empty)
    expect(counts.baselines_heavy).toBeLessThanOrEqual(counts.baselines_empty + 1)
    expect(Math.max(...Object.values(counts))).toBeLessThan(20)
    await prisma.$disconnect()
    await wipeHealth(light.userId)
  })

  it('plans: a bounded time range touches only the partitions it needs, and the newest-first probe uses the latest index', async () => {
    const day = await explain(`SELECT count(*) FROM health_measurements WHERE subject_user_id = '${heavy.userId}' AND metric = 'heart_rate' AND deleted_at IS NULL AND measured_at >= now() - interval '1 day' AND measured_at <= now()`)
    const dayRel = new Set(relations(day).filter((r) => r.startsWith('health_measurements_p') || r === 'health_measurements_default'))
    const total = (await migrator.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_inherits WHERE inhparent = 'health_measurements'::regclass`)[0]?.n as number
    const latest = await explain(`SELECT value FROM health_measurements WHERE subject_user_id = '${heavy.userId}' AND metric = 'heart_rate' AND variant = '' AND deleted_at IS NULL ORDER BY measured_at DESC, id DESC LIMIT 1`)
    const raw = await explain(`SELECT m.measured_at FROM health_measurements m WHERE m.subject_user_id = '${heavy.userId}' AND m.metric = 'heart_rate' AND m.deleted_at IS NULL AND m.measured_at >= now() - interval '2 days' ORDER BY m.measured_at LIMIT 2001`)
    const planJson = JSON.stringify([latest, raw])
    log('plans', {
      partitions_total: total, partitions_scanned_for_1_day: [...dayRel], day_exec_ms: r2((day[0] as { 'Execution Time': number })['Execution Time']),
      latest_exec_ms: r2((latest[0] as { 'Execution Time': number })['Execution Time']), latest_uses_index: planJson.includes('health_measurements_latest_idx') || /health_measurements_p\d+_\w*idx/.test(JSON.stringify(latest)),
      raw_2d_exec_ms: r2((raw[0] as { 'Execution Time': number })['Execution Time']),
    })
    expect(dayRel.size).toBeLessThan(total) // pruning: a day cannot need every partition
    expect(dayRel.size).toBeLessThanOrEqual(2)
    expect(JSON.stringify(latest)).toMatch(/Index (Only )?Scan/)
    expect(JSON.stringify(latest)).not.toMatch(/Seq Scan/)
    log('raw_2d_nodes', nodes(raw))
    expect(nodes(raw).filter((n) => /p20\d{4}$/.test(n) && n.startsWith('Seq Scan') && !/p202701|p202702|p202703/.test(n))).toEqual([])
    expect(JSON.stringify(raw)).toMatch(/Index (Only )?Scan/) // the populated partition is read through an index (empty future partitions may be seq-scanned at zero cost)
    expect(JSON.stringify(raw)).toMatch(/"Subplans Removed":\d+/) // partitions before the range are pruned
  })

  it('latency of the read endpoints over HTTP with an authorized owner (p50/p95, loose bound)', async () => {
    const measure = async (name: string, fn: () => Promise<{ status: number }>) => {
      const t = await repeat(30, async () => { const r = await fn(); expect(r.status).toBe(200) })
      log(`latency_${name}_ms`, { p50: r2(p(t, 0.5)), p95: r2(p(t, 0.95)), max: r2(Math.max(...t)) })
      return p(t, 0.95)
    }
    const worst = Math.max(
      await measure('latest', () => hx.latest(heavy)),
      await measure('series_hour_7d', () => hx.series(heavy, 'heart_rate', `?resolution=hour&from=${encodeURIComponent(iso(7 * D))}`)),
      await measure('series_day_60d', () => hx.series(heavy, 'heart_rate', `?resolution=day&from=${encodeURIComponent(iso(59 * D))}`)),
      await measure('series_raw_2d', () => hx.series(heavy, 'spo2', '?resolution=raw')),
      await measure('baselines', () => hx.baselines(heavy)),
      await measure('list_20', () => hx.list(heavy)),
    )
    expect(worst).toBeLessThan(2000) // not a target: a tripwire against accidental full scans on a laptop
  })

  it('50 concurrent latest requests complete without errors (connection pool, locks)', async () => {
    const t = performance.now()
    const res = await Promise.all(Array.from({ length: 50 }, () => hx.latest(heavy)))
    const ms = performance.now() - t
    log('concurrency_latest', { requests: 50, total_ms: r2(ms), statuses: [...new Set(res.map((r) => r.status))] })
    expect(res.every((r) => r.status === 200)).toBe(true)
  })

  it('ingest throughput: 500-record batches, sequential then 4 in parallel (fixture mechanism, no device)', async () => {
    const u = await signUp('Thử Nạp')
    await hx.ingest(u, batch([rec()])).expect(403) // device_data consent is required first
    await migrator.$executeRaw`UPDATE users SET time_zone = 'UTC' WHERE id = ${u.userId}::uuid`
    const { consent } = harness(() => app, sms)
    await consent(u, 'device_data').expect(200)
    const mk = (offsetMin: number) => batch(Array.from({ length: 500 }, (_, i) => rec({ clientRecordId: `p${offsetMin}-${i}`, measuredAt: new Date(Date.now() - (offsetMin + i) * 60_000).toISOString(), value: 60 + (i % 40) })))
    const seq: number[] = []
    const bodies = [0, 1, 2, 3, 4, 5].map((b) => mk(b * 500))
    for (const body of bodies) { const { ms, out } = await time(() => hx.ingest(u, body)); expect(out.status).toBe(200); expect(out.body.accepted).toBe(500); seq.push(ms) }
    const par = await time(() => Promise.all([6, 7, 8, 9].map((b) => hx.ingest(u, mk(b * 500)))))
    expect(par.out.every((r) => r.status === 200 && r.body.accepted === 500)).toBe(true)
    const stored = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = ${u.userId}::uuid`)[0]?.n)
    expect(stored).toBe(5000)
    log('ingest', { batch_records: 500, seq_p50_ms: r2(p(seq, 0.5)), seq_max_ms: r2(Math.max(...seq)), records_per_s_seq: Math.round((500 * seq.length) / (seq.reduce((a, b) => a + b, 0) / 1000)), parallel4_total_ms: r2(par.ms), records_per_s_parallel4: Math.round(2000 / (par.ms / 1000)) })
    // A replay of an already-stored batch is a cheap no-op and creates nothing.
    const replay = await time(() => hx.ingest(u, bodies[0] as Record<string, unknown>))
    log('ingest_replay_ms', r2(replay.ms))
    expect(replay.out.body).toMatchObject({ accepted: 500, duplicates: 0 }) // the stored result of the first delivery is replayed
    expect(await migrator.healthMeasurement.count({ where: { subjectUserId: u.userId } })).toBe(5000)
    await wipeHealth(u.userId)
  })
})
