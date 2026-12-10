import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { H, iso, pinDate } from './health-helpers'

/**
 * Phase 32: self-reported activity and sleep (BD-95/BD-96). Numbers live ONLY in health_measurements, one entry = one write transaction,
 * nobody but the subject writes, `lifestyle` is a scope that no preset contains, and nothing here can be sensor-derived.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)
const http = () => app.getHttpServer()

beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })
pinDate() // deterministic clock: the suite gives the same result at any time of day

const log = (u: User, body: Record<string, unknown>, memberId = 'me', key: string = randomUUID()) => request(http()).post(`/api/v1/members/${memberId}/lifestyle/entries`).set(bearer(u.access)).set('Idempotency-Key', key).send(body)
const activity = (over: Record<string, unknown> = {}) => ({ pillar: 'activity', occurredAt: iso(H), steps: 4200, activeMinutes: 35, workoutType: 'walking', ...over })
const sleepBody = (over: Record<string, unknown> = {}) => ({ pillar: 'sleep', bedtime: iso(9 * H), wakeTime: iso(2 * H), awakenings: 2, ...over })
const withConsent = async (name = 'Người dùng') => { const u = await signUp(name); await consent(u, 'lifestyle_self_report').expect(200); return u }
const count = async (sql: string, ...p: unknown[]) => Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(sql, ...p))[0]?.n)

describe('writing', () => {
  it('needs the subject\'s lifestyle_self_report consent (403 CONSENT_REQUIRED) and writes nothing without it', async () => {
    const u = await signUp()
    const res = await log(u, activity()).expect(403)
    expect(res.body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('activity: the entry keeps the tag, the numbers are manual measurements — exactly one row each (no double write)', async () => {
    const u = await withConsent()
    const res = await log(u, activity()).expect(201)
    expect(res.body).toMatchObject({ pillar: 'activity', kind: 'workout', source: 'self_report', steps: 4200, activeMinutes: 35, workoutType: 'walking', sleepMinutes: null })
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(1)
    expect(await count(`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid AND metric IN ('steps','active_minutes') AND source = 'manual' AND quality = 'fair' AND verification = 'unverified'`, u.userId)).toBe(2)
    const m = await api.get(u, '/members/me/measurements?metric=steps').expect(200)
    expect(m.body.items).toHaveLength(1)
    expect(m.body.items[0]).toMatchObject({ metric: 'steps', value: 4200, source: 'manual', deviceId: null })
  })

  it('sleep: duration is plain arithmetic on the entered times and is stored as one sleep_duration measurement', async () => {
    const u = await withConsent()
    const res = await log(u, sleepBody({ bedtime: iso(10 * H), wakeTime: iso(2 * H) })).expect(201)
    expect(res.body).toMatchObject({ pillar: 'sleep', kind: 'sleep_diary', sleepMinutes: 480, awakenings: 2, steps: null })
    expect((await api.get(u, '/members/me/measurements?metric=sleep_duration').expect(200)).body.items).toHaveLength(1)
  })

  it('is atomic: a measurement the validator refuses leaves no entry behind', async () => {
    const u = await withConsent()
    const res = await log(u, sleepBody({ bedtime: iso(30 * H), wakeTime: iso(2 * H) })).expect(422) // 28 h: outside the technical range
    expect(res.body.code).toBeDefined()
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
    expect(await count(`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid AND metric = 'sleep_duration'`, u.userId)).toBe(0)
  })

  it('refuses what is not released or not self-report: other pillars, a source field, an empty activity, wake before bed', async () => {
    const u = await withConsent()
    for (const body of [
      { pillar: 'nutrition', occurredAt: iso(H) }, { pillar: 'stress', occurredAt: iso(H) }, activity({ source: 'device' }), activity({ memberId: randomUUID() }),
      { pillar: 'activity', occurredAt: iso(H) }, sleepBody({ bedtime: iso(H), wakeTime: iso(3 * H) }), activity({ steps: 0 }), activity({ workoutType: 'crossfit' }),
    ]) expect((await log(u, body)).status).toBe(422)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('the database itself refuses a sensor-derived entry and an entry written for somebody else', async () => {
    const u = await withConsent()
    const other = await signUp('Khác')
    const ins = (src: string, by: string) => migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, source, created_by) VALUES ($1::uuid, 'activity', 'workout', CURRENT_DATE, now(), 'UTC', $2, $3::uuid)`, u.userId, src, by)
    await expect(ins('device', u.userId)).rejects.toThrow()
    await expect(ins('self_report', other.userId)).rejects.toThrow()
    await expect(migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by) VALUES ($1::uuid, 'sleep', 'workout', CURRENT_DATE, now(), 'UTC', $1::uuid)`, u.userId)).rejects.toThrow()
  })

  it('is idempotent: a replay with the same key and body creates nothing new', async () => {
    const u = await withConsent()
    const key = randomUUID()
    const body = activity()
    const a = await log(u, body, 'me', key).expect(201)
    const b = await log(u, body, 'me', key).expect(201)
    expect(b.body.id).toBe(a.body.id)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(1)
    expect(await count(`SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid AND metric = 'steps'`, u.userId)).toBe(1)
  })

  it('bounds entries per pillar per day (409 LIMIT_REACHED)', async () => {
    const u = await withConsent()
    await migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by)
      SELECT $1::uuid, 'activity', 'workout', '2026-12-08'::date, '2026-12-08T08:00:00Z'::timestamptz, 'Asia/Ho_Chi_Minh', $1::uuid FROM generate_series(1, 20)`, u.userId)
    await migrator.$executeRawUnsafe(`UPDATE users SET time_zone = 'Asia/Ho_Chi_Minh' WHERE id = $1::uuid`, u.userId)
    expect((await log(u, activity({ occurredAt: new Date().toISOString() })).expect(409)).body.code).toBe('LIMIT_REACHED')
  })
})

describe('reading, summaries, editing', () => {
  it('overview: nutrition, activity and sleep are released (Phase 33); no data says no_data, never a made-up zero', async () => {
    const u = await withConsent()
    const empty = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body
    expect(empty.pillars.map((p: { pillar: string }) => p.pillar)).toEqual(['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'])
    const st = (b: typeof empty) => Object.fromEntries(b.pillars.map((p: { pillar: string; status: string }) => [p.pillar, p.status]))
    expect(st(empty)).toEqual({ nutrition: 'no_data', activity: 'no_data', sleep: 'no_data', stress: 'no_data', substances: 'no_data', social: 'no_data' })
    expect(empty.pillars[1]).toMatchObject({ daysWithData7d: 0, lastRecordedAt: null, sources: [] })
    await log(u, activity()).expect(201)
    const after = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body
    expect(st(after).activity).toBe('available')
    expect(after.pillars[1]).toMatchObject({ daysWithData7d: 1, sources: ['self_report'] })
    expect(st(after).sleep).toBe('no_data')
    expect(JSON.stringify(after).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>")).not.toMatch(/score|risk|good|bad/i)
  })

  it('summary: totals and averages of what was recorded; empty window is no_data with nulls', async () => {
    const u = await withConsent()
    expect((await api.get(u, '/members/me/lifestyle/summary?pillar=activity').expect(200)).body).toMatchObject({ status: 'no_data', daysWithData: 0, activity: null, sleep: null })
    await log(u, activity({ steps: 1000, activeMinutes: 10 })).expect(201)
    await log(u, activity({ steps: 2500, activeMinutes: 20, workoutType: undefined })).expect(201)
    const a = (await api.get(u, '/members/me/lifestyle/summary?pillar=activity&days=7').expect(200)).body
    expect(a).toMatchObject({ status: 'available', days: 7, activity: { totalSteps: 3500, totalActiveMinutes: 30, workouts: 2 }, sources: ['self_report'] })
    await log(u, sleepBody({ bedtime: iso(10 * H), wakeTime: iso(3 * H), awakenings: 1 })).expect(201) // 420
    const s = (await api.get(u, '/members/me/lifestyle/summary?pillar=sleep').expect(200)).body
    expect(s.sleep).toMatchObject({ nights: 1, averageSleepMinutes: 420, diaryNights: 1, averageAwakenings: 1 })
    expect((await api.get(u, '/members/me/lifestyle/summary?pillar=activity&days=9')).status).toBe(422)
  })

  it('lists newest first with a keyset cursor', async () => {
    const u = await withConsent()
    for (let i = 0; i < 3; i++) await log(u, activity({ steps: 100 + i })).expect(201)
    const p1 = (await api.get(u, '/members/me/lifestyle/entries?limit=2').expect(200)).body
    expect(p1.items).toHaveLength(2)
    expect(p1.items[0].steps).toBe(102)
    const p2 = (await api.get(u, `/members/me/lifestyle/entries?limit=2&cursor=${p1.page.nextCursor}`).expect(200)).body
    expect(p2.items.map((e: { steps: number }) => e.steps)).toEqual([100])
    expect(p2.page.nextCursor).toBeNull()
  })

  it('patch edits descriptive fields only; a quantity is corrected by delete + re-log', async () => {
    const u = await withConsent()
    const e = (await log(u, activity()).expect(201)).body
    const p = await request(http()).patch(`/api/v1/lifestyle/entries/${e.id}`).set(bearer(u.access)).send({ workoutType: 'cycling', note: 'chiều' }).expect(200)
    expect(p.body).toMatchObject({ workoutType: 'cycling', note: 'chiều', steps: 4200 })
    await request(http()).patch(`/api/v1/lifestyle/entries/${e.id}`).set(bearer(u.access)).send({ steps: 9 }).expect(422)
    await request(http()).patch(`/api/v1/lifestyle/entries/${e.id}`).set(bearer(u.access)).send({ awakenings: 1 }).expect(422)
  })

  it('delete is soft and takes its measurements with it, in one transaction; a second delete is 404', async () => {
    const u = await withConsent()
    const e = (await log(u, activity()).expect(201)).body
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    expect((await api.get(u, '/members/me/lifestyle/entries').expect(200)).body.items).toHaveLength(0)
    expect((await api.get(u, '/members/me/measurements?metric=steps').expect(200)).body.items).toHaveLength(0)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE id = $1::uuid AND deleted_at IS NOT NULL', e.id)).toBe(1)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(404)
    expect((await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars[1].status).toBe('no_data')
  })
})

describe('authorization (BD-95/BD-96)', () => {
  async function trio() {
    const [subject, viewer, stranger] = [await withConsent('Bố'), await signUp('Con'), await signUp('Người lạ')]
    await relate(viewer, subject)
    const e = (await log(subject, activity()).expect(201)).body
    return { subject, viewer, stranger, entryId: e.id as string }
  }
  const reads = (v: User, s: User) => Promise.all(['overview', 'summary?pillar=activity', 'entries'].map(async (p) => (await api.get(v, `/members/${s.userId}/lifestyle/${p}`)).status))

  it('a stranger and a relative without the scope read nothing; the `summary` scope is not enough', async () => {
    const { subject, viewer, stranger } = await trio()
    expect(await reads(stranger, subject)).toEqual([404, 404, 404])
    expect(await reads(viewer, subject)).toEqual([403, 403, 403]) // relationship alone opens nothing
    await share(subject, viewer, ['summary', 'vitals', 'meds', 'records'])
    expect(await reads(viewer, subject)).toEqual([403, 403, 403])
  })

  it('the `full` preset does not contain `lifestyle`; it is granted explicitly, and every read is audited', async () => {
    const { subject, viewer } = await trio()
    await consent(subject).expect(200)
    const full = await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(200)
    expect(full.body.scopes).not.toContain('lifestyle')
    expect(await reads(viewer, subject)).toEqual([403, 403, 403])
    await share(subject, viewer, ['lifestyle'])
    expect(await reads(viewer, subject)).toEqual([200, 200, 200])
    const rows = await migrator.auditLog.findMany({ where: { subjectUserId: subject.userId, actorUserId: viewer.userId, action: 'data.lifestyle_entry.read' } })
    expect(rows.length).toBe(3)
    expect(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/4200|steps/)
  })

  it('no relative writes or deletes, not even with read_write (BD-46 / BD-11 stay open)', async () => {
    const { subject, viewer, stranger, entryId } = await trio()
    await share(subject, viewer, ['lifestyle', 'vitals'], { level: 'read_write' })
    expect((await log(viewer, activity(), subject.userId)).status).toBe(403)
    // The relative holds the scope, so the policy answers 403 (as for measurements); an unrelated caller gets 404. Neither changes anything.
    expect([(await api.del(viewer, `/lifestyle/entries/${entryId}`)).status, (await api.del(stranger, `/lifestyle/entries/${entryId}`)).status]).toEqual([403, 404])
    expect((await request(http()).patch(`/api/v1/lifestyle/entries/${entryId}`).set(bearer(viewer.access)).send({ note: 'x' })).status).toBe(403)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid AND deleted_at IS NULL', subject.userId)).toBe(1)
  })

  it('revoking the grant or withdrawing family_sharing consent closes access immediately', async () => {
    const { subject, viewer } = await trio()
    await share(subject, viewer, ['lifestyle'])
    expect(await reads(viewer, subject)).toEqual([200, 200, 200])
    await consent(subject, 'family_sharing', false).expect(200)
    expect(await reads(viewer, subject)).toEqual([403, 403, 403])
    await consent(subject).expect(200) // withdrawal also ended the grant: consenting again does not silently restore it
    expect(await reads(viewer, subject)).toEqual([403, 403, 403])
    const g = (await share(subject, viewer, ['lifestyle'])).body
    expect(await reads(viewer, subject)).toEqual([200, 200, 200])
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    expect(await reads(viewer, subject)).toEqual([403, 403, 403])
  })

  it('the entry list of one member never contains another member\'s entries', async () => {
    const { subject, viewer } = await trio()
    await share(subject, viewer, ['lifestyle'])
    const mine = await withConsent('Khác')
    await log(mine, activity({ steps: 777 })).expect(201)
    const items = (await api.get(viewer, `/members/${subject.userId}/lifestyle/entries`).expect(200)).body.items as { steps: number; memberId: string }[]
    expect(items.every((i) => i.memberId === subject.userId)).toBe(true)
    expect(items.some((i) => i.steps === 777)).toBe(false)
  })
})
