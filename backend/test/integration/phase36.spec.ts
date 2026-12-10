import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { nextOccurrence, sendLifestyleReminders } from '../../src/modules/lifestyle'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { H } from './health-helpers'

/**
 * Phase 36: lifestyle goals (progress DERIVED from the person's own entries) and in-app lifestyle reminders (a worker job).
 * Goals follow each pillar's own scope; reminders are the owner's alone. Nothing here is a clinical target, score or recommendation.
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

const justNow = () => new Date(Date.now() - 30_000).toISOString()
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const log = (u: User, body: Record<string, unknown>) => request(http()).post('/api/v1/members/me/lifestyle/entries').set(bearer(u.access)).set('Idempotency-Key', randomUUID()).send(body)
const activity = (over: Record<string, unknown> = {}) => ({ pillar: 'activity', occurredAt: justNow(), steps: 4200, activeMinutes: 35, workoutType: 'walking', ...over })
const subst = (over: Record<string, unknown> = {}) => ({ pillar: 'substances', kind: 'substance_log', date: today(), substance: 'tobacco', substanceCount: 0, ...over })
const goal = (u: User, body: Record<string, unknown>, member = 'me', key: string = randomUUID()) => api.keyed(u, `/members/${member}/lifestyle/goals`, body, key)
const goals = (u: User, qs = '', member = 'me') => api.get(u, `/members/${member}/lifestyle/goals${qs}`)
const patchGoal = (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/lifestyle/goals/${id}`).set(bearer(u.access)).send(body)
type GoalRow = { id: string; pillar: string; progress: { value: number | null; state: string; fraction: number | null }; status: string }
const one = async (u: User, id: string) => ((await goals(u).expect(200)).body.items as GoalRow[]).find((g) => g.id === id)
const withConsent = async () => { const u = await signUp('Người dùng'); await consent(u, 'lifestyle_self_report').expect(200); return u }
const count = async (sql: string, ...p: unknown[]) => Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(sql, ...p))[0]?.n)
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))

describe('lifestyle goals: creation and validation', () => {
  it('needs lifestyle_self_report consent; only the closed catalogue; strict body (no title/free text)', async () => {
    const u = await signUp()
    expect((await goal(u, { pillar: 'activity', measure: 'steps_total', target: 5000 }).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    await consent(u, 'lifestyle_self_report').expect(200)
    const g = (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 5000 }).expect(201)).body
    expect(g).toMatchObject({ pillar: 'activity', measure: 'steps_total', direction: 'at_least', target: 5000, period: 'day', status: 'active', progress: { value: null, state: 'no_data', fraction: null, source: 'self_report' } })
    for (const bad of [
      { pillar: 'activity', measure: 'sleep_nights', target: 3 }, // a measure of another pillar
      { pillar: 'activity', measure: 'steps_total', direction: 'at_most', target: 3 }, // only chosen limits may be at_most
      { pillar: 'activity', measure: 'steps_total', target: 0 }, { pillar: 'activity', measure: 'steps_total', target: -1 },
      { pillar: 'activity', measure: 'steps_total', target: 5, title: 'Giảm cân' }, { pillar: 'activity', measure: 'steps_total', target: 5, risk: 'low' },
      { pillar: 'activity', measure: 'nope', target: 5 }, { pillar: 'weight', measure: 'steps_total', target: 5 },
    ]) await goal(u, bad).expect(422)
    expect((await goal(u, { pillar: 'sleep', measure: 'sleep_nights', target: 5, dueDate: '2020-01-01' }).expect(422)).body.code).toBe('VALIDATION_FAILED')
  })

  it('every pillar has goals; the same active goal twice is a 409; the same Idempotency-Key creates ONE', async () => {
    const u = await withConsent()
    const catalogue: [string, string][] = [['activity', 'steps_total'], ['activity', 'active_minutes_total'], ['activity', 'workouts'], ['sleep', 'sleep_nights'], ['sleep', 'sleep_minutes_avg'], ['nutrition', 'meals'], ['nutrition', 'vegetable_times'],
      ['nutrition', 'fruit_times'], ['stress', 'stress_checkins'], ['stress', 'relaxation_minutes'], ['stress', 'relaxation_sessions'], ['social', 'social_contacts'], ['social', 'social_minutes']]
    for (const [pillar, measure] of catalogue) await goal(u, { pillar, measure, target: 3, period: 'week' }).expect(201)
    for (const m of ['tobacco', 'vaping', 'alcohol', 'passive_smoke']) await goal(u, { pillar: 'substances', measure: `substance_${m}`, direction: 'at_most', target: 2 }).expect(201)
    await goal(u, { pillar: 'nutrition', measure: 'sugary_drink_times', direction: 'at_most', target: 1 }).expect(201)
    expect(((await goals(u).expect(200)).body.items as unknown[]).length).toBe(18)
    expect((await goal(u, { pillar: 'social', measure: 'social_contacts', target: 9, period: 'week' }).expect(409)).body.code).toBe('CONFLICT')
    const u2 = await withConsent(); const key = randomUUID()
    const a = await goal(u2, { pillar: 'sleep', measure: 'sleep_nights', target: 5 }, 'me', key).expect(201)
    const b = await goal(u2, { pillar: 'sleep', measure: 'sleep_nights', target: 5 }, 'me', key).expect(201)
    expect(b.body.id).toBe(a.body.id)
    expect(await count('SELECT count(*) AS n FROM lifestyle_goals WHERE subject_user_id = $1::uuid', u2.userId)).toBe(1)
  })

  it('at most 20 active goals; archiving frees a slot', async () => {
    const u = await withConsent()
    const mk = (pillar: string, ms: string[]) => ms.flatMap((measure) => ['day', 'week'].map((period) => ({ pillar, measure, period })))
    const all = [...mk('activity', ['steps_total', 'active_minutes_total', 'workouts']), ...mk('sleep', ['sleep_nights', 'sleep_minutes_avg']), ...mk('nutrition', ['meals', 'vegetable_times', 'fruit_times']), ...mk('stress', ['stress_checkins', 'relaxation_minutes', 'relaxation_sessions'])]
    expect(all.length).toBeGreaterThanOrEqual(21)
    let first = ''
    for (const [i, g] of all.slice(0, 20).entries()) { const r = await goal(u, { ...g, target: 2 }).expect(201); if (i === 0) first = r.body.id }
    expect((await goal(u, { ...(all[20] as object), target: 2 }).expect(409)).body.code).toBe('LIMIT_REACHED')
    await patchGoal(u, first, { status: 'archived' }).expect(200)
    await goal(u, { ...(all[20] as object), target: 2 }).expect(201)
  })
})

describe('lifestyle goals: progress is derived from entries; missing ≠ 0 ≠ unmet', () => {
  it('no entries → no_data; entries → value/fraction/met; DELETING an entry lowers progress immediately; nothing is stored or duplicated', async () => {
    const u = await withConsent()
    const g = (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 5000 }).expect(201)).body
    expect((await one(u, g.id))?.progress).toMatchObject({ value: null, state: 'no_data', fraction: null })
    const e1 = (await log(u, activity()).expect(201)).body
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 4200, state: 'in_progress', fraction: 0.84 })
    const e2 = (await log(u, activity({ steps: 1000 })).expect(201)).body
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 5200, state: 'met', fraction: 1 })
    await api.del(u, `/lifestyle/entries/${e2.id}`).expect(204)
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 4200, state: 'in_progress' })
    await api.del(u, `/lifestyle/entries/${e1.id}`).expect(204)
    expect((await one(u, g.id))?.progress).toMatchObject({ value: null, state: 'no_data', fraction: null }) // gone — not "0 steps / unmet"
    expect(await count(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'lifestyle_goals' AND column_name IN ('progress', 'value', 'score')`)).toBe(0)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid AND deleted_at IS NULL', u.userId)).toBe(0) // goals wrote no measurement
  })

  it('an at_most limit: no log = no_data (NOT "within limit"); a typed 0 = within; over = over_limit — a comparison with their own number, never a verdict', async () => {
    const u = await withConsent()
    const g = (await goal(u, { pillar: 'substances', measure: 'substance_tobacco', direction: 'at_most', target: 3 }).expect(201)).body
    expect((await one(u, g.id))?.progress).toMatchObject({ value: null, state: 'no_data', fraction: null })
    await log(u, subst({ substanceCount: 0 })).expect(201)
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 0, state: 'within_limit', fraction: null })
    await log(u, subst({ substanceCount: 5 })).expect(201)
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 5, state: 'over_limit' })
    expect(json((await goals(u).expect(200)).body).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>")).not.toMatch(/failed|unmet|risk|score|bad|good|nguy|điểm/i)
  })

  it('counts come from the same data as the summary; entries of another pillar do not count', async () => {
    const u = await withConsent()
    const g = (await goal(u, { pillar: 'nutrition', measure: 'vegetable_times', target: 4 }).expect(201)).body
    const m = (await goal(u, { pillar: 'nutrition', measure: 'meals', target: 2 }).expect(201)).body
    await log(u, { pillar: 'nutrition', kind: 'diet_habit', date: today(), vegetableTimes: 3 }).expect(201)
    await log(u, { pillar: 'nutrition', kind: 'meal', occurredAt: justNow(), mealType: 'lunch', foodGroups: ['vegetables'] }).expect(201)
    await log(u, activity()).expect(201)
    expect((await one(u, g.id))?.progress).toMatchObject({ value: 3, state: 'in_progress' })
    expect((await one(u, m.id))?.progress).toMatchObject({ value: 1, state: 'in_progress' })
    const s = (await api.get(u, '/members/me/lifestyle/summary?pillar=nutrition&days=7').expect(200)).body
    expect(s.nutrition.mealsLogged).toBe(1); expect(s.nutrition.habits.vegetableTimes.total).toBe(3)
  })
})

describe('lifestyle goals: lifecycle', () => {
  it('active → achieved (set by the person, never inferred) → active; archived is final; target/due can change; goals are never deleted', async () => {
    const u = await withConsent()
    const g = (await goal(u, { pillar: 'sleep', measure: 'sleep_nights', target: 1, period: 'week' }).expect(201)).body
    await log(u, { pillar: 'sleep', bedtime: new Date(Date.now() - 9 * H).toISOString(), wakeTime: new Date(Date.now() - 2 * H).toISOString() }).expect(201)
    expect((await one(u, g.id))?.status).toBe('active') // meeting the target never flips the status by itself
    expect((await patchGoal(u, g.id, { target: 6 }).expect(200)).body).toMatchObject({ target: 6, status: 'active' })
    expect((await patchGoal(u, g.id, { status: 'achieved' }).expect(200)).body).toMatchObject({ status: 'achieved', progress: { value: null, state: 'not_tracked' } })
    await patchGoal(u, g.id, { status: 'active' }).expect(200)
    await patchGoal(u, g.id, { dueDate: '2099-01-01' }).expect(200)
    await patchGoal(u, g.id, { dueDate: null }).expect(200)
    await patchGoal(u, g.id, {}).expect(422); await patchGoal(u, g.id, { measure: 'sleep_minutes_avg' }).expect(422); await patchGoal(u, g.id, { pillar: 'activity' }).expect(422)
    await patchGoal(u, g.id, { status: 'archived' }).expect(200)
    expect((await patchGoal(u, g.id, { status: 'active' }).expect(409)).body.code).toBe('INVALID_STATE_TRANSITION')
    expect(((await goals(u, '?status=archived').expect(200)).body.items as { id: string }[]).map((x) => x.id)).toEqual([g.id])
    await request(http()).delete(`/api/v1/lifestyle/goals/${g.id}`).set(bearer(u.access)).expect(404) // no DELETE route: archiving is the end
  })
})

describe('lifestyle goals: authorization and sensitive isolation', () => {
  it('read follows the pillar scope; nobody but the owner writes; strangers get 404; the BD-68 goals API never shows them', async () => {
    const owner = await withConsent(); const viewer = await signUp('Con'); const stranger = await signUp('Lạ')
    await relate(viewer, owner)
    const act = (await goal(owner, { pillar: 'activity', measure: 'steps_total', target: 5000 }).expect(201)).body
    const str = (await goal(owner, { pillar: 'stress', measure: 'stress_checkins', target: 3 }).expect(201)).body
    const sub = (await goal(owner, { pillar: 'substances', measure: 'substance_alcohol', direction: 'at_most', target: 2 }).expect(201)).body
    await goals(viewer, '', owner.userId).expect(403) // related but no scope
    await share(owner, viewer, ['lifestyle'])
    expect(((await goals(viewer, '', owner.userId).expect(200)).body.items as GoalRow[]).map((x) => x.id)).toEqual([act.id]) // sensitive goals are ABSENT, not hidden-with-a-count
    await goals(viewer, '?pillar=stress', owner.userId).expect(403); await goals(viewer, '?pillar=substances', owner.userId).expect(403)
    expect((await goals(viewer, '?pillar=activity', owner.userId).expect(200)).body.items).toHaveLength(1)
    await share(owner, viewer, ['lifestyle', 'lifestyle_sensitive'])
    expect(((await goals(viewer, '', owner.userId).expect(200)).body.items as GoalRow[]).map((x) => x.id).sort()).toEqual([act.id, str.id, sub.id].sort())
    // read grants never write
    await goal(viewer, { pillar: 'activity', measure: 'workouts', target: 1 }, owner.userId).expect(403)
    await goal(viewer, { pillar: 'stress', measure: 'relaxation_minutes', target: 1 }, owner.userId).expect(403)
    expect([403, 404]).toContain((await patchGoal(viewer, act.id, { status: 'archived' })).status)
    expect(await count(`SELECT count(*) AS n FROM lifestyle_goals WHERE id = $1::uuid AND status = 'active'`, act.id)).toBe(1)
    // strangers learn nothing
    await goals(stranger, '', owner.userId).expect(404); await goal(stranger, { pillar: 'activity', measure: 'workouts', target: 1 }, owner.userId).expect(404)
    expect((await patchGoal(stranger, act.id, { target: 1 })).status).toBe(404)
    expect((await patchGoal(owner, randomUUID(), { target: 1 })).status).toBe(404)
    // BD-68 personal goals are a different thing: none of these appear there, and `summary` never opens them
    expect((await api.get(owner, '/members/me/goals').expect(200)).body.items).toHaveLength(0)
    await share(owner, viewer, ['summary'])
    await goals(viewer, '', owner.userId).expect(403)
  })

  it('revoking the scope stops reads at once; audit carries no free text; sensitive reads are audited as sensitive', async () => {
    const owner = await withConsent(); const viewer = await signUp('Con'); await relate(viewer, owner)
    await goal(owner, { pillar: 'social', measure: 'social_contacts', target: 3 }).expect(201)
    await share(owner, viewer, ['lifestyle_sensitive'])
    expect((await goals(viewer, '?pillar=social', owner.userId).expect(200)).body.items).toHaveLength(1)
    const rows = await migrator.$queryRawUnsafe<{ action: string; resource_type: string; scope: string | null; details: unknown }[]>(`SELECT action, resource_type, scope, details FROM audit_logs WHERE subject_user_id = $1::uuid AND (action LIKE 'lifestyle.goal.%' OR action = 'data.lifestyle_sensitive_entry.read') ORDER BY occurred_at`, owner.userId)
    expect(rows.find((r) => r.action === 'lifestyle.goal.created')).toMatchObject({ resource_type: 'lifestyle_sensitive_entry', scope: 'lifestyle_sensitive', details: { pillar: 'social' } })
    expect(rows.some((r) => r.action === 'data.lifestyle_sensitive_entry.read')).toBe(true)
    expect(json(rows)).not.toMatch(/social_contacts|target|value/)
    await share(owner, viewer, ['summary'])
    await goals(viewer, '?pillar=social', owner.userId).expect(403)
  })
})

describe('lifestyle reminders: configuration', () => {
  const rem = (u: User, body: Record<string, unknown>, key: string = randomUUID()) => api.keyed(u, '/lifestyle/reminders', body, key)
  const patchRem = (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/lifestyle/reminders/${id}`).set(bearer(u.access)).send(body)

  it('needs consent; validates time and weekdays; computes the next due instant in the person\'s own zone; duplicates and the cap are refused', async () => {
    const u = await signUp()
    expect((await rem(u, { pillar: 'sleep', localTime: '21:30' }).expect(403)).body.code).toBe('CONSENT_REQUIRED')
    await consent(u, 'lifestyle_self_report').expect(200)
    const r = (await rem(u, { pillar: 'sleep', localTime: '21:30', weekdays: [7, 1, 1, 3] }).expect(201)).body
    expect(r).toMatchObject({ pillar: 'sleep', localTime: '21:30', weekdays: [1, 3, 7], enabled: true, timeZone: 'Asia/Ho_Chi_Minh' })
    expect(new Date(r.nextDueAt).getTime()).toBeGreaterThan(Date.now())
    expect(r.nextDueAt).toBe(nextOccurrence(new Date(), '21:30', [1, 3, 7], 'Asia/Ho_Chi_Minh').toISOString())
    for (const bad of [{ pillar: 'sleep', localTime: '24:00' }, { pillar: 'sleep', localTime: '9:5' }, { pillar: 'sleep', localTime: '08:00', weekdays: [] }, { pillar: 'sleep', localTime: '08:00', weekdays: [0] }, { pillar: 'sleep', localTime: '08:00', weekdays: [8] },
      { pillar: 'sleep', localTime: '08:00', message: 'x' }, { pillar: 'weight', localTime: '08:00' }, { localTime: '08:00' }]) await rem(u, bad).expect(422)
    expect((await rem(u, { pillar: 'sleep', localTime: '21:30' }).expect(409)).body.code).toBe('CONFLICT')
    for (let h = 0; h < 11; h++) await rem(u, { pillar: 'activity', localTime: `${String(h).padStart(2, '0')}:00` }).expect(201)
    expect((await rem(u, { pillar: 'activity', localTime: '23:00' }).expect(409)).body.code).toBe('LIMIT_REACHED')
    const key = randomUUID(); const u2 = await withConsent()
    const a = await rem(u2, { pillar: 'stress', localTime: '07:00' }, key).expect(201); const b = await rem(u2, { pillar: 'stress', localTime: '07:00' }, key).expect(201)
    expect(b.body.id).toBe(a.body.id); expect(await count('SELECT count(*) AS n FROM lifestyle_reminders WHERE subject_user_id = $1::uuid', u2.userId)).toBe(1)
  })

  it('only the owner lists/edits/deletes; an edit recomputes the schedule; disabling clears it; enabling needs the current consent; audit hides sensitive pillars', async () => {
    const a = await withConsent(); const b = await withConsent()
    const r = (await rem(a, { pillar: 'stress', localTime: '07:00' }).expect(201)).body
    expect((await api.get(b, '/lifestyle/reminders').expect(200)).body.items).toHaveLength(0)
    expect((await patchRem(b, r.id, { enabled: false })).status).toBe(404)
    await request(http()).delete(`/api/v1/lifestyle/reminders/${r.id}`).set(bearer(b.access)).expect(404)
    const moved = (await patchRem(a, r.id, { localTime: '08:15', weekdays: [2] }).expect(200)).body
    expect(moved).toMatchObject({ localTime: '08:15', weekdays: [2], enabled: true })
    expect(moved.nextDueAt).toBe(nextOccurrence(new Date(), '08:15', [2], 'Asia/Ho_Chi_Minh').toISOString())
    expect((await patchRem(a, r.id, { enabled: false }).expect(200)).body).toMatchObject({ enabled: false, nextDueAt: null })
    await patchRem(a, r.id, {}).expect(422); await patchRem(a, r.id, { pillar: 'sleep' }).expect(422)
    await consent(a, 'lifestyle_self_report', false).expect(200)
    expect((await patchRem(a, r.id, { enabled: true }).expect(403)).body.code).toBe('CONSENT_REQUIRED')
    await consent(a, 'lifestyle_self_report').expect(200)
    expect((await patchRem(a, r.id, { enabled: true }).expect(200)).body.nextDueAt).not.toBeNull()
    await request(http()).delete(`/api/v1/lifestyle/reminders/${r.id}`).set(bearer(a.access)).expect(204)
    expect((await api.get(a, '/lifestyle/reminders').expect(200)).body.items).toHaveLength(0)
    const audit = await migrator.$queryRawUnsafe<{ action: string; details: unknown }[]>(`SELECT action, details FROM audit_logs WHERE action LIKE 'lifestyle.reminder.%' AND subject_user_id = $1::uuid`, a.userId)
    expect(audit.length).toBe(5); expect(json(audit)).not.toMatch(/stress|07:00|08:15/)
  })
})

describe('lifestyle reminders: the worker', () => {
  const rem = (u: User, body: Record<string, unknown>) => api.keyed(u, '/lifestyle/reminders', body, randomUUID())
  const run = (now: Date) => sendLifestyleReminders({ prisma: app.get(PrismaService), adapters: [], now: () => now })
  const inbox = async (u: User) => (await api.get(u, '/notifications').expect(200)).body.items as { type: string; title: string; body: string }[]
  const rows = (u: User) => migrator.$queryRawUnsafe<{ id: string; next_due_at: Date | null; time_zone: string; last_fired_on: Date | null; enabled: boolean }[]>(`SELECT id::text, next_due_at, time_zone, last_fired_on, enabled FROM lifestyle_reminders WHERE subject_user_id = $1::uuid`, u.userId)
  /** The shared test database holds other users' reminders: make only THIS user's due, so a global run touches nobody else. */
  const isolate = async (u: User) => { await migrator.$executeRawUnsafe(`UPDATE lifestyle_reminders SET enabled = false, next_due_at = NULL WHERE subject_user_id <> $1::uuid AND enabled`, u.userId) }
  const reminders = async (u: User) => (await inbox(u)).filter((x) => x.type === 'lifestyle.reminder')
  const toggle = async (u: User, enabled: boolean) => { const id = (await rows(u))[0]?.id; await request(http()).patch(`/api/v1/lifestyle/reminders/${id}`).set(bearer(u.access)).send({ enabled }).expect(200) }

  it('fires ONCE at the due time (names the pillar), advances to the next occurrence, and a repeat/parallel run sends nothing more; in-app only', async () => {
    const u = await withConsent(); await isolate(u)
    const r = (await rem(u, { pillar: 'sleep', localTime: '21:30' }).expect(201)).body
    const due = new Date(r.nextDueAt)
    expect(await run(new Date(due.getTime() - 60_000))).toBe(0) // not yet
    const at = new Date(due.getTime() + 30_000)
    const results = await Promise.all([run(at), run(at), run(at)])
    expect(results.reduce((a, b) => a + b, 0)).toBe(1)
    const n = await reminders(u)
    expect(n).toHaveLength(1)
    expect(n[0]?.body).toContain('giấc ngủ'); expect(n[0]?.body).toContain('chỉ là lời nhắc trong ứng dụng')
    expect(await run(at)).toBe(0)
    const [row] = await rows(u)
    expect((row?.next_due_at as Date).getTime()).toBe(nextOccurrence(at, '21:30', [1, 2, 3, 4, 5, 6, 7], 'Asia/Ho_Chi_Minh').getTime())
    expect(row?.last_fired_on).not.toBeNull()
    expect(await count(`SELECT count(*) AS n FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.recipient_user_id = $1::uuid AND d.channel IN ('sms','push')`, u.userId)).toBe(0)
  })

  it('a SENSITIVE pillar names nothing: no pillar in the text, params or link', async () => {
    const u = await withConsent(); await isolate(u)
    for (const pillar of ['stress', 'substances', 'social']) {
      await migrator.$executeRawUnsafe(`DELETE FROM notifications WHERE recipient_user_id = $1::uuid`, u.userId)
      await migrator.$executeRawUnsafe(`DELETE FROM lifestyle_reminders WHERE subject_user_id = $1::uuid`, u.userId)
      const r = (await rem(u, { pillar, localTime: '06:00' }).expect(201)).body
      expect(await run(new Date(new Date(r.nextDueAt).getTime() + 1000))).toBe(1)
      const [n] = await migrator.$queryRawUnsafe<{ params: unknown; link_path: string; template_code: string }[]>(`SELECT params, link_path, template_code FROM notifications WHERE recipient_user_id = $1::uuid`, u.userId)
      expect(n).toMatchObject({ params: {}, link_path: '/lifestyle', template_code: 'lifestyle.reminder' })
      expect(JSON.stringify(await reminders(u))).not.toMatch(/stress|căng thẳng|thuốc|rượu|xã hội|substance|social|tâm trạng/i)
    }
  })

  it('withdrawn consent → nothing sent (the schedule still advances); muted inbox → nothing; disabled → nothing', async () => {
    const u = await withConsent(); await isolate(u)
    const r = (await rem(u, { pillar: 'activity', localTime: '06:00' }).expect(201)).body
    const at = new Date(new Date(r.nextDueAt).getTime() + 1000)
    await consent(u, 'lifestyle_self_report', false).expect(200)
    expect(await run(at)).toBe(0)
    const next = (await rows(u))[0]?.next_due_at as Date
    expect(next.getTime()).toBeGreaterThan(at.getTime())
    await consent(u, 'lifestyle_self_report').expect(200)
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { inApp: false } }).expect(200)
    expect(await run(new Date(next.getTime() + 1000))).toBe(0) // inbox off → no notification
    expect(await reminders(u)).toHaveLength(0)
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { inApp: true } }).expect(200)
    const n2 = (await rows(u))[0]?.next_due_at as Date
    await toggle(u, false); expect(await run(new Date(n2.getTime() + 1000))).toBe(0)
    await toggle(u, true)
    const n3 = (await rows(u))[0]?.next_due_at as Date
    expect(await run(new Date(n3.getTime() + 1000))).toBe(1)
  })

  it('missed execution (worker was down): a reminder > 3 h late is skipped, never sent late, and the schedule jumps to the next FUTURE time — no burst', async () => {
    const u = await withConsent(); await isolate(u)
    const r = (await rem(u, { pillar: 'nutrition', localTime: '12:00' }).expect(201)).body
    const late = new Date(new Date(r.nextDueAt).getTime() + 5 * H)
    expect(await run(late)).toBe(0)
    expect(await run(late)).toBe(0)
    expect(await reminders(u)).toHaveLength(0)
    const next = (await rows(u))[0]?.next_due_at as Date
    expect(next.getTime()).toBeGreaterThan(late.getTime())
    expect(await run(new Date(next.getTime() + 2 * H))).toBe(1) // inside the grace window it is still sent
  })

  it('a changed time zone moves the schedule instead of firing at the old wall-clock time', async () => {
    const u = await withConsent(); await isolate(u)
    const r = (await rem(u, { pillar: 'sleep', localTime: '09:00' }).expect(201)).body
    await migrator.$executeRawUnsafe(`UPDATE users SET time_zone = 'America/New_York' WHERE id = $1::uuid`, u.userId)
    const at = new Date(new Date(r.nextDueAt).getTime() + 1000)
    await run(at)
    const [row] = await rows(u)
    expect(row?.time_zone).toBe('America/New_York')
    expect((row?.next_due_at as Date).getTime()).toBe(nextOccurrence(at, '09:00', [1, 2, 3, 4, 5, 6, 7], 'America/New_York').getTime())
  })

  it('a suspended account is not reminded; reminders add no measurement and never reach another user', async () => {
    const u = await withConsent(); const other = await signUp('Khác'); await isolate(u)
    const r = (await rem(u, { pillar: 'activity', localTime: '06:00' }).expect(201)).body
    const at = new Date(new Date(r.nextDueAt).getTime() + 1000)
    await migrator.$executeRawUnsafe(`UPDATE users SET status = 'suspended' WHERE id = $1::uuid`, u.userId)
    expect(await run(at)).toBe(0)
    await migrator.$executeRawUnsafe(`UPDATE users SET status = 'active' WHERE id = $1::uuid`, u.userId)
    expect(await run(at)).toBe(1)
    expect((await inbox(other)).filter((x) => x.type === 'lifestyle.reminder')).toHaveLength(0)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })
})
