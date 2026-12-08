import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { RollupWriter } from '../../src/modules/health-data/measurements.service'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness, type User } from './access-helpers'
import { violations } from '../support/contract'
import { D, H, ago, batch, healthApi, insertRaw, iso, rec } from './health-helpers'

/**
 * Phase 22 (1/3): manual measurements and batch ingestion against real Postgres + Redis. Synthetic data only.
 * Ingestion is exercised through the isolated fixture mechanism (HEALTH_INGEST_FIXTURE_MODE): there is no device
 * identity before Phase 23.
 */
let app: NestExpressApplication
let appNoFixture: NestExpressApplication
const sms = new CapturingSmsSender()
const db = new PrismaClient()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const h = harness(() => app, sms)
const { signUp, consent, relate, share } = h
const hx = healthApi(() => app.getHttpServer())

beforeAll(async () => {
  app = await startTestApp({ sms, env: { HEALTH_INGEST_FIXTURE_MODE: true, HEALTH_BASELINE_MIN_DAYS: 3 } })
  appNoFixture = await startTestApp({ sms: new CapturingSmsSender() })
})
afterAll(async () => { await app.close(); await appNoFixture.close(); await db.$disconnect(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const rows = (u: User, where: Record<string, unknown> = {}) => migrator.healthMeasurement.findMany({ where: { subjectUserId: u.userId, ...where }, orderBy: { id: 'asc' } })
const withDeviceConsent = async (u: User) => { await consent(u, 'device_data').expect(200); return u }

describe('manual entry: every supported metric', () => {
  const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['blood_pressure', { value: 128, value2: 82, pulse: 71 }, { unit: 'mmHg', value: 128, value2: 82, pulse: 71 }],
    ['heart_rate', { value: 64 }, { unit: 'bpm', value: 64 }],
    ['spo2', { value: 97 }, { unit: '%', value: 97 }],
    ['weight', { value: 61.4 }, { unit: 'kg', value: 61.4 }],
    ['temperature', { value: 36.6 }, { unit: '°C', value: 36.6 }],
    ['glucose', { value: 5.4, context: 'fasting' }, { unit: 'mmol/L', value: 5.4, context: 'fasting' }],
    ['sleep_duration', { value: 420 }, { unit: 'min', value: 420 }],
  ]
  it.each(cases)('%s: stored as the subject’s own self-reported, unverified, non-device row', async (metric, input, expected) => {
    const u = await signUp()
    const res = await hx.create(u, { metric, measuredAt: iso(2 * H), ...input }).expect(201)
    expect(res.body).toMatchObject({ metric, memberId: u.userId, source: 'manual', verification: 'unverified', deviceId: null, quality: 'fair', editable: true, ...expected })
    const [row] = await rows(u, { metric })
    expect(row).toMatchObject({ source: 'manual', verification: 'unverified', deviceId: null, createdBy: u.userId, quality: 'fair' })
    expect(row?.ingestedAt.getTime()).toBeGreaterThan(new Date(res.body.measuredAt).getTime()) // measurement time is kept; ingestion time is separate
  })

  it('a blood-pressure reading with a pulse is one coherent group: two rows, one reading group, edited and deleted together', async () => {
    const u = await signUp()
    const bp = (await hx.create(u, { metric: 'blood_pressure', measuredAt: iso(H), value: 130, value2: 85, pulse: 74 }).expect(201)).body
    const stored = await rows(u)
    expect(stored.map((r) => r.metric).sort()).toEqual(['blood_pressure', 'heart_rate'])
    expect(new Set(stored.map((r) => r.readingGroupId)).size).toBe(1)
    const companion = stored.find((r) => r.metric === 'heart_rate')
    expect(companion?.metadata).toMatchObject({ companionOf: 'blood_pressure' })
    // the companion row cannot be edited on its own
    await hx.patch(u, companion?.publicId as string, { value: 80 }).expect(409)
    const upd = (await hx.patch(u, bp.id, { value: 135, value2: 86, pulse: 78 }).expect(200)).body
    expect(upd).toMatchObject({ value: 135, value2: 86, pulse: 78 })
    expect((await rows(u, { metric: 'heart_rate' }))[0]?.value.toNumber()).toBe(78)
    await hx.remove(u, bp.id).expect(204)
    expect(await rows(u, { deletedAt: null })).toHaveLength(0)
    expect(await rows(u)).toHaveLength(2) // soft delete: evidence kept
  })

  it('incoherent blood pressure is refused: diastolic above systolic, missing diastolic, diastolic on another metric', async () => {
    const u = await signUp()
    for (const body of [
      { metric: 'blood_pressure', value: 80, value2: 120 }, { metric: 'blood_pressure', value: 120 }, { metric: 'heart_rate', value: 70, value2: 60 }, { metric: 'blood_pressure', value: 120, value2: 120 },
    ]) expect((await hx.create(u, { measuredAt: iso(H), ...body }).expect(422)).body.code).toBe('VALIDATION_FAILED')
    expect(await rows(u)).toHaveLength(0)
  })
})

describe('manual entry: validation, ownership and provenance', () => {
  it('technical limits are enforced, unusual-but-possible values are not rejected', async () => {
    const u = await signUp()
    const over = await hx.create(u, { metric: 'heart_rate', measuredAt: iso(H), value: 221 }).expect(422)
    expect(over.body).toMatchObject({ code: 'OUT_OF_TECHNICAL_RANGE' })
    await hx.create(u, { metric: 'spo2', measuredAt: iso(H), value: 69 }).expect(422)
    await hx.create(u, { metric: 'heart_rate', measuredAt: iso(H), value: 31 }).expect(201) // low but physically possible: accepted
    await hx.create(u, { metric: 'spo2', measuredAt: iso(H), value: 70 }).expect(201) // at the technical floor
    await hx.create(u, { metric: 'glucose', measuredAt: iso(H), value: 34.9 }).expect(201) // very high but measurable: not judged
  })

  it('units, decimals, device-only metrics, timestamps and unknown fields are refused', async () => {
    const u = await signUp()
    const bad = async (body: Record<string, unknown>, code: string) => expect((await hx.create(u, { measuredAt: iso(H), ...body }).expect(422)).body.code).toBe(code)
    await bad({ metric: 'glucose', value: 90, unit: 'mg/dL' }, 'VALIDATION_FAILED') // no conversion is supported: the unit must be the canonical one
    await bad({ metric: 'weight', value: 61.45 }, 'VALIDATION_FAILED') // too many decimals
    await bad({ metric: 'heart_rate', value: 70.5 }, 'VALIDATION_FAILED')
    await bad({ metric: 'hrv', value: 40 }, 'VALIDATION_FAILED') // device-only
    await bad({ metric: 'steps', value: 4000.5 }, 'VALIDATION_FAILED') // steps may be entered by hand since Phase 32, but only as whole numbers
    await bad({ metric: 'stress_index', value: 40 }, 'VALIDATION_FAILED')
    await bad({ metric: 'heart_rate', value: 70, pulse: 70 }, 'VALIDATION_FAILED')
    await bad({ metric: 'heart_rate', value: 70, context: 'fasting' }, 'VALIDATION_FAILED')
    expect((await hx.create(u, { metric: 'heart_rate', value: 70, measuredAt: new Date(Date.now() + H).toISOString() }).expect(422)).body.errors[0].message).toBe('TIMESTAMP_IN_FUTURE')
    expect((await hx.create(u, { metric: 'heart_rate', value: 70, measuredAt: new Date(Date.now() - 91 * D).toISOString() }).expect(422)).body.errors[0].message).toBe('TIMESTAMP_TOO_OLD')
    await hx.create(u, { metric: 'heart_rate', value: 70, measuredAt: '2026-12-01T08:00' }).expect(422) // no zone: ambiguous
    for (const extra of [{ source: 'watch' }, { verification: 'provider_verified' }, { deviceId: randomUUID() }, { userId: randomUUID() }, { memberId: randomUUID() }, { quality: 'good' }, { createdBy: randomUUID() }])
      await hx.create(u, { metric: 'heart_rate', value: 70, measuredAt: iso(H), ...extra }).expect(422)
    expect(await rows(u)).toHaveLength(0)
  })

  it('the Idempotency-Key makes a retry safe and a different body under the same key is refused', async () => {
    const u = await signUp()
    const key = randomUUID()
    const body = { metric: 'weight', measuredAt: iso(H), value: 70 }
    const [a, b] = [await hx.create(u, body, 'me', key).expect(201), await hx.create(u, body, 'me', key).expect(201)]
    expect(b.body.id).toBe(a.body.id)
    expect(b.headers['idempotent-replayed']).toBe('true')
    expect(await rows(u)).toHaveLength(1)
    expect((await hx.create(u, { ...body, value: 71 }, 'me', key).expect(422)).body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    await request422NoKey(u)
    expect(await migrator.measurementKey.count({ where: { subjectUserId: u.userId } })).toBe(1)
  })
  async function request422NoKey(u: User) {
    const { default: request } = await import('supertest')
    const r = await request(app.getHttpServer()).post('/api/v1/members/me/measurements').set('Authorization', `Bearer ${u.access}`).send({ metric: 'weight', measuredAt: iso(H), value: 70 })
    expect(r.status).toBe(422)
  }

  it('concurrent creates with one key write exactly one row', async () => {
    const u = await signUp()
    const key = randomUUID()
    const body = { metric: 'heart_rate', measuredAt: iso(H), value: 66 } // one fixed body: `iso()` reads the clock, so rebuilding it per call would send six different requests
    const rs = await Promise.all(Array.from({ length: 6 }, () => hx.create(u, body, 'me', key)))
    expect(rs.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1)
    expect(rs.every((r) => [201, 409].includes(r.status))).toBe(true)
    expect(await rows(u)).toHaveLength(1)
  })

  it('edit keeps a revision of what it replaced; delete keeps the row and says who and when', async () => {
    const u = await signUp()
    const m = (await hx.create(u, { metric: 'weight', measuredAt: iso(5 * H), value: 70, note: 'sáng' }).expect(201)).body
    const upd = (await hx.patch(u, m.id, { value: 70.5, reason: 'đọc nhầm số' }).expect(200)).body
    expect(upd).toMatchObject({ value: 70.5, source: 'manual', verification: 'unverified', editable: true })
    expect(upd.updatedAt).not.toBeNull()
    await hx.patch(u, m.id, { note: null }).expect(200)
    const revs = await migrator.measurementRevision.findMany({ where: { measurementPublicId: m.id }, orderBy: { revisionNo: 'asc' } })
    expect(revs.map((r) => [r.revisionNo, r.changeType])).toEqual([[1, 'update'], [2, 'update']])
    expect(revs[0]).toMatchObject({ reason: 'đọc nhầm số', changedBy: u.userId })
    expect(revs[0]?.previous).toMatchObject({ value: 70, note: 'sáng' })
    await hx.remove(u, m.id).expect(204)
    expect((await migrator.measurementRevision.findMany({ where: { measurementPublicId: m.id }, orderBy: { revisionNo: 'desc' }, take: 1 }))[0]?.changeType).toBe('delete')
    expect((await rows(u))[0]?.deletedAt).not.toBeNull()
    await hx.remove(u, m.id).expect(404)
    await hx.patch(u, m.id, { value: 72 }).expect(404)
    expect((await hx.list(u).expect(200)).body.items).toHaveLength(0)
    expect((await hx.latest(u).expect(200)).body.items).toHaveLength(0)
    const trail = await migrator.auditLog.findMany({ where: { subjectUserId: u.userId, action: { startsWith: 'health.measurement.' } }, orderBy: { id: 'asc' } })
    expect(trail.map((t) => t.action)).toEqual(['health.measurement.created', 'health.measurement.updated', 'health.measurement.updated', 'health.measurement.deleted'])
    expect(JSON.stringify(trail.map((t) => t.details))).not.toMatch(/70|sáng/) // no health values or notes in the audit
  })

  it('correcting the measurement time moves the row (even across a month) and keeps one row', async () => {
    const u = await signUp()
    const m = (await hx.create(u, { metric: 'heart_rate', measuredAt: iso(H), value: 80 }).expect(201)).body
    const earlier = new Date(Date.now() - 45 * D).toISOString()
    const upd = (await hx.patch(u, m.id, { measuredAt: earlier }).expect(200)).body
    expect(new Date(upd.measuredAt).toISOString()).toBe(earlier)
    expect(await rows(u)).toHaveLength(1)
    const parts = await migrator.$queryRaw<{ part: string }[]>`SELECT tableoid::regclass::text AS part FROM health_measurements WHERE public_id = ${m.id}::uuid`
    expect(parts[0]?.part).toBe(`health_measurements_p${earlier.slice(0, 7).replace('-', '')}`)
  })

  it('a patch with nothing to change, an unknown field or a non-owner id is refused', async () => {
    const u = await signUp()
    const m = (await hx.create(u, { metric: 'weight', measuredAt: iso(H), value: 70 }).expect(201)).body
    await hx.patch(u, m.id, { reason: 'x' }).expect(422)
    await hx.patch(u, m.id, { value: 70, source: 'watch' }).expect(422)
    await hx.patch(u, 'not-a-uuid', { value: 70 }).expect(422)
    expect((await hx.patch(u, randomUUID(), { value: 70 }).expect(404)).body.code).toBe('NOT_FOUND')
  })
})

describe('manual entry cannot reach other people’s or device data', () => {
  it('a stranger gets 404 everywhere; a relative with a read_write vitals grant still cannot write or edit (BD-46)', async () => {
    const [owner, stranger, relative] = [await signUp('Chủ'), await signUp('Lạ'), await signUp('Thân')]
    await relate(relative, owner)
    expect((await share(owner, relative, ['vitals'], { level: 'read_write' })).status).toBe(200)
    const m = (await hx.create(owner, { metric: 'weight', measuredAt: iso(H), value: 70 }).expect(201)).body

    for (const who of [stranger]) {
      expect((await hx.create(who, { metric: 'weight', measuredAt: iso(H), value: 1 }, owner.userId).expect(404)).body.code).toBe('NOT_FOUND')
      await hx.patch(who, m.id, { value: 1 }).expect(404)
      await hx.remove(who, m.id).expect(404)
    }
    // the stranger learns nothing: same body as a measurement id that does not exist
    const unknown = (await hx.patch(stranger, randomUUID(), { value: 1 }).expect(404)).body
    expect((await hx.patch(stranger, m.id, { value: 1 }).expect(404)).body).toMatchObject({ code: unknown.code, status: unknown.status })

    // the relative has a read_write grant: reading works, every write is a 403 and nothing changes
    expect((await hx.list(relative, owner.userId).expect(200)).body.items).toHaveLength(1)
    const denied = await hx.create(relative, { metric: 'weight', measuredAt: iso(H), value: 1 }, owner.userId).expect(403)
    expect(denied.body).toMatchObject({ code: 'PERMISSION_DENIED', memberId: owner.userId, scope: 'vitals' })
    await hx.patch(relative, m.id, { value: 1 }).expect(403)
    await hx.remove(relative, m.id).expect(403)
    expect(await rows(owner, { deletedAt: null })).toHaveLength(1)
    expect((await rows(owner))[0]?.value.toNumber()).toBe(70)
    expect(await migrator.measurementRevision.count({ where: { subjectUserId: owner.userId } })).toBe(0)
    expect(await rows(relative)).toHaveLength(0)
  })

  it('device measurements are not editable through the manual API', async () => {
    const u = await withDeviceConsent(await signUp())
    await hx.ingest(u, batch([rec({ clientRecordId: 'r1' })])).expect(200)
    const dev = (await hx.list(u, 'me', '?source=watch').expect(200)).body.items[0]
    expect(dev).toMatchObject({ source: 'watch', verification: 'device_reported', editable: false })
    expect((await hx.patch(u, dev.id, { value: 99 }).expect(409)).body.code).toBe('NOT_EDITABLE')
    expect((await hx.remove(u, dev.id).expect(409)).body.code).toBe('NOT_EDITABLE')
    expect((await rows(u))[0]?.value.toNumber()).toBe(70)
  })
})

describe('batch ingestion', () => {
  it('is unavailable without the fixture mechanism: no device can be authenticated before Phase 23', async () => {
    const u = await signUp()
    const { default: request } = await import('supertest')
    const res = await request(appNoFixture.getHttpServer()).post('/api/v1/ingest/batches').set('Authorization', `Bearer ${u.access}`).send(batch([rec()]))
    expect(res.status).toBe(403)
    expect(res.body.code).toBe('DEVICE_NOT_ASSIGNED')
    expect(await rows(u)).toHaveLength(0)
    expect((await request(app.getHttpServer()).post('/api/v1/ingest/batches').send(batch([rec()]))).status).toBe(401)
  })

  it('needs the device_data consent, a valid envelope and at most 500 records', async () => {
    const u = await signUp()
    expect((await hx.ingest(u, batch([rec()])).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'device_data' })
    await withDeviceConsent(u)
    await hx.ingest(u, { ...batch([rec()]), subjectUserId: randomUUID() }).expect(422) // there is no subject parameter
    await hx.ingest(u, { ...batch([rec()]), source: 'verified_record' }).expect(422)
    await hx.ingest(u, batch([])).expect(422)
    await hx.ingest(u, { ...batch([rec()]), batchId: 'x' }).expect(422)
    await hx.ingest(u, batch([{ ...rec(), verification: 'provider_verified' }])).expect(422)
    await hx.ingest(u, batch([{ ...rec(), source: 'manual' }])).expect(422) // the client cannot claim another channel
    expect((await hx.ingest(u, batch(Array.from({ length: 501 }, (_, i) => rec({ clientRecordId: `c${i}` })))).expect(413)).body.code).toBe('PAYLOAD_TOO_LARGE')
    expect(await rows(u)).toHaveLength(0)
    const big = await hx.ingest(u, batch(Array.from({ length: 500 }, (_, i) => rec({ clientRecordId: `c${i}`, measuredAt: new Date(Date.now() - i * 60_000).toISOString(), value: 60 + (i % 40) })))).expect(200)
    expect(big.body).toMatchObject({ accepted: 500, duplicates: 0, rejected: [] })
  })

  it('accepts per record: the valid ones are stored and each invalid one is reported with a reason', async () => {
    const u = await withDeviceConsent(await signUp())
    const res = await hx.ingest(u, batch([
      rec({ clientRecordId: 'ok1', value: 70 }),
      rec({ clientRecordId: 'hi', value: 400 }),
      rec({ clientRecordId: 'fut', measuredAt: new Date(Date.now() + D).toISOString() }),
      rec({ clientRecordId: 'old', measuredAt: new Date(Date.now() - 31 * D).toISOString() }),
      rec({ clientRecordId: 'hrv', metric: 'hrv', value: 40 }),
      rec({ clientRecordId: 'sleep', metric: 'sleep_duration', value: 400 }),
      rec({ clientRecordId: 'cuffhr', metric: 'spo2', source: 'cuff', value: 97 }),
      rec({ clientRecordId: 'wtw', metric: 'weight', value: 60 }),
      rec({ clientRecordId: 'bp', metric: 'blood_pressure', source: 'cuff', value: 120, value2: 80 }),
      rec({ clientRecordId: 'bp2', metric: 'blood_pressure', source: 'cuff', value: 80, value2: 120 }),
      rec({ clientRecordId: 'ok2', value: 72 }),
    ])).expect(200)
    const codes = Object.fromEntries(res.body.rejected.map((r: { clientRecordId: string; code: string }) => [r.clientRecordId, r.code]))
    expect(codes).toEqual({ hi: 'OUT_OF_TECHNICAL_RANGE', fut: 'TIMESTAMP_IN_FUTURE', old: 'TIMESTAMP_TOO_OLD', hrv: 'VARIANT_REQUIRED', sleep: 'INTERVAL_REQUIRED', wtw: 'SOURCE_NOT_ALLOWED', cuffhr: 'SOURCE_NOT_ALLOWED', bp2: 'INVALID_VALUE' })
    expect(res.body).toMatchObject({ accepted: 3, duplicates: 0 }) // ok1, ok2, bp
    const stored = await rows(u)
    expect(stored.map((r) => r.metric).sort()).toEqual(['blood_pressure', 'heart_rate', 'heart_rate'])
    expect(stored.every((r) => r.verification === 'device_reported' && r.deviceId !== null && r.createdBy === null)).toBe(true)
    expect(JSON.stringify(res.body.rejected)).not.toMatch(/"value|400/) // rejection reports carry no values
  })

  it('interval metrics need a coherent interval; HRV keeps its method; the measurement time is never replaced by the ingestion time', async () => {
    const u = await withDeviceConsent(await signUp())
    const start = new Date(Date.now() - 10 * H)
    // `method: 'ppg'` is outside the schema's enum: the whole envelope is refused before anything is stored
    await hx.ingest(u, batch([rec({ clientRecordId: 'h3', metric: 'hrv', method: 'ppg', value: 50 })])).expect(422)
    expect(await rows(u)).toHaveLength(0)
    const ok = await hx.ingest(u, batch([
      rec({ clientRecordId: 's1', metric: 'sleep_duration', measuredAt: start.toISOString(), measuredUntil: new Date(start.getTime() + 7 * H).toISOString(), value: 400 }),
      rec({ clientRecordId: 's2', metric: 'sleep_duration', measuredAt: start.toISOString(), measuredUntil: new Date(start.getTime() + 2 * H).toISOString(), value: 400 }),
      rec({ clientRecordId: 's3', metric: 'steps', measuredAt: iso(5 * H), measuredUntil: iso(4 * H), value: 1200 }),
      rec({ clientRecordId: 's4', metric: 'steps', measuredAt: iso(5 * H), measuredUntil: iso(6 * H), value: 10 }),
      rec({ clientRecordId: 'h1', metric: 'hrv', method: 'rmssd', value: 42 }),
      rec({ clientRecordId: 'h2', metric: 'hrv', method: 'sdnn', value: 55 }),
      rec({ clientRecordId: 'i1', metric: 'heart_rate', measuredUntil: iso(0), value: 70 }),
    ])).expect(200)
    expect(Object.fromEntries(ok.body.rejected.map((r: { clientRecordId: string; code: string }) => [r.clientRecordId, r.code]))).toEqual({ s2: 'INTERVAL_INVALID', s4: 'INTERVAL_INVALID', i1: 'INTERVAL_INVALID' })
    expect(ok.body.accepted).toBe(4)
    const hrv = await rows(u, { metric: 'hrv' })
    expect(hrv.map((r) => r.variant).sort()).toEqual(['rmssd', 'sdnn'])
    expect(hrv.every((r) => r.ingestedAt.getTime() >= r.measuredAt.getTime())).toBe(true)
  })

  it('repeating a batch replays the stored result without writing; reusing its id for another payload is refused', async () => {
    const u = await withDeviceConsent(await signUp())
    const b = batch([rec({ clientRecordId: 'a' }), rec({ clientRecordId: 'b', value: 400 })])
    const first = await hx.ingest(u, b).expect(200)
    const again = await hx.ingest(u, b).expect(200)
    expect(again.body).toEqual(first.body)
    expect(first.body).toMatchObject({ accepted: 1, rejected: [{ clientRecordId: 'b', code: 'OUT_OF_TECHNICAL_RANGE' }] })
    expect(await rows(u)).toHaveLength(1)
    expect(await migrator.ingestionBatch.count({ where: { subjectUserId: u.userId } })).toBe(1)
    expect((await hx.ingest(u, { ...b, records: [rec({ clientRecordId: 'z' })] }).expect(422)).body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    // someone else using the same batch id is a different batch (the id is scoped to the subject)
    const other = await withDeviceConsent(await signUp())
    expect((await hx.ingest(other, b).expect(200)).body).toMatchObject({ accepted: 1 })
    expect(await rows(other)).toHaveLength(1)
  })

  it('duplicate records: same id and payload is a duplicate; same id and a different payload is a conflict that keeps the original; equal values with different ids are all stored', async () => {
    const u = await withDeviceConsent(await signUp())
    const dev = randomUUID()
    const at = iso(2 * H)
    const first = await hx.ingest(u, batch([rec({ clientRecordId: 'k1', measuredAt: at, value: 70 })], { deviceId: dev })).expect(200)
    expect(first.body.accepted).toBe(1)
    // a NEW batch (network retry with a new batch id) repeating the record: duplicate, not a second row
    const retry = await hx.ingest(u, batch([rec({ clientRecordId: 'k1', measuredAt: at, value: 70 })], { deviceId: dev })).expect(200)
    expect(retry.body).toMatchObject({ accepted: 0, duplicates: 1, rejected: [] })
    // same id, different value
    const conflict = await hx.ingest(u, batch([rec({ clientRecordId: 'k1', measuredAt: at, value: 71 })], { deviceId: dev })).expect(200)
    expect(conflict.body).toMatchObject({ accepted: 0, duplicates: 0, rejected: [{ clientRecordId: 'k1', code: 'IDEMPOTENCY_CONFLICT' }] })
    // same id, different MEASUREMENT TIME: also a conflict (a global key, not one per month partition)
    const moved = await hx.ingest(u, batch([rec({ clientRecordId: 'k1', measuredAt: iso(20 * D), value: 70 })], { deviceId: dev })).expect(200)
    expect(moved.body.rejected).toEqual([{ clientRecordId: 'k1', code: 'IDEMPOTENCY_CONFLICT' }])
    // inside one batch
    const inb = await hx.ingest(u, batch([rec({ clientRecordId: 'k2', measuredAt: at, value: 60 }), rec({ clientRecordId: 'k2', measuredAt: at, value: 60 }), rec({ clientRecordId: 'k2', measuredAt: at, value: 61 })], { deviceId: dev })).expect(200)
    expect(inb.body).toMatchObject({ accepted: 1, duplicates: 1, rejected: [{ clientRecordId: 'k2', code: 'IDEMPOTENCY_CONFLICT' }] })
    // legitimately repeated equal measurements
    const same = await hx.ingest(u, batch([rec({ clientRecordId: 'e1', measuredAt: at, value: 66 }), rec({ clientRecordId: 'e2', measuredAt: at, value: 66 })], { deviceId: dev })).expect(200)
    expect(same.body.accepted).toBe(2)
    expect(await rows(u)).toHaveLength(4)
    expect((await rows(u, { idempotencyKey: `${dev}:k1` }))[0]?.value.toNumber()).toBe(70)
  })

  it('late and out-of-order data is stored with its own measurement time and does not replace a newer latest value', async () => {
    const u = await withDeviceConsent(await signUp())
    await hx.ingest(u, batch([rec({ clientRecordId: 'new', measuredAt: iso(H), value: 90 })])).expect(200)
    await hx.ingest(u, batch([rec({ clientRecordId: 'old1', measuredAt: iso(20 * D), value: 55 }), rec({ clientRecordId: 'old2', measuredAt: iso(5 * D), value: 56 })])).expect(200)
    const latest = (await hx.latest(u).expect(200)).body.items[0]
    expect(latest).toMatchObject({ metric: 'heart_rate', value: 90 })
    expect((await rows(u)).map((r) => r.value.toNumber())).toEqual([90, 55, 56]) // inserted in arrival order
    const list = (await hx.list(u).expect(200)).body.items.map((i: { value: number }) => i.value)
    expect(list).toEqual([90, 56, 55]) // listed by measurement time
  })

  it('concurrent submissions of the same batch, or of overlapping record ids, never double-write', async () => {
    const u = await withDeviceConsent(await signUp())
    const dev = randomUUID()
    const same = batch([rec({ clientRecordId: 'a', measuredAt: iso(H) }), rec({ clientRecordId: 'b', measuredAt: iso(2 * H) })], { deviceId: dev })
    const rs = await Promise.all(Array.from({ length: 6 }, () => hx.ingest(u, same)))
    expect(rs.every((r) => r.status === 200)).toBe(true)
    expect(new Set(rs.map((r) => JSON.stringify(r.body))).size).toBe(1)
    expect(await rows(u)).toHaveLength(2)
    const overlap = await Promise.all(Array.from({ length: 6 }, () => hx.ingest(u, batch([rec({ clientRecordId: 'a', measuredAt: iso(H) }), rec({ clientRecordId: 'c', measuredAt: iso(3 * H) })], { deviceId: dev }))))
    expect(overlap.every((r) => r.status === 200)).toBe(true)
    const accepted = overlap.reduce((n, r) => n + (r.body.accepted as number), 0)
    expect(accepted).toBe(1) // only 'c' is new, once
    expect(await rows(u)).toHaveLength(3)
  })

  it('a failure inside the transaction leaves nothing behind, and the retry succeeds', async () => {
    const u = await withDeviceConsent(await signUp())
    const writer = app.get(RollupWriter)
    const spy = jest.spyOn(writer, 'afterWrite').mockRejectedValueOnce(new Error('simulated failure after the rows were written'))
    const b = batch([rec({ clientRecordId: 'x1' }), rec({ clientRecordId: 'x2', measuredAt: iso(2 * H) })])
    await hx.ingest(u, b).expect(500)
    violations.splice(0) // an injected fault is an undocumented 500 by design; the contract gate must not count it
    spy.mockRestore()
    expect(await rows(u)).toHaveLength(0)
    expect(await migrator.measurementKey.count({ where: { subjectUserId: u.userId } })).toBe(0)
    expect(await migrator.ingestionBatch.count({ where: { subjectUserId: u.userId } })).toBe(0)
    expect(await migrator.outboxEvent.count({ where: { type: 'health.measurements.changed', payload: { path: ['subjectId'], equals: u.userId } } })).toBe(0)
    expect((await hx.ingest(u, b).expect(200)).body).toMatchObject({ accepted: 2 })
    expect(await rows(u)).toHaveLength(2)
  })

  it('a user cannot write to another user through ingestion: the subject is always the caller', async () => {
    const [a, b] = [await withDeviceConsent(await signUp()), await withDeviceConsent(await signUp())]
    await hx.ingest(a, batch([rec({ clientRecordId: 'mine' })])).expect(200)
    expect(await rows(a)).toHaveLength(1)
    expect(await rows(b)).toHaveLength(0)
    // even holding a read_write grant over someone, ingestion never targets them
    await relate(b, a)
    expect((await share(a, b, ['vitals'], { level: 'read_write' })).status).toBe(200)
    await hx.ingest(b, batch([rec({ clientRecordId: 'theirs' })])).expect(200)
    expect(await rows(a)).toHaveLength(1)
    expect(await rows(b)).toHaveLength(1)
  })

  it('writes one value-free audit entry per batch and emits a value-free change event per metric', async () => {
    const u = await withDeviceConsent(await signUp())
    await hx.ingest(u, batch([rec({ clientRecordId: 'a', value: 77 }), rec({ clientRecordId: 'b', metric: 'spo2', source: 'watch', value: 96 })])).expect(200)
    const audit = await migrator.auditLog.findMany({ where: { subjectUserId: u.userId, action: 'health.ingest.batch' } })
    expect(audit).toHaveLength(1)
    expect(audit[0]?.details).toEqual({ accepted: 2, duplicates: 0, rejected: 0 })
    const events = await migrator.outboxEvent.findMany({ where: { type: 'health.measurements.changed', payload: { path: ['subjectId'], equals: u.userId } } })
    expect(events.map((e) => (e.payload as { metric: string }).metric).sort()).toEqual(['heart_rate', 'spo2'])
    for (const e of events) expect(Object.keys(e.payload as object).sort()).toEqual(['from', 'metric', 'subjectId', 'to']) // no measurement values
  })
})

describe('history that the API would not accept is still readable and partition-safe', () => {
  it('rows older than any pre-created partition land in the default partition, are visible, and move on partition creation', async () => {
    const u = await signUp()
    // A month with no partition yet (earlier runs against the same database leave theirs behind).
    const existing = new Set((await migrator.$queryRaw<{ relname: string }[]>`SELECT relname FROM pg_class WHERE relname LIKE 'health_measurements_p%'`).map((r) => r.relname))
    let ym = ''
    for (let y = 2001; y <= 2023 && !ym; y++) for (let mo = 1; mo <= 12 && !ym; mo++) { const k = `${y}${String(mo).padStart(2, '0')}`; if (!existing.has(`health_measurements_p${k}`)) ym = k }
    expect(ym).not.toBe('')
    const month = `${ym.slice(0, 4)}-${ym.slice(4)}-01`
    const at = new Date(`${month}T10:00:00Z`)
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 71, at })
    const where = async () => (await migrator.$queryRaw<{ part: string }[]>`SELECT tableoid::regclass::text AS part FROM health_measurements WHERE subject_user_id = ${u.userId}::uuid`)[0]?.part
    expect(await where()).toBe('health_measurements_default')
    expect((await hx.list(u).expect(200)).body.items).toHaveLength(1)
    const cnt = await migrator.$queryRaw<{ n: bigint }[]>`SELECT health_default_partition_rows() AS n`
    expect(Number(cnt[0]?.n)).toBeGreaterThanOrEqual(1)
    await migrator.$executeRaw`SELECT ensure_health_partitions(${month}::date, ${month}::date)`
    expect(await where()).toBe(`health_measurements_p${ym}`)
    expect((await hx.list(u).expect(200)).body.items).toHaveLength(1) // not lost
  })
})

void ago
