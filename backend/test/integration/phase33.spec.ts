import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { H, D, iso, pinDate } from './health-helpers'

/**
 * Phase 33: self-reported nutrition (meals + daily habit counts). Labels and counts the person typed — no calories, no food recognition,
 * no score, no threshold. Missing ≠ 0. Nothing here creates a health measurement. Same consent/scope/owner-only rules as Phase 32.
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
const meal = (over: Record<string, unknown> = {}) => ({ pillar: 'nutrition', kind: 'meal', occurredAt: iso(H), mealType: 'lunch', foodGroups: ['vegetables', 'grains_starch'], description: 'Cơm rau', portion: 'medium', ...over })
const habit = (over: Record<string, unknown> = {}) => ({ pillar: 'nutrition', kind: 'diet_habit', date: new Date().toISOString().slice(0, 10), vegetableTimes: 3, fruitTimes: 0, ...over })
const withConsent = async (name = 'Người dùng') => { const u = await signUp(name); await consent(u, 'lifestyle_self_report').expect(200); return u }
const count = async (sql: string, ...p: unknown[]) => Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(sql, ...p))[0]?.n)
const patch = (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/lifestyle/entries/${id}`).set(bearer(u.access)).send(body)
const summary = async (u: User, days = 7, member = 'me') => (await api.get(u, `/members/${member}/lifestyle/summary?pillar=nutrition&days=${days}`).expect(200)).body

describe('validation', () => {
  it('needs lifestyle_self_report consent and writes nothing without it', async () => {
    const u = await signUp()
    expect((await log(u, meal()).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('stores a meal as labels only: no calories, no measurement, source self_report', async () => {
    const u = await withConsent()
    const res = await log(u, meal()).expect(201)
    expect(res.body).toMatchObject({ pillar: 'nutrition', kind: 'meal', source: 'self_report', mealType: 'lunch', foodGroups: ['vegetables', 'grains_starch'], description: 'Cơm rau', portion: 'medium', vegetableTimes: null, steps: null, sleepMinutes: null })
    expect(JSON.stringify(res.body)).not.toMatch(/calor|kcal/i)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('refuses invalid input: unknown labels, no content, future/too-old time, source/calories fields, duplicate groups, bad counts', async () => {
    const u = await withConsent()
    for (const body of [
      meal({ mealType: 'brunch' }), meal({ foodGroups: ['candy'] }), meal({ portion: 'huge' }), meal({ foodGroups: undefined, description: undefined }),
      meal({ foodGroups: ['fruit', 'fruit'] }), meal({ occurredAt: new Date(Date.now() + 3 * H).toISOString() }), meal({ occurredAt: iso(200 * D) }),
      meal({ source: 'device' }), meal({ calories: 500 }), meal({ description: 'x'.repeat(201) }),
      habit({ vegetableTimes: undefined, fruitTimes: undefined }), habit({ vegetableTimes: -1 }), habit({ fruitTimes: 21 }), habit({ vegetableTimes: 1.5 }),
      habit({ date: '2999-01-01' }), habit({ date: '2020-01-01' }), habit({ date: 'hôm nay' }), habit({ sodium: 3 }),
      { pillar: 'nutrition', occurredAt: iso(H) }, { pillar: 'nutrition', kind: 'workout', occurredAt: iso(H) },
    ]) expect((await log(u, body)).status).toBe(422)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('the database refuses a nutrition entry with an activity kind, a meal under another pillar, and a device source', async () => {
    const u = await withConsent()
    const ins = (pillar: string, kind: string, source = 'self_report') => migrator.$executeRawUnsafe(
      `INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by, source) VALUES ($1::uuid, $2, $3, now()::date, now(), 'UTC', $1::uuid, $4)`, u.userId, pillar, kind, source)
    await expect(ins('nutrition', 'workout')).rejects.toThrow()
    await expect(ins('activity', 'meal')).rejects.toThrow()
    await expect(ins('sleep', 'diet_habit')).rejects.toThrow()
    await expect(ins('nutrition', 'meal', 'device')).rejects.toThrow()
    await expect(ins('nutrition', 'meal')).resolves.toBeDefined()
  })
})

describe('idempotency and the daily limit', () => {
  it('replays the same Idempotency-Key without a second row; a different body with the same key is refused', async () => {
    const u = await withConsent(); const key = randomUUID(); const body = meal()
    const a = await log(u, body, 'me', key).expect(201)
    const b = await log(u, body, 'me', key)
    expect(b.status).toBe(201); expect(b.body.id).toBe(a.body.id)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(1)
    expect((await log(u, meal({ mealType: 'dinner' }), 'me', key)).status).toBeGreaterThanOrEqual(409)
  })

  it('20 entries per pillar per day is enough for 6 meals + habit and still stops at 20 (409 LIMIT_REACHED); not changed by this phase', async () => {
    const u = await withConsent()
    await migrator.$executeRawUnsafe(`UPDATE users SET time_zone = 'Asia/Ho_Chi_Minh' WHERE id = $1::uuid`, u.userId)
    await migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by)
      SELECT $1::uuid, 'nutrition', 'meal', '2026-12-08'::date, '2026-12-08T08:00:00Z'::timestamptz, 'Asia/Ho_Chi_Minh', $1::uuid FROM generate_series(1, 20)`, u.userId)
    expect((await log(u, meal({ occurredAt: new Date().toISOString() })).expect(409)).body.code).toBe('LIMIT_REACHED')
    expect((await log(u, { pillar: 'activity', occurredAt: new Date().toISOString(), steps: 1000 })).status).toBe(201) // another pillar is unaffected
  })
})

describe('summaries: counts and sums only; missing is not zero', () => {
  it('no entries ⇒ no_data with nutrition null (no invented zeros)', async () => {
    const u = await withConsent()
    expect(await summary(u)).toMatchObject({ pillar: 'nutrition', status: 'no_data', daysWithData: 0, nutrition: null, activity: null, sleep: null })
    const ov = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars
    expect(ov[0]).toMatchObject({ pillar: 'nutrition', status: 'no_data', daysWithData7d: 0 })
  })

  it('counts meals by type/group; habit uses the latest value per day; 0 is an explicit "none", absent stays absent', async () => {
    const u = await withConsent()
    await log(u, meal()).expect(201)
    await log(u, meal({ mealType: 'snack', foodGroups: ['fruit'], description: undefined, portion: undefined, occurredAt: iso(2 * H) })).expect(201)
    await log(u, habit({ vegetableTimes: 2, fruitTimes: 0 })).expect(201)
    await log(u, habit({ vegetableTimes: 4 })).expect(201) // later entry for the same day replaces vegetables only
    const s = (await summary(u)).nutrition
    expect(s.mealsLogged).toBe(2)
    expect(s.byMealType).toEqual({ lunch: 1, snack: 1 })
    expect(s.mealsWithGroup).toEqual({ vegetables: 1, grains_starch: 1, fruit: 1 })
    expect(s.habits.vegetableTimes).toEqual({ daysReported: 1, total: 4, daysNone: 0 })
    expect(s.habits.fruitTimes).toEqual({ daysReported: 1, total: 0, daysNone: 1 })
    expect(s.habits.sugaryDrinkTimes).toBeUndefined() // never reported ⇒ absent, not 0
    expect(s.habits.saltyFoodTimes).toBeUndefined()
    expect(JSON.stringify(await summary(u))).not.toMatch(/score|điểm|risk|calor/i)
    const ov = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars[0]
    expect(ov).toMatchObject({ pillar: 'nutrition', status: 'available', sources: ['self_report'] })
  })

  it('entries from outside the window are not counted; deleted ones disappear', async () => {
    const u = await withConsent()
    await log(u, meal({ occurredAt: iso(20 * D) })).expect(201)
    const e = (await log(u, meal()).expect(201)).body
    expect((await summary(u, 7)).nutrition.mealsLogged).toBe(1)
    expect((await summary(u, 28)).nutrition.mealsLogged).toBe(2)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    expect((await summary(u, 7)).status).toBe('no_data')
  })
})

describe('editing and deleting', () => {
  it('edits meal fields (null clears optional ones), moves the local date with occurredAt, and keeps the entry valid', async () => {
    const u = await withConsent()
    const e = (await log(u, meal()).expect(201)).body
    const p = await patch(u, e.id, { mealType: 'dinner', portion: null, foodGroups: ['protein'], occurredAt: iso(2 * D) }).expect(200)
    expect(p.body).toMatchObject({ mealType: 'dinner', portion: null, foodGroups: ['protein'], description: 'Cơm rau' })
    expect(p.body.localDate).not.toBe(e.localDate)
    await patch(u, e.id, { description: null }).expect(200) // groups remain
    expect((await patch(u, e.id, { description: null, foodGroups: [] })).status).toBe(422) // would leave the meal with no content
    expect((await patch(u, e.id, { occurredAt: new Date(Date.now() + 5 * H).toISOString() })).status).toBe(422)
  })

  it('edits habit counts (0 allowed) but cannot empty the habit, and rejects fields of another kind', async () => {
    const u = await withConsent()
    const e = (await log(u, habit({ fruitTimes: undefined })).expect(201)).body
    expect((await patch(u, e.id, { vegetableTimes: 0, saltyFoodTimes: 2 }).expect(200)).body).toMatchObject({ vegetableTimes: 0, saltyFoodTimes: 2, fruitTimes: null })
    expect((await patch(u, e.id, { vegetableTimes: null, saltyFoodTimes: null })).status).toBe(422)
    expect((await patch(u, e.id, { mealType: 'lunch' })).status).toBe(422)
    const m = (await log(u, meal()).expect(201)).body
    expect((await patch(u, m.id, { vegetableTimes: 1 })).status).toBe(422)
    expect((await patch(u, m.id, { awakenings: 1 })).status).toBe(422)
  })

  it('soft-deletes: gone from list and summary, a second delete is 404, history row kept', async () => {
    const u = await withConsent()
    const e = (await log(u, meal()).expect(201)).body
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(404)
    expect((await api.get(u, '/members/me/lifestyle/entries?pillar=nutrition').expect(200)).body.items).toHaveLength(0)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE id = $1::uuid AND deleted_at IS NOT NULL', e.id)).toBe(1)
  })
})

describe('authorization and audit', () => {
  it('only the subject writes; a relative with the lifestyle scope reads (audited) but gets 403 on write/edit/delete; a stranger gets 404', async () => {
    const [subject, viewer, stranger] = [await withConsent('Bố'), await signUp('Con'), await signUp('Người lạ')]
    await relate(viewer, subject)
    const e = (await log(subject, meal()).expect(201)).body
    expect((await api.get(viewer, `/members/${subject.userId}/lifestyle/entries?pillar=nutrition`)).status).toBe(403) // relationship alone opens nothing
    await share(subject, viewer, ['lifestyle'])
    const list = await api.get(viewer, `/members/${subject.userId}/lifestyle/entries?pillar=nutrition`).expect(200)
    expect(list.body.items[0]).toMatchObject({ id: e.id, mealType: 'lunch' })
    expect((await summary(viewer, 7, subject.userId)).nutrition.mealsLogged).toBe(1)
    expect((await log(viewer, meal(), subject.userId)).status).toBe(403)
    expect((await patch(viewer, e.id, { portion: 'large' })).status).toBe(403)
    expect((await api.del(viewer, `/lifestyle/entries/${e.id}`)).status).toBe(403)
    expect((await api.get(stranger, `/members/${subject.userId}/lifestyle/entries?pillar=nutrition`)).status).toBe(404)
    expect((await patch(stranger, e.id, { portion: 'large' })).status).toBe(404)
    expect(await count(`SELECT count(*) AS n FROM audit_logs WHERE subject_user_id = $1::uuid AND actor_user_id = $2::uuid AND action = 'data.lifestyle_entry.read'`, subject.userId, viewer.userId)).toBeGreaterThanOrEqual(2)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', subject.userId)).toBe(1)
  })

  it('revoking the grant or withdrawing family_sharing consent closes the relative\'s read at once; audit never carries the description', async () => {
    const [subject, viewer] = [await withConsent('Bố'), await signUp('Con')]
    await relate(viewer, subject); await consent(subject).expect(200)
    await log(subject, meal({ description: 'bí mật riêng tư' })).expect(201)
    const g = (await share(subject, viewer, ['lifestyle'])).body
    expect((await api.get(viewer, `/members/${subject.userId}/lifestyle/entries`)).status).toBe(200)
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    expect((await api.get(viewer, `/members/${subject.userId}/lifestyle/entries`)).status).toBe(403)
    const rows = await migrator.auditLog.findMany({ where: { subjectUserId: subject.userId } })
    expect(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/bí mật riêng tư/)
  })

  it('writes are audited (created/updated/deleted) with the kind, not the content', async () => {
    const u = await withConsent()
    const e = (await log(u, meal({ description: 'món nhạy cảm' })).expect(201)).body
    await patch(u, e.id, { portion: 'large' }).expect(200)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    const rows = await migrator.auditLog.findMany({ where: { subjectUserId: u.userId, action: { startsWith: 'lifestyle.entry.' } } })
    expect(rows.map((r) => r.action).sort()).toEqual(['lifestyle.entry.created', 'lifestyle.entry.deleted', 'lifestyle.entry.updated'])
    expect(JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toMatch(/món nhạy cảm/)
  })
})
