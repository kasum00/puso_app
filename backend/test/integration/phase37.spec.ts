import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'

/**
 * Phase 37: lifestyle in reports (personal, family, link share). Figures are the person's own entries; missing ≠ 0; the private pillars have their own
 * section/scope and never reach a link holder; a stored snapshot is re-filtered by CURRENT access and consent on every read.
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

const DAY = 86_400_000
const ymd = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(ms))
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY - 30_000).toISOString()
const range = (back = 6) => ({ from: ymd(Date.now() - back * DAY), to: ymd(Date.now()) })
const log = (u: User, body: Record<string, unknown>) => request(http()).post('/api/v1/members/me/lifestyle/entries').set(bearer(u.access)).set('Idempotency-Key', randomUUID()).send(body)
const steps = (n: number, daysAgo = 0) => ({ pillar: 'activity', occurredAt: at(daysAgo), steps: n, activeMinutes: 20, workoutType: 'walking' })
const tobacco = (n: number) => ({ pillar: 'substances', kind: 'substance_log', date: ymd(Date.now()), substance: 'tobacco', substanceCount: n })
const stress = { pillar: 'stress', kind: 'stress_checkin', occurredAt: at(0), stressLevel: 4, mood: 2, triggers: ['work'] }
const goal = (u: User, body: Record<string, unknown>) => api.keyed(u, '/members/me/lifestyle/goals', body)
const withConsent = async (name = 'Chủ') => { const u = await signUp(name); await consent(u, 'lifestyle_self_report').expect(200); return u }
type Sec = { code: string; memberId: string; scope: string; data: { available: boolean; source: string; pillars: { pillar: string; status: string; daysWithData: number; daysInPeriod: number; sources: string[]; figures?: Record<string, unknown> }[]; goals: { pillar: string; measure: string; status: string; confirmedByUser: boolean; progress: { value: number | null; state: string } }[] } }
type Rep = { id: string; sections: Sec[]; excluded: { memberId: string; scope: string }[]; period: { from: string; to: string } }
const sec = (r: Rep, code: string, memberId?: string) => r.sections.find((s) => s.code === code && (!memberId || s.memberId === memberId))
const pil = (s: Sec | undefined, p: string) => s?.data.pillars.find((x) => x.pillar === p)
const snapshot = async (u: User, over: Record<string, unknown> = {}) => (await api.keyed(u, '/reports', { kind: 'personal', ...range(), sections: ['lifestyle', 'lifestyle_sensitive'], ...over }).expect(201)).body as Rep
const row = async <T>(sql: string, ...p: unknown[]) => (await migrator.$queryRawUnsafe<T[]>(sql, ...p))[0]
const SENSITIVE_WORDS = /tobacco|substance|stress|mood|triggers|social|căng thẳng|lifestyle_sensitive/i

describe('personal lifestyle report', () => {
  it('opt-in: the default report has no lifestyle; the requested one covers the pillars with source labels, daysInPeriod and no invented zeros', async () => {
    const u = await withConsent()
    await log(u, steps(4200)).expect(201); await log(u, tobacco(0)).expect(201); await log(u, stress).expect(201)
    const def = (await api.get(u, `/reports/personal?${new URLSearchParams(range())}`).expect(200)).body as Rep
    expect(def.sections.some((s) => s.code.startsWith('lifestyle'))).toBe(false)
    const live = (await api.get(u, `/reports/personal?${new URLSearchParams({ ...range(), sections: 'lifestyle,lifestyle_sensitive' })}`).expect(200)).body as Rep
    const l = sec(live, 'lifestyle'); const s = sec(live, 'lifestyle_sensitive')
    expect(l).toMatchObject({ scope: 'lifestyle', memberId: u.userId, data: { source: 'self_report', available: true } })
    expect(l?.data.pillars.map((p) => p.pillar)).toEqual(['nutrition', 'activity', 'sleep']) // exactly the three non-private pillars
    expect(s?.data.pillars.map((p) => p.pillar)).toEqual(['stress', 'substances', 'social'])
    expect(pil(l, 'activity')).toMatchObject({ status: 'available', daysWithData: 1, daysInPeriod: 7, sources: ['self_report'], figures: { activity: { totalSteps: 4200, totalActiveMinutes: 20, workouts: 1 } } })
    expect(pil(l, 'sleep')).toMatchObject({ status: 'no_data', daysWithData: 0 }); expect(pil(l, 'sleep')?.figures).toBeUndefined() // nothing reported ≠ 0
    expect(pil(l, 'nutrition')?.figures).toBeUndefined()
    expect(pil(s, 'substances')?.figures).toMatchObject({ substances: { entries: 1, bySubstance: { tobacco: { daysReported: 1, total: 0, daysNone: 1 } } } }) // a TYPED zero stays zero
    expect(pil(s, 'social')?.status).toBe('no_data')
    expect(JSON.stringify(live)).not.toMatch(/"score"|risk|recommend|nguy cơ|"grade"/i)
  })

  it('date boundaries are inclusive and local; entries outside the period are not counted; the report agrees with the summary endpoint', async () => {
    const u = await withConsent()
    await log(u, steps(1000, 5)).expect(201); await log(u, steps(2000, 2)).expect(201); await log(u, steps(500, 0)).expect(201)
    const narrow = await snapshot(u, { from: ymd(Date.now() - 2 * DAY), to: ymd(Date.now()), sections: ['lifestyle'] })
    expect(pil(sec(narrow, 'lifestyle'), 'activity')).toMatchObject({ daysWithData: 2, daysInPeriod: 3, figures: { activity: { totalSteps: 2500 } } }) // the day-5 entry is outside
    const wide = await snapshot(u, { from: ymd(Date.now() - 5 * DAY), to: ymd(Date.now()), sections: ['lifestyle'] })
    expect(pil(sec(wide, 'lifestyle'), 'activity')).toMatchObject({ daysWithData: 3, daysInPeriod: 6, figures: { activity: { totalSteps: 3500 } } })
    const sum = (await api.get(u, '/members/me/lifestyle/summary?pillar=activity&days=7').expect(200)).body
    expect(sum.activity.totalSteps).toBe(3500) // same arithmetic as the lifestyle screen
    await api.keyed(u, '/reports', { kind: 'personal', from: '2026-02-30', to: '2026-03-01' }).expect(422)
    // `days` = the last N LOCAL days (today included); not combinable with `from`
    const d3 = (await api.get(u, `/reports/personal?days=3&sections=lifestyle`).expect(200)).body as Rep
    expect(d3.period).toEqual({ from: ymd(Date.now() - 2 * DAY), to: ymd(Date.now()) }); expect(pil(sec(d3, 'lifestyle'), 'activity')).toMatchObject({ daysInPeriod: 3, daysWithData: 2 })
    await api.get(u, `/reports/personal?days=3&from=${ymd(Date.now() - DAY)}`).expect(422)
  })

  it('calculated progress is not user-confirmed completion; achieved is confirmed only by the person; archived goals are not in the report', async () => {
    const u = await withConsent()
    const a = (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 1000 }).expect(201)).body
    const b = (await goal(u, { pillar: 'sleep', measure: 'sleep_nights', target: 3 }).expect(201)).body
    const c = (await goal(u, { pillar: 'nutrition', measure: 'meals', target: 3 }).expect(201)).body
    await log(u, steps(1500)).expect(201)
    await request(http()).patch(`/api/v1/lifestyle/goals/${c.id}`).set(bearer(u.access)).send({ status: 'archived' }).expect(200)
    const r = await snapshot(u, { sections: ['lifestyle'] })
    const goals = sec(r, 'lifestyle')?.data.goals ?? []
    const ga = goals.find((g) => g.measure === 'steps_total'); const gb = goals.find((g) => g.measure === 'sleep_nights')
    expect(ga).toMatchObject({ status: 'active', confirmedByUser: false, progress: { value: 1500, state: 'met' } }) // calculated: met, but NOT confirmed
    expect(gb).toMatchObject({ status: 'active', confirmedByUser: false, progress: { value: null, state: 'no_data' } }) // missing ≠ 0 ≠ unmet
    expect(goals.some((g) => g.measure === 'meals')).toBe(false)
    await request(http()).patch(`/api/v1/lifestyle/goals/${a.id}`).set(bearer(u.access)).send({ status: 'achieved' }).expect(200)
    const r2 = await snapshot(u, { sections: ['lifestyle'] })
    expect(sec(r2, 'lifestyle')?.data.goals.find((g) => g.measure === 'steps_total')).toMatchObject({ status: 'achieved', confirmedByUser: true, progress: { state: 'not_tracked' } })
    void b
  })

  it('a live report follows edits/deletes; a stored snapshot is immutable; another user gets 404 for it', async () => {
    const u = await withConsent(); const other = await signUp()
    const e = (await log(u, steps(900)).expect(201)).body
    const snap = await snapshot(u, { sections: ['lifestyle'] })
    await request(http()).delete(`/api/v1/lifestyle/entries/${e.id}`).set(bearer(u.access))
    const live = (await api.get(u, `/reports/personal?${new URLSearchParams({ ...range(), sections: 'lifestyle' })}`).expect(200)).body as Rep
    expect(pil(sec(live, 'lifestyle'), 'activity')?.status).toBe('no_data')
    expect(pil(sec((await api.get(u, `/reports/${snap.id}`).expect(200)).body, 'lifestyle'), 'activity')?.figures).toMatchObject({ activity: { totalSteps: 900 } })
    await api.get(other, `/reports/${snap.id}`).expect(404)
  })

  it('validation: unknown section codes and a personal report for someone else are refused', async () => {
    const u = await withConsent(); const o = await signUp()
    await api.get(u, `/reports/personal?sections=lifestyle,nope`).expect(422)
    await api.keyed(u, '/reports', { kind: 'personal', ...range(), sections: ['lifestyle'], memberIds: [o.userId] }).expect(422)
  })
})

describe('family lifestyle report: scope separation, revocation, cross-user access', () => {
  it('lifestyle opens only the three non-private pillars and never reveals the others; both scopes open both; a stranger is refused', async () => {
    const owner = await withConsent(); const viewer = await signUp('Con'); const stranger = await signUp('Lạ')
    await relate(viewer, owner)
    await log(owner, steps(3000)).expect(201); await log(owner, tobacco(5)).expect(201); await log(owner, stress).expect(201)
    const ask = { kind: 'family', memberIds: [owner.userId], ...range(), sections: ['lifestyle', 'lifestyle_sensitive'] }
    const none = (await api.keyed(viewer, '/reports', ask).expect(201)).body as Rep
    expect(none.sections.filter((s) => s.memberId === owner.userId)).toEqual([])
    await share(owner, viewer, ['lifestyle'])
    const only = (await api.keyed(viewer, '/reports', ask).expect(201)).body as Rep
    expect(only.sections.filter((s) => s.memberId === owner.userId).map((s) => s.code)).toEqual(['lifestyle'])
    expect(only.excluded).toEqual(expect.arrayContaining([{ memberId: owner.userId, scope: 'lifestyle_sensitive' }]))
    const text = JSON.stringify(only.sections)
    expect(text).not.toMatch(SENSITIVE_WORDS)
    expect(pil(sec(only, 'lifestyle'), 'activity')?.figures).toMatchObject({ activity: { totalSteps: 3000 } })
    await share(owner, viewer, ['lifestyle', 'lifestyle_sensitive'])
    const both = (await api.keyed(viewer, '/reports', ask).expect(201)).body as Rep
    expect(both.sections.filter((s) => s.memberId === owner.userId).map((s) => s.code)).toEqual(['lifestyle', 'lifestyle_sensitive'])
    expect(pil(sec(both, 'lifestyle_sensitive'), 'substances')?.figures).toMatchObject({ substances: { bySubstance: { tobacco: { total: 5 } } } })
    // only `lifestyle_sensitive` without `lifestyle`: the sensitive section alone, the ordinary one is excluded
    await share(owner, viewer, ['lifestyle_sensitive'])
    const sOnly = (await api.keyed(viewer, '/reports', ask).expect(201)).body as Rep
    expect(sOnly.sections.filter((s) => s.memberId === owner.userId).map((s) => s.code)).toEqual(['lifestyle_sensitive'])
    // a stranger cannot name the owner; a snapshot of the viewer is not the stranger's
    await api.keyed(stranger, '/reports', ask).expect(422)
    await api.get(stranger, `/reports/${both.id}`).expect(404)
    const audit = await row<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE subject_user_id = $1::uuid AND actor_user_id = $2::uuid AND action = 'data.lifestyle_sensitive_entry.read'`, owner.userId, viewer.userId)
    expect(audit?.n).toBeGreaterThan(0) // reading private pillars through a report is audited like any other read
  })

  it('a stored snapshot never outlives a revoked scope: revoking lifestyle_sensitive removes only that section, revoking all removes both', async () => {
    const owner = await withConsent(); const viewer = await signUp('Con')
    await relate(viewer, owner)
    await log(owner, steps(100)).expect(201); await log(owner, tobacco(2)).expect(201)
    await share(owner, viewer, ['lifestyle', 'lifestyle_sensitive'])
    const snap = (await api.keyed(viewer, '/reports', { kind: 'family', memberIds: [owner.userId], ...range(), sections: ['lifestyle', 'lifestyle_sensitive'] }).expect(201)).body as Rep
    expect((await api.get(viewer, `/reports/${snap.id}`).expect(200)).body.sections).toHaveLength(2)
    await share(owner, viewer, ['lifestyle'])
    const a = (await api.get(viewer, `/reports/${snap.id}`).expect(200)).body as Rep
    expect(a.sections.map((s) => s.code)).toEqual(['lifestyle']); expect(JSON.stringify(a.sections)).not.toMatch(/tobacco/)
    for (const g of (await api.get(owner, '/me/grants').expect(200)).body.items as { id: string }[]) await api.del(owner, `/me/grants/${g.id}`).expect(204)
    const b = (await api.get(viewer, `/reports/${snap.id}`).expect(200)).body as Rep
    expect(b.sections.filter((s) => s.memberId === owner.userId)).toEqual([])
    const liveB = (await api.get(viewer, `/reports/family?${new URLSearchParams({ ...range(), sections: 'lifestyle,lifestyle_sensitive', memberIds: owner.userId })}`).expect(200)).body as Rep
    expect(liveB.sections.some((s) => s.memberId === owner.userId)).toBe(false)
  })
})

describe('link sharing of a lifestyle report', () => {
  const view = (token: string) => request(http()).get(`/api/v1/reports/shared/${token}`)
  const tokenOf = (url: string) => url.split('/').pop() as string

  it('a link never carries the private pillars (and does not say they exist); it needs CURRENT consent at share time and on every view', async () => {
    const u = await withConsent()
    await log(u, steps(2500)).expect(201); await log(u, tobacco(7)).expect(201); await log(u, stress).expect(201)
    const snap = await snapshot(u)
    expect(sec(snap, 'lifestyle_sensitive')).toBeDefined() // the owner sees their own private data
    const link = (await api.keyed(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }).expect(201)).body
    const t = tokenOf(link.url)
    const pub = (await view(t).expect(200)).body as Rep
    expect(pub.sections.map((s) => s.code)).toEqual(['lifestyle'])
    const text = JSON.stringify(pub)
    expect(text).not.toMatch(SENSITIVE_WORDS); expect(pub.excluded).toEqual([]) // no hint that sections were withheld
    expect(pil(sec(pub, 'lifestyle'), 'activity')?.figures).toMatchObject({ activity: { totalSteps: 2500 } })
    // consent withdrawn ⇒ the same link now shows no lifestyle at all; sharing a new link is refused
    await consent(u, 'lifestyle_self_report', false).expect(200)
    expect(((await view(t).expect(200)).body as Rep).sections).toEqual([])
    expect((await api.keyed(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + DAY).toISOString() }).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    // consent back ⇒ it shows again (the snapshot is unchanged); revoking the link ⇒ 404
    await consent(u, 'lifestyle_self_report').expect(200)
    expect(((await view(t).expect(200)).body as Rep).sections.map((s) => s.code)).toEqual(['lifestyle'])
    const shares = (await api.get(u, '/reports/shares').expect(200)).body.items as { id: string }[]
    await api.del(u, `/reports/shares/${shares[0]?.id}`).expect(204)
    await view(t).expect(404)
  })

  it('audit and logs of report creation/sharing hold counts only — no pillar, value or token', async () => {
    const u = await withConsent()
    await log(u, tobacco(9)).expect(201)
    const snap = await snapshot(u)
    const link = (await api.keyed(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + DAY).toISOString() }).expect(201)).body
    await view(tokenOf(link.url)).expect(200)
    const rows = await migrator.$queryRawUnsafe<{ action: string; details: unknown }[]>(`SELECT action, details FROM audit_logs WHERE subject_user_id = $1::uuid AND action LIKE 'report.%'`, u.userId)
    expect(rows.length).toBeGreaterThanOrEqual(3)
    const text = JSON.stringify(rows)
    expect(text).not.toMatch(/tobacco|substance|stress|lifestyle_sensitive/i); expect(text).not.toContain(tokenOf(link.url))
    const notes = await row<{ n: number }>(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1::uuid AND template_code LIKE 'report%'`, u.userId).catch(() => ({ n: 0 }))
    expect(notes?.n ?? 0).toBe(0)
  })
})
