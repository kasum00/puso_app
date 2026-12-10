import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { pinDate } from './health-helpers'

/**
 * Phase 38 QA: (1) midnight / week / time-zone boundaries for entries, summaries, goals and reports with a PINNED clock;
 * (2) one consolidated authorization matrix over every lifestyle endpoint: anonymous, stranger, related-without-grant, each scope, revoked.
 * An endpoint may answer differently per actor, but a non-owner must never learn whether an id exists, and sensitive content must reach only `lifestyle_sensitive`.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)
const http = () => app.getHttpServer()
beforeAll(async () => { app = await startTestApp({ sms, env: { ACCESS_TOKEN_TTL_SECONDS: 3600 } }) }) // tests that move the pinned clock stay within one token lifetime
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const log = (u: User, body: Record<string, unknown>) => request(http()).post('/api/v1/members/me/lifestyle/entries').set(bearer(u.access)).set('Idempotency-Key', randomUUID()).send(body)
const withConsent = async (name = 'Chủ') => { const u = await signUp(name); await consent(u, 'lifestyle_self_report').expect(200); return u }
const steps = (n: number, occurredAt: string) => ({ pillar: 'activity', occurredAt, steps: n, activeMinutes: 10, workoutType: 'walking' })
const goal = (u: User, body: Record<string, unknown>) => api.keyed(u, '/members/me/lifestyle/goals', body)

describe('midnight, week and time-zone boundaries (pinned clock)', () => {
  // 17:00:30Z on Tue 8 Dec 2026 = 00:00:30 Wed 9 Dec in Ho Chi Minh, but still 09:00:30 Tue 8 Dec in Los Angeles.
  pinDate('2026-12-08T17:00:30.000Z')
  const E1 = '2026-12-08T16:59:00.000Z' // VN 23:59 on the 8th · LA 08:59 on the 8th
  const E2 = '2026-12-08T17:00:10.000Z' // VN 00:00:10 on the 9th · LA 09:00 on the 8th

  async function twoUsers() {
    const vn = await withConsent('VN'); const la = await withConsent('LA')
    await api.put(vn, '/me', { timeZone: 'Asia/Ho_Chi_Minh' }).catch(() => undefined)
    await request(http()).patch('/api/v1/me').set(bearer(vn.access)).send({ timeZone: 'Asia/Ho_Chi_Minh' }).expect(200)
    await request(http()).patch('/api/v1/me').set(bearer(la.access)).send({ timeZone: 'America/Los_Angeles' }).expect(200)
    for (const u of [vn, la]) { await log(u, steps(1000, E1)).expect(201); await log(u, steps(2000, E2)).expect(201) }
    return { vn, la }
  }

  it('the same two instants fall on two local days in Ho Chi Minh and on one in Los Angeles — in entries, summary, overview and a 1-day report', async () => {
    const { vn, la } = await twoUsers()
    const dates = async (u: User) => ((await api.get(u, '/members/me/lifestyle/entries?pillar=activity').expect(200)).body.items as { localDate: string }[]).map((e) => e.localDate).sort()
    expect(await dates(vn)).toEqual(['2026-12-08', '2026-12-09']); expect(await dates(la)).toEqual(['2026-12-08', '2026-12-08'])
    expect((await api.get(vn, '/members/me/lifestyle/summary?pillar=activity&days=7').expect(200)).body).toMatchObject({ daysWithData: 2, activity: { totalSteps: 3000 }, to: '2026-12-09' })
    expect((await api.get(la, '/members/me/lifestyle/summary?pillar=activity&days=7').expect(200)).body).toMatchObject({ daysWithData: 1, activity: { totalSteps: 3000 }, to: '2026-12-08' })
    const pill = (b: { pillars: { pillar: string; daysWithData7d: number }[] }) => b.pillars.find((p) => p.pillar === 'activity')?.daysWithData7d
    expect(pill((await api.get(vn, '/members/me/lifestyle/overview').expect(200)).body)).toBe(2); expect(pill((await api.get(la, '/members/me/lifestyle/overview').expect(200)).body)).toBe(1)
    const rep = async (u: User) => (await api.get(u, '/reports/personal?days=1&sections=lifestyle').expect(200)).body as { period: { from: string; to: string }; sections: { data: { pillars: { pillar: string; figures?: { activity: { totalSteps: number } } }[] } }[] }
    const rv = await rep(vn); const rl = await rep(la)
    expect(rv.period).toEqual({ from: '2026-12-09', to: '2026-12-09' }); expect(rv.sections[0]?.data.pillars.find((p) => p.pillar === 'activity')?.figures?.activity.totalSteps).toBe(2000) // only what falls on the 9th
    expect(rl.period).toEqual({ from: '2026-12-08', to: '2026-12-08' }); expect(rl.sections[0]?.data.pillars.find((p) => p.pillar === 'activity')?.figures?.activity.totalSteps).toBe(3000)
  })

  it('a day goal counts only the person\'s own local day; a week goal runs Monday→Sunday and rolls over at the person\'s own midnight', async () => {
    const { vn, la } = await twoUsers()
    const day = async (u: User) => (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 2500, period: 'day' }).expect(201)).body
    const week = async (u: User) => (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 2500, period: 'week' }).expect(201)).body
    const [dv, dl, wv, wl] = [await day(vn), await day(la), await week(vn), await week(la)]
    expect(dv).toMatchObject({ periodStart: '2026-12-09', progress: { value: 2000, state: 'in_progress' } }) // VN: only the 9th
    expect(dl).toMatchObject({ periodStart: '2026-12-08', progress: { value: 3000, state: 'met' } }) // LA: both entries are the 8th
    expect(wv).toMatchObject({ periodStart: '2026-12-07', periodEnd: '2026-12-13', progress: { value: 3000, state: 'met' } })
    expect(wl).toMatchObject({ periodStart: '2026-12-07', periodEnd: '2026-12-13', progress: { value: 3000, state: 'met' } })
  })

  it('week roll-over: at Sunday 17:00:30Z it is already Monday in Ho Chi Minh (new week, nothing reported yet — not 0) and still Sunday in Los Angeles (same week)', async () => {
    jest.setSystemTime(new Date('2026-12-13T16:30:00.000Z')) // Sun 23:30 VN · Sun 08:30 LA
    const vn = await withConsent('VN'); const la = await withConsent('LA')
    await request(http()).patch('/api/v1/me').set(bearer(vn.access)).send({ timeZone: 'Asia/Ho_Chi_Minh' }).expect(200)
    await request(http()).patch('/api/v1/me').set(bearer(la.access)).send({ timeZone: 'America/Los_Angeles' }).expect(200)
    const ids: Record<string, { week: string; day: string }> = {}
    for (const [k, u] of [['vn', vn], ['la', la]] as const) {
      await log(u, steps(1000, '2026-12-13T16:29:00.000Z')).expect(201)
      ids[k] = { week: (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 500, period: 'week' }).expect(201)).body.id, day: (await goal(u, { pillar: 'activity', measure: 'steps_total', target: 500, period: 'day' }).expect(201)).body.id }
    }
    jest.setSystemTime(new Date('2026-12-13T17:00:30.000Z'))
    const read = async (u: User, id: string) => ((await api.get(u, '/members/me/lifestyle/goals?pillar=activity').expect(200)).body.items as { id: string; periodStart: string; periodEnd: string; progress: { value: number | null; state: string } }[]).find((g) => g.id === id)
    expect(await read(vn, ids.vn?.week as string)).toMatchObject({ periodStart: '2026-12-14', periodEnd: '2026-12-20', progress: { value: null, state: 'no_data' } })
    expect(await read(vn, ids.vn?.day as string)).toMatchObject({ periodStart: '2026-12-14', progress: { value: null, state: 'no_data' } })
    expect(await read(la, ids.la?.week as string)).toMatchObject({ periodStart: '2026-12-07', periodEnd: '2026-12-13', progress: { value: 1000, state: 'met' } })
    expect(await read(la, ids.la?.day as string)).toMatchObject({ periodStart: '2026-12-13', progress: { value: 1000, state: 'met' } })
  })

  it('an entry cannot be dated in the future and a time-zone change does not rewrite old entries', async () => {
    const { vn } = await twoUsers()
    await log(vn, steps(10, '2026-12-08T20:00:00.000Z')).expect(422) // 3 hours ahead of the pinned clock
    await request(http()).patch('/api/v1/me').set(bearer(vn.access)).send({ timeZone: 'America/Los_Angeles' }).expect(200)
    const items = (await api.get(vn, '/members/me/lifestyle/entries?pillar=activity').expect(200)).body.items as { localDate: string }[]
    expect(items.map((e) => e.localDate).sort()).toEqual(['2026-12-08', '2026-12-09']) // the entries keep the day they were written on
  })
})

describe('authorization matrix over every lifestyle endpoint', () => {
  const SECRET_NOTE = 'bi-mat-xa-hoi-38'
  const SECRET_COUNT = 77
  interface Cast { owner: User; anon: null; stranger: User; related: User; L: User; S: User; LS: User; revoked: User; entry: string; sEntry: string; goalId: string; sGoalId: string; reminderId: string }
  let c: Cast

  beforeAll(async () => {
    const owner = await withConsent('Chủ dữ liệu')
    const [stranger, related, L, S, LS, revoked] = await Promise.all(['Lạ', 'Quen', 'L', 'S', 'LS', 'Hủy'].map((n) => signUp(n)))
    for (const v of [related, L, S, LS, revoked]) await relate(v as User, owner)
    await share(owner, L as User, ['lifestyle']); await share(owner, S as User, ['lifestyle_sensitive']); await share(owner, LS as User, ['lifestyle', 'lifestyle_sensitive']); await share(owner, revoked as User, ['lifestyle', 'lifestyle_sensitive'])
    const now = new Date(Date.now() - 60_000).toISOString()
    const entry = (await log(owner, { pillar: 'activity', occurredAt: now, steps: 4321, activeMinutes: 11, workoutType: 'walking' }).expect(201)).body.id as string
    const sEntry = (await log(owner, { pillar: 'social', kind: 'social_contact', occurredAt: now, socialType: 'call', socialWith: 'family', socialMinutes: 20, supportLevel: 4, note: SECRET_NOTE }).expect(201)).body.id as string
    await log(owner, { pillar: 'substances', kind: 'substance_log', date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()), substance: 'tobacco', substanceCount: SECRET_COUNT }).expect(201)
    const goalId = (await goal(owner, { pillar: 'activity', measure: 'steps_total', target: 5000 }).expect(201)).body.id as string
    const sGoalId = (await goal(owner, { pillar: 'social', measure: 'social_contacts', target: 3 }).expect(201)).body.id as string
    const reminderId = (await api.keyed(owner, '/lifestyle/reminders', { pillar: 'activity', localTime: '08:00', weekdays: [1, 2, 3, 4, 5, 6, 7] }).expect(201)).body.id as string
    // `revoked` had both scopes and lost them
    const grants = (await api.get(owner, '/me/grants').expect(200)).body.items as { id: string; granteeUserId?: string; subjectUserId?: string }[]
    const mine = grants.find((g) => (g.granteeUserId ?? '') === (revoked as User).userId)
    expect(mine).toBeDefined(); await api.del(owner, `/me/grants/${mine?.id}`).expect(204)
    c = { owner, anon: null, stranger: stranger as User, related: related as User, L: L as User, S: S as User, LS: LS as User, revoked: revoked as User, entry, sEntry, goalId, sGoalId, reminderId }
  })

  const call = (actor: User | null, method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object) => {
    let r = request(http())[method](`/api/v1${path}`)
    if (actor) r = r.set(bearer(actor.access))
    if (method === 'post') r = r.set('Idempotency-Key', randomUUID())
    return body ? r.send(body) : r
  }
  const leaks = (text: string, overview = false) => text.includes(SECRET_NOTE) || new RegExp(`"(substanceCount|total)":${SECRET_COUNT}\b`).test(text) || (!overview && /"pillar":"(social|stress|substances)"/.test(text)) || /tobacco/.test(text)

  it('member reads: status per actor, and sensitive content reaches only a grant of `lifestyle_sensitive`', async () => {
    const m = `/members/${c.owner.userId}/lifestyle`
    // [path, who may read it → 200]; everyone else answers one of the refusals below
    const reads: [string, (keyof Cast)[], boolean /* sensitive content */][] = [
      [`${m}/overview`, ['owner', 'L', 'LS'], false], [`${m}/summary?pillar=activity&days=7`, ['owner', 'L', 'LS'], false],
      [`${m}/entries`, ['owner', 'L', 'LS'], false], [`${m}/entries?pillar=activity`, ['owner', 'L', 'LS'], false], [`${m}/goals`, ['owner', 'L', 'LS'], false],
      [`${m}/summary?pillar=social&days=7`, ['owner', 'S', 'LS'], true], [`${m}/summary?pillar=substances&days=7`, ['owner', 'S', 'LS'], true],
      [`${m}/entries?pillar=social`, ['owner', 'S', 'LS'], true], [`${m}/goals?pillar=social`, ['owner', 'S', 'LS'], true],
    ]
    const actors = ['anon', 'stranger', 'related', 'L', 'S', 'LS', 'revoked', 'owner'] as const
    for (const [path, ok, sens] of reads) for (const a of actors) {
      const r = await call(c[a] as User | null, 'get', path)
      const allowed = ok.includes(a)
      if (a === 'anon') expect([path, a, r.status]).toEqual([path, a, 401])
      else if (allowed) expect([path, a, r.status]).toEqual([path, a, 200])
      else if (a === 'stranger') expect([path, a, r.status]).toEqual([path, a, 404]) // a stranger is told "no such member", not "forbidden"
      else expect([path, a, r.status]).toEqual([path, a, 403])
      // the overview lists all six pillars by design (a viewer without the sensitive scope sees them as `not_available`, checked below); everywhere else no sensitive content may appear
      if (!(['owner', 'S', 'LS'] as string[]).includes(a) || (a !== 'owner' && !sens && a !== 'LS')) expect([path, a, leaks(r.text, path.endsWith('/overview'))]).toEqual([path, a, false])
    }
    // the unfiltered list/goals/overview of an `L` viewer carry nothing that says sensitive data exists
    for (const p of [`${m}/entries`, `${m}/goals`, `${m}/overview`]) { const t = (await call(c.L, 'get', p)).text; expect(leaks(t, p.endsWith("/overview"))).toBe(false); expect(t).not.toContain(c.sEntry); expect(t).not.toContain(c.sGoalId) }
    expect((await call(c.L, 'get', `${m}/overview`)).body.pillars.find((p: { pillar: string }) => p.pillar === 'social')).toMatchObject({ status: 'not_available', daysWithData7d: null, lastRecordedAt: null })
  })

  it('member writes: only the owner writes — every other actor is refused whatever the scope', async () => {
    const m = `/members/${c.owner.userId}/lifestyle`
    const body = { pillar: 'activity', occurredAt: new Date(Date.now() - 30_000).toISOString(), steps: 1 }
    for (const a of ['stranger', 'related', 'L', 'S', 'LS', 'revoked'] as const) {
      expect([a, (await call(c[a], 'post', `${m}/entries`, body)).status]).toEqual([a, a === 'stranger' ? 404 : 403])
      expect([a, (await call(c[a], 'post', `${m}/goals`, { pillar: 'activity', measure: 'workouts', target: 1 })).status]).toEqual([a, a === 'stranger' ? 404 : 403])
    }
    expect((await call(null, 'post', `${m}/entries`, body)).status).toBe(401)
  })

  it('id routes: nobody but the owner can read or change them; a stranger gets the same answer for a real and a random id; nothing changes', async () => {
    const fake = randomUUID()
    const routes: ['get' | 'post' | 'patch' | 'delete', (id: string) => string, object | undefined][] = [
      ['patch', (id) => `/lifestyle/entries/${id}`, { note: 'x' }], ['delete', (id) => `/lifestyle/entries/${id}`, undefined],
      ['patch', (id) => `/lifestyle/goals/${id}`, { target: 1 }], ['patch', (id) => `/lifestyle/reminders/${id}`, { enabled: false }], ['delete', (id) => `/lifestyle/reminders/${id}`, undefined],
    ]
    const real = [c.entry, c.sEntry, c.goalId, c.sGoalId, c.reminderId]
    for (const a of ['stranger', 'related', 'L', 'S', 'LS', 'revoked'] as const) for (const [method, path, body] of routes) {
      const ids = path('x').includes('entries') ? [c.entry, c.sEntry] : path('x').includes('goals') ? [c.goalId, c.sGoalId] : [c.reminderId]
      for (const id of ids) {
        const r = await call(c[a], method, path(id), body); const f = await call(c[a], method, path(fake), body)
        // A STRANGER cannot tell a real id from a random one. A person who already has a relationship gets the documented 403 (BD-10: "ask for access") for a real id and 404 for an unknown one — a UUID-guess oracle only for someone related, recorded as an accepted limitation.
        if (a === 'stranger' || path(id).includes('/reminders/')) expect([a, method, path(id), r.status]).toEqual([a, method, path(id), f.status])
        else expect([a, method, path(id), r.status, f.status]).toEqual([a, method, path(id), 403, 404])
        expect(r.text.length).toBeLessThan(500) // a refusal never carries the resource
        expect([403, 404]).toContain(r.status) // reminders are owner-only routes: 404 for everyone else, so no oracle at all
      }
    }
    expect((await call(null, 'patch', `/lifestyle/entries/${c.entry}`, { steps: 1 })).status).toBe(401)
    // nothing was changed or deleted by any of those calls
    const still = (await api.get(c.owner, '/members/me/lifestyle/entries').expect(200)).body.items as { id: string; steps: number | null }[]
    expect(still.find((e) => e.id === c.entry)?.steps).toBe(4321); expect(still.some((e) => e.id === c.sEntry)).toBe(true)
    expect(((await api.get(c.owner, '/lifestyle/reminders').expect(200)).body.items as { id: string; enabled: boolean }[]).find((r) => r.id === c.reminderId)?.enabled).toBe(true)
    void real
  })

  it('reminders are private to their owner: no relative, whatever the scope, sees or lists them', async () => {
    for (const a of ['stranger', 'related', 'L', 'S', 'LS', 'revoked'] as const) {
      const r = await call(c[a], 'get', '/lifestyle/reminders'); expect(r.status).toBe(200); expect(r.body.items).toEqual([]) // their own list only
    }
    expect((await call(null, 'get', '/lifestyle/reminders')).status).toBe(401)
  })

  it('reports: a family report shows each actor only what they may read now; a snapshot and a link never outlive revoked access', async () => {
    const q = `sections=lifestyle,lifestyle_sensitive&memberIds=${c.owner.userId}`
    const view = async (a: 'L' | 'S' | 'LS' | 'revoked' | 'related') => (await call(c[a], 'get', `/reports/family?${q}`).expect(200)).body as { sections: { code: string }[]; excluded: { scope: string }[] }
    expect((await view('L')).sections.map((s) => s.code)).toEqual(['lifestyle']); expect((await view('S')).sections.map((s) => s.code)).toEqual(['lifestyle_sensitive'])
    expect((await view('LS')).sections.map((s) => s.code)).toEqual(['lifestyle', 'lifestyle_sensitive'])
    expect((await view('revoked')).sections).toEqual([]); expect((await view('related')).sections).toEqual([])
    expect((await call(c.L, 'get', `/reports/family?${q}`)).text).not.toMatch(/bi-mat-xa-hoi|tobacco|"social"|"substanceCount":77/)
    await call(c.stranger, 'get', `/reports/family?${q}`).expect(422)
    await call(null, 'get', `/reports/family?${q}`).expect(401)
  })
})

describe('Retry-After of the care daily caps is the real time until the next local midnight (Phase 35 review)', () => {
  pinDate('2026-12-08T16:30:00.000Z') // 23:30 in Ho Chi Minh
  it('23:30 ⇒ 1800 s; 23:59:30 ⇒ 30 s; the header and the problem body agree', async () => {
    const subject = await withConsent('Bố'); const viewer = await signUp('Con')
    await relate(viewer, subject); await consent(subject, 'lifestyle_family_checkin').expect(200); await share(subject, viewer, ['care_requests'])
    const nudge = () => api.keyed(viewer, `/members/${subject.userId}/nudges`, { kind: 'general' })
    for (let i = 0; i < 3; i++) await nudge().expect(202)
    const at2330 = await nudge(); expect(at2330.status).toBe(429)
    expect(at2330.headers['retry-after']).toBe('1800'); expect(at2330.body).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 1800 })
    jest.setSystemTime(new Date('2026-12-08T16:59:30.000Z'))
    const late = await nudge(); expect(late.status).toBe(429); expect(late.headers['retry-after']).toBe('30')
    jest.setSystemTime(new Date('2026-12-08T17:00:30.000Z')) // after local midnight the cap has reset
    await nudge().expect(202)
  })
})
