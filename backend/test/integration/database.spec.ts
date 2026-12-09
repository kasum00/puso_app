import { Prisma, PrismaClient } from '@prisma/client'
import { Queue } from 'bullmq'
import http from 'node:http'
import { OutboxService } from '../../src/common/outbox/outbox.service'
import { OutboxRelay } from '../../src/common/outbox/outbox.relay'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { createRedis } from '../../src/infra/redis/redis'
import type { DomainEventJob } from '../../src/infra/queue/queues'
import { EventRouter } from '../../src/worker/event-router'
import { ensureAuditPartitions, purgeAuthSessions, purgeIdempotencyKeys, purgeOtpChallenges, purgePublishedOutbox } from '../../src/worker/maintenance'
import { startWorker } from '../../src/worker'

const app = new PrismaService() // connects as puso_app (DML only)
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })

afterAll(async () => {
  await app.$disconnect()
  await migrator.$disconnect()
})

describe('reference data (migrations)', () => {
  it('seeds 12 metric definitions with technical limits matching the frontend validateManual', async () => {
    const rows = await app.metricDefinition.findMany()
    expect(rows).toHaveLength(12)
    const bp = rows.find((r) => r.code === 'blood_pressure')
    expect([Number(bp?.techMin), Number(bp?.techMax), Number(bp?.tech2Min), Number(bp?.tech2Max)]).toEqual([60, 260, 30, 160])
    const manual = rows.filter((r) => r.manualAllowed).map((r) => r.code).sort()
    expect(manual).toEqual(['active_minutes', 'blood_pressure', 'glucose', 'heart_rate', 'sleep_duration', 'spo2', 'steps', 'temperature', 'weight'])
  })

  it('consent purposes are seeded as DRAFT (version 0, unpublished) — no approved legal text exists yet', async () => {
    const rows = await app.consentPurpose.findMany()
    expect(rows.map((r) => r.code).sort()).toEqual(['ai_analysis', 'device_data', 'emergency_location', 'family_sharing', 'lifestyle_family_checkin', 'lifestyle_self_report', 'notifications', 'provider_sharing'])
    expect(rows.every((r) => r.version === 0 && r.publishedAt === null)).toBe(true)
  })

  it('CHECK constraints reject invalid reference rows', async () => {
    await expect(
      migrator.$executeRaw`INSERT INTO metric_definitions (code, display_name, unit, value_kind, manual_allowed, allowed_sources, tech_min, tech_max, decimals, rollup)
        VALUES ('bad', 'x', 'x', 'instant', false, ARRAY['satellite'], 0, 1, 0, 'avg')`,
    ).rejects.toThrow()
    await expect(migrator.$executeRaw`UPDATE consent_purposes SET version = 1 WHERE code = 'ai_analysis'`).rejects.toThrow()
  })
})

describe('database roles (least privilege)', () => {
  it('the app role cannot run DDL', async () => {
    await expect(app.$executeRawUnsafe('CREATE TABLE should_fail (id int)')).rejects.toThrow(/permission denied/)
    await expect(app.$executeRawUnsafe('DROP TABLE outbox_events')).rejects.toThrow(/must be owner|permission denied/)
  })

  it('the app role can read but not modify reference data', async () => {
    await expect(app.$executeRaw`DELETE FROM metric_definitions WHERE code = 'hrv'`).rejects.toThrow(/permission denied/)
  })
})

