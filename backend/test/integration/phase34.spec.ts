import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { H, D, iso, pinDate } from './health-helpers'

/**
 * Phase 34: self-reported stress/mood, relaxation and substance use (tobacco, vaping, alcohol, passive smoke). SENSITIVE: `lifestyle` never opens them,
 * `lifestyle_sensitive` is in no preset, nothing is inferred, scored or thresholded, and missing is never zero.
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

const SECRET = 'ghichu-rieng-tu-xyz'
const today = () => new Date().toISOString().slice(0, 10)
const log = (u: User, body: Record<string, unknown>, memberId = 'me', key: string = randomUUID()) => request(http()).post(`/api/v1/members/${memberId}/lifestyle/entries`).set(bearer(u.access)).set('Idempotency-Key', key).send(body)
const stress = (over: Record<string, unknown> = {}) => ({ pillar: 'stress', kind: 'stress_checkin', occurredAt: iso(H), stressLevel: 4, mood: 2, triggers: ['work', 'sleep'], ...over })
const relax = (over: Record<string, unknown> = {}) => ({ pillar: 'stress', kind: 'relaxation', occurredAt: iso(2 * H), relaxationType: 'breathing', relaxationMinutes: 10, ...over })
const subst = (over: Record<string, unknown> = {}) => ({ pillar: 'substances', kind: 'substance_log', date: today(), substance: 'alcohol', substanceCount: 2, ...over })
const withConsent = async (name = 'Người dùng') => { const u = await signUp(name); await consent(u, 'lifestyle_self_report').expect(200); return u }
const count = async (sql: string, ...p: unknown[]) => Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(sql, ...p))[0]?.n)
const patch = (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/lifestyle/entries/${id}`).set(bearer(u.access)).send(body)
const summary = async (u: User, pillar: string, days = 7, member = 'me') => (await api.get(u, `/members/${member}/lifestyle/summary?pillar=${pillar}&days=${days}`).expect(200)).body
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))

describe('validation', () => {
  it('needs lifestyle_self_report consent for both pillars and writes nothing without it', async () => {
    const u = await signUp()
    for (const b of [stress(), relax(), subst()]) expect((await log(u, b).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('stores what was typed, as self_report, with no measurement and no derived field', async () => {
    const u = await withConsent()
    expect((await log(u, stress()).expect(201)).body).toMatchObject({ pillar: 'stress', kind: 'stress_checkin', source: 'self_report', stressLevel: 4, mood: 2, triggers: ['work', 'sleep'], substance: null, substanceCount: null, relaxationType: null })
    expect((await log(u, relax()).expect(201)).body).toMatchObject({ kind: 'relaxation', relaxationType: 'breathing', relaxationMinutes: 10, stressLevel: null })
    const s = (await log(u, subst({ substance: 'passive_smoke', substanceCount: 0 })).expect(201)).body
    expect(s).toMatchObject({ pillar: 'substances', kind: 'substance_log', substance: 'passive_smoke', substanceCount: 0, stressLevel: null })
    expect(json(s)).not.toMatch(/score|risk|level_of|diagnos|addict|nghiện/i)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('refuses invalid input: out-of-range scale, empty check-in, unknown labels, duplicates, future/old time, source/score fields, negative or huge counts', async () => {
    const u = await withConsent()
    for (const body of [
      stress({ stressLevel: 0 }), stress({ stressLevel: 6 }), stress({ mood: 2.5 }), stress({ stressLevel: undefined, mood: undefined, triggers: undefined }), stress({ stressLevel: undefined, mood: undefined, triggers: [] }),
      stress({ triggers: ['boss'] }), stress({ triggers: ['work', 'work'] }), stress({ occurredAt: new Date(Date.now() + 3 * H).toISOString() }), stress({ occurredAt: iso(200 * D) }),
      stress({ source: 'device' }), stress({ score: 9 }), stress({ stressIndex: 80 }), stress({ note: 'x'.repeat(201) }),
      relax({ relaxationType: 'cocaine' }), relax({ relaxationMinutes: 0 }), relax({ relaxationMinutes: 241 }), relax({ relaxationType: undefined }),
      subst({ substance: 'cannabis' }), subst({ substanceCount: -1 }), subst({ substanceCount: 100 }), subst({ substanceCount: 1.5 }), subst({ substanceCount: undefined }),
      subst({ date: '2999-01-01' }), subst({ date: '2020-01-01' }), subst({ units: 3 }), subst({ source: 'device' }),
      { pillar: 'stress', kind: 'substance_log', date: today(), substance: 'alcohol', substanceCount: 1 }, { pillar: 'substances', kind: 'stress_checkin', occurredAt: iso(H), stressLevel: 3 },
      { pillar: 'social', kind: 'stress_checkin', occurredAt: iso(H), stressLevel: 3 },
    ]) expect((await log(u, body)).status).toBe(422)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('the database refuses wrong pillar/kind pairs and a device source', async () => {
    const u = await withConsent()
    const ins = (pillar: string, kind: string, source = 'self_report') => migrator.$executeRawUnsafe(
      `INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by, source) VALUES ($1::uuid, $2, $3, now()::date, now(), 'UTC', $1::uuid, $4)`, u.userId, pillar, kind, source)
    for (const [p, k] of [['stress', 'substance_log'], ['substances', 'stress_checkin'], ['substances', 'relaxation'], ['activity', 'relaxation'], ['nutrition', 'substance_log'], ['social', 'stress_checkin']] as const) await expect(ins(p, k)).rejects.toThrow()
    await expect(ins('stress', 'stress_checkin', 'device')).rejects.toThrow()
    await expect(ins('stress', 'relaxation')).resolves.toBeDefined()
    await expect(ins('substances', 'substance_log')).resolves.toBeDefined()
  })
})

describe('idempotency and the daily limit', () => {
  it('replays the same key without a second row; a different body with the same key is refused', async () => {
    const u = await withConsent(); const key = randomUUID(); const body = subst()
    const a = await log(u, body, 'me', key).expect(201)
    const b = await log(u, body, 'me', key)
    expect(b.status).toBe(201); expect(b.body.id).toBe(a.body.id)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(1)
    expect((await log(u, subst({ substanceCount: 9 }), 'me', key)).status).toBeGreaterThanOrEqual(409)
  })

  it('20 entries per pillar per day stays the bound (409 LIMIT_REACHED), unchanged by this phase; other pillars unaffected', async () => {
    const u = await withConsent()
    await migrator.$executeRawUnsafe(`UPDATE users SET time_zone = 'Asia/Ho_Chi_Minh' WHERE id = $1::uuid`, u.userId)
    await migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by)
      SELECT $1::uuid, 'substances', 'substance_log', '2026-12-08'::date, '2026-12-08T08:00:00Z'::timestamptz, 'Asia/Ho_Chi_Minh', $1::uuid FROM generate_series(1, 20)`, u.userId)
    const hcm = '2026-12-08'
    expect((await log(u, subst({ date: hcm })).expect(409)).body.code).toBe('LIMIT_REACHED')
    expect((await log(u, stress({ occurredAt: new Date().toISOString() }))).status).toBe(201)
  })
})

describe('summaries: counts, sums and plain averages only; missing is not zero', () => {
  it('no entries ⇒ no_data with null blocks (no invented zeros), for both pillars', async () => {
    const u = await withConsent()
    for (const pillar of ['stress', 'substances']) expect(await summary(u, pillar)).toMatchObject({ pillar, status: 'no_data', daysWithData: 0, stress: null, substances: null })
    const ov = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars
    expect(ov[3]).toMatchObject({ pillar: 'stress', status: 'no_data', daysWithData7d: 0 }); expect(ov[4]).toMatchObject({ pillar: 'substances', status: 'no_data', daysWithData7d: 0 })
  })

  it('stress: reports, averages and label counts of what was typed; a field never reported stays at 0 reports with a null average', async () => {
    const u = await withConsent()
    await log(u, stress({ stressLevel: 4, mood: undefined, triggers: ['work'] })).expect(201)
    await log(u, stress({ stressLevel: 2, mood: undefined, triggers: ['work', 'family'], occurredAt: iso(3 * H) })).expect(201)
    await log(u, relax({ relaxationMinutes: 10 })).expect(201)
    await log(u, relax({ relaxationType: 'music', relaxationMinutes: undefined, occurredAt: iso(4 * H) })).expect(201)
    const s = (await summary(u, 'stress')).stress
    expect(s).toMatchObject({ checkins: 2, stressLevel: { reports: 2, average: 3 }, mood: { reports: 0, average: null }, triggerCounts: { work: 2, family: 1 } })
    expect(s.relaxation).toEqual({ sessions: 2, minutesReported: 1, totalMinutes: 10, byType: { breathing: 1, music: 1 } })
    expect(json(s)).not.toMatch(/score|risk|high|low|nặng|nhẹ|diagnos/i)
    expect((await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars[3]).toMatchObject({ status: 'available', sources: ['self_report'] })
  })

  it('substances: per-day sums, explicit 0 is "none", a substance never reported is absent, units are never converted', async () => {
    const u = await withConsent()
    await log(u, subst({ substance: 'alcohol', substanceCount: 2 })).expect(201)
    await log(u, subst({ substance: 'alcohol', substanceCount: 1 })).expect(201) // same day: adds up
    await log(u, subst({ substance: 'tobacco', substanceCount: 0 })).expect(201)
    await log(u, subst({ substance: 'alcohol', substanceCount: 0, date: new Date(Date.now() - 2 * D).toISOString().slice(0, 10) })).expect(201)
    const s = (await summary(u, 'substances')).substances
    expect(s.bySubstance.alcohol).toEqual({ daysReported: 2, total: 3, daysNone: 1 })
    expect(s.bySubstance.tobacco).toEqual({ daysReported: 1, total: 0, daysNone: 1 })
    expect(s.bySubstance.vaping).toBeUndefined(); expect(s.bySubstance.passive_smoke).toBeUndefined()
    expect(json(s)).not.toMatch(/unit|đơn vị|gram|ml|score|risk/i)
  })

  it('entries outside the window are not counted; deleted ones disappear', async () => {
    const u = await withConsent()
    await log(u, stress({ occurredAt: iso(20 * D) })).expect(201)
    const e = (await log(u, stress())).body
    expect((await summary(u, 'stress', 7)).stress.checkins).toBe(1)
    expect((await summary(u, 'stress', 28)).stress.checkins).toBe(2)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    expect((await summary(u, 'stress', 7)).status).toBe('no_data')
  })
})

describe('editing and deleting', () => {
  it('stress check-in: edit fields, null clears one, the entry cannot be emptied; time moves the local date', async () => {
    const u = await withConsent()
    const e = (await log(u, stress({ triggers: undefined })).expect(201)).body
    expect((await patch(u, e.id, { mood: null, triggers: ['money'] }).expect(200)).body).toMatchObject({ stressLevel: 4, mood: null, triggers: ['money'] })
    expect((await patch(u, e.id, { occurredAt: iso(2 * D) }).expect(200)).body.localDate).not.toBe(e.localDate)
    expect((await patch(u, e.id, { stressLevel: null, triggers: [] })).status).toBe(422)
    expect((await patch(u, e.id, { occurredAt: new Date(Date.now() + 5 * H).toISOString() })).status).toBe(422)
    expect((await patch(u, e.id, { substanceCount: 1 })).status).toBe(422)
  })

  it('relaxation and substance entries: edit, 0 stays allowed, fields of another kind and the date are refused', async () => {
    const u = await withConsent()
    const r = (await log(u, relax()).expect(201)).body
    expect((await patch(u, r.id, { relaxationType: 'hobby', relaxationMinutes: null }).expect(200)).body).toMatchObject({ relaxationType: 'hobby', relaxationMinutes: null })
    expect((await patch(u, r.id, { stressLevel: 3 })).status).toBe(422)
    const s = (await log(u, subst()).expect(201)).body
    expect((await patch(u, s.id, { substanceCount: 0, substance: 'vaping' }).expect(200)).body).toMatchObject({ substance: 'vaping', substanceCount: 0 })
    expect((await patch(u, s.id, { date: today() })).status).toBe(422)
    expect((await patch(u, s.id, { relaxationType: 'music' })).status).toBe(422)
  })

  it('soft-deletes: gone from list and summary, second delete is 404, the row is kept', async () => {
    const u = await withConsent()
    const e = (await log(u, subst()).expect(201)).body
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(204)
    await api.del(u, `/lifestyle/entries/${e.id}`).expect(404)
    expect((await api.get(u, '/members/me/lifestyle/entries?pillar=substances').expect(200)).body.items).toHaveLength(0)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE id = $1::uuid AND deleted_at IS NOT NULL', e.id)).toBe(1)
  })
})

describe('sensitive authorization (BD-95)', () => {
  async function setup() {
    const [subject, viewer, stranger] = [await withConsent('Bố'), await signUp('Con'), await signUp('Người lạ')]
    await relate(viewer, subject)
    const nutrition = (await log(subject, { pillar: 'nutrition', kind: 'meal', occurredAt: iso(H), mealType: 'lunch', foodGroups: ['fruit'] }).expect(201)).body
    const st = (await log(subject, stress({ note: SECRET })).expect(201)).body
    const su = (await log(subject, subst({ note: SECRET })).expect(201)).body
    return { subject, viewer, stranger, nutrition, st, su }
  }
  const get = (v: User, s: User, path: string) => api.get(v, `/members/${s.userId}/lifestyle/${path}`)

  it('`lifestyle` alone reads nutrition but is refused (403) for stress and substances: list, summary, write, edit and delete', async () => {
    const { subject, viewer, st, su } = await setup()
    await share(subject, viewer, ['lifestyle'])
    expect((await get(viewer, subject, 'entries?pillar=nutrition')).status).toBe(200)
    for (const pillar of ['stress', 'substances']) {
      expect((await get(viewer, subject, `entries?pillar=${pillar}`)).status).toBe(403)
      expect((await get(viewer, subject, `summary?pillar=${pillar}`)).status).toBe(403)
    }
    expect((await log(viewer, stress(), subject.userId)).status).toBe(403)
    expect((await log(viewer, subst(), subject.userId)).status).toBe(403)
    for (const id of [st.id, su.id]) { expect((await patch(viewer, id, { note: 'x' })).status).toBe(403); expect((await api.del(viewer, `/lifestyle/entries/${id}`)).status).toBe(403) }
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid AND deleted_at IS NULL', subject.userId)).toBe(3)
  })

  it('the unfiltered list and the overview of a `lifestyle`-only viewer reveal nothing: no sensitive item, and the overview is identical with or without sensitive data', async () => {
    const { subject, viewer } = await setup()
    await share(subject, viewer, ['lifestyle'])
    const list = (await get(viewer, subject, 'entries').expect(200)).body.items as { pillar: string }[]
    expect(list.map((i) => i.pillar)).toEqual(['nutrition'])
    const withData = (await get(viewer, subject, 'overview').expect(200)).body
    expect(withData.pillars[3]).toEqual({ pillar: 'stress', status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] })
    expect(withData.pillars[4]).toEqual({ pillar: 'substances', status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] })
    await migrator.$executeRawUnsafe(`UPDATE lifestyle_entries SET deleted_at = now() WHERE subject_user_id = $1::uuid AND pillar IN ('stress','substances')`, subject.userId)
    const without = (await get(viewer, subject, 'overview').expect(200)).body
    expect(without.pillars).toEqual(withData.pillars)
  })

  it('the `full` preset does not contain `lifestyle_sensitive`: granting it is explicit and per person', async () => {
    const { subject, viewer } = await setup()
    await consent(subject).expect(200)
    const full = await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(200)
    expect(full.body.scopes).not.toContain('lifestyle'); expect(full.body.scopes).not.toContain('lifestyle_sensitive')
    expect((await get(viewer, subject, 'entries?pillar=stress')).status).toBe(403)
    expect((await get(viewer, subject, 'overview')).status).toBe(403)
  })

  it('`lifestyle_sensitive` opens only stress and substances; both scopes open everything; every read is audited without content', async () => {
    const { subject, viewer, st } = await setup()
    await share(subject, viewer, ['lifestyle_sensitive'])
    const list = (await get(viewer, subject, 'entries?pillar=stress').expect(200)).body.items
    expect(list[0]).toMatchObject({ id: st.id, stressLevel: 4 })
    expect((await summary(viewer, 'substances', 7, subject.userId)).substances.bySubstance.alcohol.total).toBe(2)
    expect((await get(viewer, subject, 'entries?pillar=nutrition')).status).toBe(403)
    expect((await get(viewer, subject, 'overview')).status).toBe(403) // the overview needs the ordinary scope
    await share(subject, viewer, ['lifestyle', 'lifestyle_sensitive'])
    const ov = (await get(viewer, subject, 'overview').expect(200)).body.pillars
    expect(ov[3]).toMatchObject({ pillar: 'stress', status: 'available' }); expect(ov[4]).toMatchObject({ pillar: 'substances', status: 'available' })
    expect(((await get(viewer, subject, 'entries').expect(200)).body.items as { pillar: string }[]).map((i) => i.pillar).sort()).toEqual(['nutrition', 'stress', 'substances'])
    const rows = await migrator.auditLog.findMany({ where: { subjectUserId: subject.userId, actorUserId: viewer.userId, action: { startsWith: 'data.lifestyle' } } })
    const actions = rows.map((r) => r.action)
    expect(actions.filter((a) => a === 'data.lifestyle_sensitive_entry.read').length).toBeGreaterThanOrEqual(4)
    expect(actions).toContain('data.lifestyle_entry.read')
    expect(rows.filter((r) => r.action === 'data.lifestyle_sensitive_entry.read').every((r) => r.scope === 'lifestyle_sensitive')).toBe(true)
    expect(json(rows)).not.toContain(SECRET)
  })

  it('a stranger gets 404 everywhere; revoking the grant or withdrawing family_sharing consent closes sensitive reads immediately', async () => {
    const { subject, viewer, stranger, st } = await setup()
    for (const path of ['entries?pillar=stress', 'summary?pillar=substances', 'overview']) expect((await get(stranger, subject, path)).status).toBe(404)
    expect((await patch(stranger, st.id, { note: 'x' })).status).toBe(404)
    const g = (await share(subject, viewer, ['lifestyle_sensitive'])).body
    expect((await get(viewer, subject, 'entries?pillar=stress')).status).toBe(200)
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    expect((await get(viewer, subject, 'entries?pillar=stress')).status).toBe(403)
    const g2 = (await share(subject, viewer, ['lifestyle_sensitive'])).body
    expect((await get(viewer, subject, 'entries?pillar=substances')).status).toBe(200)
    await consent(subject, 'family_sharing', false).expect(200)
    expect((await get(viewer, subject, 'entries?pillar=substances')).status).toBe(403)
    expect(g2.id).toBeDefined()
  })
})

describe('indirect disclosure', () => {
  it('sensitive content appears nowhere a `lifestyle`/`full` viewer, a notification feed, the audit trail or the writer\'s audit rows can see', async () => {
    const subject = await withConsent('Bố'); const viewer = await signUp('Con'); await relate(viewer, subject)
    await log(subject, stress({ note: SECRET, triggers: ['money'] })).expect(201)
    await log(subject, relax({ note: SECRET })).expect(201)
    await log(subject, subst({ note: SECRET, substance: 'vaping', substanceCount: 7 })).expect(201)
    await consent(subject).expect(200)
    await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(200)
    await share(subject, viewer, ['summary', 'vitals', 'insights', 'alerts', 'meds', 'appointments', 'records', 'sos', 'device', 'contact', 'lifestyle'])
    const seen: unknown[] = []
    for (const path of [`/members/${subject.userId}/lifestyle/overview`, `/members/${subject.userId}/lifestyle/entries`, `/members/${subject.userId}/lifestyle/summary?pillar=nutrition`, `/family/members/${subject.userId}`, '/family/members',
      `/members/${subject.userId}/health-profile`, `/members/${subject.userId}/measurements`, '/notifications', '/me/grants', '/me/consents']) {
      const r = await api.get(viewer, path); seen.push(r.body)
    }
    seen.push((await api.get(subject, '/notifications')).body, (await api.get(subject, '/me/access-log').catch(() => ({ body: null }))).body)
    expect(json(seen)).not.toContain(SECRET)
    expect(json(seen)).not.toMatch(/vaping|substance_log|stress_checkin|relaxation|triggers|substanceCount/)
    const audit = await migrator.auditLog.findMany({ where: { subjectUserId: subject.userId } })
    expect(json(audit)).not.toContain(SECRET)
    expect(json(audit)).not.toMatch(/vaping|"substanceCount"|"stressLevel"|"triggers"|"mood"/)
    expect(audit.filter((r) => r.action.startsWith('lifestyle.entry.')).every((r) => Object.keys(r.details as object).sort().join() === 'kind,pillar,source')).toBe(true)
  })
})