describe('monthly partitions (BD-04/BD-05 spike)', () => {
  beforeAll(async () => {
    await migrator.$executeRawUnsafe('DROP TABLE IF EXISTS spike_measurements')
    await migrator.$executeRawUnsafe(
      'CREATE TABLE spike_measurements (id bigint GENERATED ALWAYS AS IDENTITY, measured_at timestamptz NOT NULL, v numeric NOT NULL, PRIMARY KEY (id, measured_at)) PARTITION BY RANGE (measured_at)',
    )
    await migrator.$executeRawUnsafe('GRANT SELECT, INSERT ON spike_measurements TO puso_app')
  })
  afterAll(async () => {
    await migrator.$executeRawUnsafe('DROP TABLE IF EXISTS spike_measurements')
  })

  it('the app role pre-creates partitions through the SECURITY DEFINER helper, idempotently', async () => {
    const [first] = await app.$queryRaw<{ n: number }[]>`SELECT ensure_monthly_partitions('spike_measurements'::regclass, 3) AS n`
    expect(first?.n).toBe(4)
    const [again] = await app.$queryRaw<{ n: number }[]>`SELECT ensure_monthly_partitions('spike_measurements'::regclass, 3) AS n`
    expect(again?.n).toBe(0)
  })

  it('routes rows to the month partition and prunes partitions on time-bounded queries', async () => {
    await app.$executeRaw`INSERT INTO spike_measurements (measured_at, v) VALUES (now(), 1)`
    const [row] = await app.$queryRaw<{ part: string }[]>`SELECT tableoid::regclass::text AS part FROM spike_measurements LIMIT 1`
    const ym = new Date().toISOString().slice(0, 7).replace('-', '')
    expect(row?.part).toBe(`spike_measurements_p${ym}`)
    // Literal bounds (as the app passes parameters): `timestamptz + interval` is only STABLE and
    // would defer pruning to execution time, which EXPLAIN without ANALYZE does not show.
    const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`
    const dayAfter = new Date(new Date(monthStart).getTime() + 86_400_000).toISOString()
    const plan = await app.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(
      `EXPLAIN SELECT * FROM spike_measurements WHERE measured_at >= '${monthStart}'::timestamptz AND measured_at < '${dayAfter}'::timestamptz`,
    )
    const text = plan.map((p) => p['QUERY PLAN']).join('\n')
    expect(text).toMatch(new RegExp(`spike_measurements_p${ym}`))
    expect(text).not.toMatch(/spike_measurements_p\d{6}[\s\S]*spike_measurements_p\d{6}/) // only one partition scanned
  })

  it('refuses non-partitioned tables', async () => {
    await expect(app.$queryRaw`SELECT ensure_monthly_partitions('outbox_events'::regclass, 1)`).rejects.toThrow(/not a partitioned table/)
  })
})

describe('transactional outbox', () => {
  const outbox = new OutboxService()
  const env = loadEnv()
  const redis = createRedis(env.REDIS_URL, 'test-outbox')
  const queue = new Queue<DomainEventJob>('test-domain-events', { connection: redis })

  beforeEach(async () => {
    await app.outboxEvent.deleteMany()
    await queue.obliterate({ force: true })
  })
  afterAll(async () => {
    await queue.obliterate({ force: true })
    await queue.close()
    await redis.quit()
  })

  it('an event is stored only if the business transaction commits', async () => {
    await expect(
      app.$transaction(async (tx) => {
        await outbox.add(tx, 'test.thing.created', { thingId: 't1' })
        throw new Error('business rule failed')
      }),
    ).rejects.toThrow('business rule failed')
    expect(await app.outboxEvent.count()).toBe(0)

    await app.$transaction((tx) => outbox.add(tx, 'test.thing.created', { thingId: 't2' }))
    expect(await app.outboxEvent.count()).toBe(1)
  })

  it('rejects unsafe payloads before writing', async () => {
    await expect(app.$transaction((tx) => outbox.add(tx, 'test.thing.created', { value: 140 }))).rejects.toThrow()
    expect(await app.outboxEvent.count()).toBe(0)
  })

  it('the relay publishes each row once, in order, with a deterministic jobId', async () => {
    await app.$transaction(async (tx) => {
      for (const id of ['a', 'b', 'c']) await outbox.add(tx, 'test.thing.created', { thingId: id })
    })
    const relay = new OutboxRelay(app, queue, 1000)
    expect(await relay.drainOnce()).toBe(3)
    expect(await relay.drainOnce()).toBe(0)
    const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized'])
    expect(jobs.map((j) => j.data.payload.thingId).sort()).toEqual(['a', 'b', 'c'])
    expect(jobs.every((j) => j.id === `outbox-${j.data.outboxId}`)).toBe(true)
    expect(await app.outboxEvent.count({ where: { publishedAt: null } })).toBe(0)
  })

  it('re-publishing a row after a crash does not duplicate the job', async () => {
    await app.$transaction((tx) => outbox.add(tx, 'test.thing.created', { thingId: 'dup' }))
    const relay = new OutboxRelay(app, queue, 1000)
    await relay.drainOnce()
    await app.outboxEvent.updateMany({ data: { publishedAt: null } }) // simulate crash before commit
    await relay.drainOnce()
    expect((await queue.getJobCounts('waiting')).waiting).toBe(1)
  })
})

describe('maintenance jobs', () => {
  it('purges expired idempotency keys and old published outbox rows, never unpublished ones', async () => {
    const now = new Date()
    const old = new Date(now.getTime() - 30 * 86_400_000)
    await app.idempotencyKey.deleteMany()
    await app.outboxEvent.deleteMany()
    await app.idempotencyKey.createMany({
      data: [
        { userId: '11111111-1111-4111-8111-111111111111', route: 'POST /x', key: 'old-key-0001', requestHash: 'h', responseStatus: 201, responseBody: Prisma.JsonNull, createdAt: old },
        { userId: '11111111-1111-4111-8111-111111111111', route: 'POST /x', key: 'new-key-0001', requestHash: 'h', createdAt: now },
      ],
    })
    await app.outboxEvent.createMany({
      data: [
        { type: 'test.thing.created', payload: {}, createdAt: old, publishedAt: old },
        { type: 'test.thing.created', payload: {}, createdAt: old, publishedAt: null },
        { type: 'test.thing.created', payload: {}, createdAt: now, publishedAt: now },
      ],
    })
    expect(await purgeIdempotencyKeys(app, 24, now)).toBe(1)
    expect(await purgePublishedOutbox(app, now)).toBe(1)
    expect(await app.outboxEvent.count({ where: { publishedAt: null } })).toBe(1)
  })
})

describe('auth retention jobs (Phase 19)', () => {
  it('purges OTPs > 24 h and sessions 90 days after expiry/revocation; keeps recent ones', async () => {
    const now = new Date()
    const days = (n: number) => new Date(now.getTime() - n * 86_400_000)
    const user = await app.user.create({ data: { phoneE164: `+8498${String(Date.now()).slice(-7)}` } })
    const otps = await Promise.all([days(2), days(0)].map((createdAt) =>
      app.otpChallenge.create({ data: { phoneE164: user.phoneE164, purpose: 'register', codeHash: 'x', expiresAt: createdAt, createdAt } })))
    const sessions = await Promise.all([
      { createdAt: days(130), expiresAt: days(100) },
      { createdAt: days(100), expiresAt: days(70), revokedAt: days(95), revokeReason: 'logout' },
      { createdAt: days(40), expiresAt: days(10) },
    ].map((d) => app.authSession.create({ data: { userId: user.id, ...d } })))
    await app.refreshToken.create({ data: { sessionId: sessions[0]!.id, tokenHash: `t-${user.id}`, expiresAt: days(100) } })

    expect(await purgeOtpChallenges(app, now)).toBeGreaterThanOrEqual(1)
    expect(await app.otpChallenge.findMany({ where: { id: { in: otps.map((o) => o.id) } }, select: { id: true } })).toEqual([{ id: otps[1]!.id }])
    expect(await purgeAuthSessions(app, now)).toBeGreaterThanOrEqual(2)
    expect((await app.authSession.findMany({ where: { userId: user.id } })).map((s) => s.id)).toEqual([sessions[2]!.id])
    expect(await app.refreshToken.count({ where: { tokenHash: `t-${user.id}` } })).toBe(0)
  })

  it('the app role can pre-create audit partitions but cannot delete audit rows', async () => {
    await ensureAuditPartitions(app)
    const parts = await app.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_inherits WHERE inhparent = 'audit_logs'::regclass`
    expect(Number(parts[0]?.n)).toBeGreaterThanOrEqual(4) // default + current + 3 ahead
    await expect(app.$executeRaw`TRUNCATE audit_logs`).rejects.toThrow()
    await expect(app.user.deleteMany({ where: { phoneE164: 'none' } })).rejects.toThrow() // no DELETE on users
  })
})

describe('worker process', () => {
  it('relays committed events to their handler and exposes a liveness probe', async () => {
    await app.outboxEvent.deleteMany()
    const seen: string[] = []
    const router = new EventRouter().on('test.thing.created', async (job) => {
      seen.push(String(job.data.payload.thingId))
    })
    const worker = await startWorker(loadEnv(), router)
    try {
      await worker.eventsQueue.obliterate({ force: true }).catch(() => undefined)
      await app.$transaction((tx) => new OutboxService().add(tx, 'test.thing.created', { thingId: 'w1' }))
      for (let i = 0; i < 100 && seen.length === 0; i++) await new Promise((r) => setTimeout(r, 100))
      expect(seen).toEqual(['w1'])
      const status = await new Promise<number>((resolve, reject) =>
        http.get(`http://127.0.0.1:${process.env.WORKER_HEALTH_PORT}/healthz`, (res) => resolve(res.statusCode ?? 0)).on('error', reject),
      )
      expect(status).toBe(200)
    } finally {
      await worker.stop()
    }
  })
})
