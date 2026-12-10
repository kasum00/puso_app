import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'
import { H, D, iso, pinDate } from './health-helpers'

/**
 * Phase 35: self-reported social connection, care tasks (a REQUEST from a relative, answered by the subject) and in-app nudges.
 * Read access never implies the right to ask: that needs the subject's explicit `care_requests` grant + `lifestyle_family_checkin` consent.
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

const SECRET = 'ghichu-xahoi-xyz'
const K1 = '11111111-1111-4111-8111-111111111111'
const log = (u: User, body: Record<string, unknown>, memberId = 'me', key: string = randomUUID()) => request(http()).post(`/api/v1/members/${memberId}/lifestyle/entries`).set(bearer(u.access)).set('Idempotency-Key', key).send(body)
const social = (over: Record<string, unknown> = {}) => ({ pillar: 'social', kind: 'social_contact', occurredAt: iso(H), socialType: 'call', socialWith: 'family', socialMinutes: 20, supportLevel: 4, ...over })
const count = async (sql: string, ...p: unknown[]) => Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(sql, ...p))[0]?.n)
const patchEntry = (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/lifestyle/entries/${id}`).set(bearer(u.access)).send(body)
const summary = async (u: User, days = 7, member = 'me') => (await api.get(u, `/members/${member}/lifestyle/summary?pillar=social&days=${days}`).expect(200)).body
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
const ask = (u: User, subject: User, kind = 'measure_bp', extra: Record<string, unknown> = {}, key: string = randomUUID()) => api.keyed(u, '/care-tasks', { memberId: subject.userId, kind, ...extra }, key)
const nudge = (u: User, subject: User, kind = 'general', key: string = randomUUID()) => api.keyed(u, `/members/${subject.userId}/nudges`, { kind }, key)
const inbox = async (u: User) => (await api.get(u, '/notifications').expect(200)).body.items as { id: string; type: string; title: string; body: string; memberId: string | null }[]

/** subject consented to family sharing + family check-in and granted `scopes`; `viewer` is a related relative. */
async function pair(scopes: string[] = ['care_requests'], opts: { checkin?: boolean } = {}) {
  const subject = await signUp('Bố'); const viewer = await signUp('Con'); const stranger = await signUp('Người lạ')
  await relate(viewer, subject)
  if (opts.checkin !== false) await consent(subject, 'lifestyle_family_checkin').expect(200)
  if (scopes.length) await share(subject, viewer, scopes)
  return { subject, viewer, stranger }
}

describe('social connection (self-report, sensitive)', () => {
  pinDate() // deterministic clock: this block counts entries per LOCAL day, so it must give the same result at any time of day (care-task blocks use DB-side timestamps and are left on real time)
  const withConsent = async () => { const u = await signUp('Người dùng'); await consent(u, 'lifestyle_self_report').expect(200); return u }

  it('needs lifestyle_self_report consent; stores what was typed as self_report; no measurement, no derived field', async () => {
    const u = await signUp()
    expect((await log(u, social()).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'lifestyle_self_report' })
    await consent(u, 'lifestyle_self_report').expect(200)
    const e = (await log(u, social({ note: SECRET })).expect(201)).body
    expect(e).toMatchObject({ pillar: 'social', kind: 'social_contact', source: 'self_report', socialType: 'call', socialWith: 'family', socialMinutes: 20, supportLevel: 4, stressLevel: null, substance: null })
    expect(json(e)).not.toMatch(/lonel|isolat|cô đơn|score|risk|diagnos/i)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
  })

  it('refuses invalid input and anything that would infer a relationship: contacts, messages, location, source, scores', async () => {
    const u = await withConsent()
    for (const b of [social({ socialType: 'whatsapp' }), social({ socialType: undefined }), social({ socialWith: 'boss' }), social({ socialMinutes: 0 }), social({ socialMinutes: 601 }), social({ supportLevel: 0 }), social({ supportLevel: 6 }),
      social({ occurredAt: new Date(Date.now() + 3 * H).toISOString() }), social({ occurredAt: iso(200 * D) }), social({ contacts: ['0901'] }), social({ messages: 12 }), social({ location: 'home' }), social({ source: 'device' }), social({ lonelinessScore: 3 }),
      { pillar: 'stress', kind: 'social_contact', occurredAt: iso(H), socialType: 'call' }, { pillar: 'social', kind: 'relaxation', occurredAt: iso(H), relaxationType: 'music' }]) expect((await log(u, b)).status).toBe(422)
    expect(await count('SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid', u.userId)).toBe(0)
    const ins = (pillar: string, kind: string) => migrator.$executeRawUnsafe(`INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, created_by) VALUES ($1::uuid, $2, $3, now()::date, now(), 'UTC', $1::uuid)`, u.userId, pillar, kind)
    await expect(ins('social', 'relaxation')).rejects.toThrow(); await expect(ins('stress', 'social_contact')).rejects.toThrow(); await expect(ins('social', 'social_contact')).resolves.toBeDefined()
  })

  it('summary: counts, sums and a plain average of what was logged; missing is never zero; no score; window and deletion respected', async () => {
    const u = await withConsent()
    expect((await summary(u))).toMatchObject({ status: 'no_data', social: null })
    await log(u, social({ socialMinutes: undefined, supportLevel: undefined, socialWith: undefined, socialType: 'message' })).expect(201)
    let s = await summary(u)
    expect(s.social).toMatchObject({ contacts: 1, daysWithContact: 1, byType: { message: 1 }, byWith: {}, minutesReported: 0, totalMinutes: null, support: { reports: 0, average: null } })
    const a = (await log(u, social({ occurredAt: iso(2 * H), socialMinutes: 30, supportLevel: 5 })).expect(201)).body
    await log(u, social({ occurredAt: iso(3 * H), socialType: 'visit', socialWith: 'friend', socialMinutes: 60, supportLevel: 2 })).expect(201)
    s = await summary(u)
    expect(s.social).toMatchObject({ contacts: 3, byType: { message: 1, call: 1, visit: 1 }, byWith: { family: 1, friend: 1 }, minutesReported: 2, totalMinutes: 90, support: { reports: 2, average: 3.5 } })
    expect(json(s)).not.toMatch(/score|lonel|isolat|trend|compare|baseline|normal/i)
    await log(u, social({ occurredAt: iso(40 * D) })).expect(201)
    expect((await summary(u, 7)).social.contacts).toBe(3); expect((await summary(u, 28)).social.contacts).toBe(3)
    await api.del(u, `/lifestyle/entries/${a.id}`).expect(204)
    expect((await summary(u)).social.contacts).toBe(2)
    const ov = (await api.get(u, '/members/me/lifestyle/overview').expect(200)).body.pillars.find((p: { pillar: string }) => p.pillar === 'social')
    expect(ov).toMatchObject({ status: 'available', daysWithData7d: 1, sources: ['self_report'] })
  })

  it('edit: fields change, null clears an optional one, the contact type cannot be emptied, other kinds\' fields are refused, time moves the local date', async () => {
    const u = await withConsent()
    const e = (await log(u, social({ note: SECRET })).expect(201)).body
    expect((await patchEntry(u, e.id, { supportLevel: 2, socialWith: 'friend', socialMinutes: 45 }).expect(200)).body).toMatchObject({ supportLevel: 2, socialWith: 'friend', socialMinutes: 45, socialType: 'call' })
    expect((await patchEntry(u, e.id, { supportLevel: null, socialMinutes: null, socialWith: null }).expect(200)).body).toMatchObject({ supportLevel: null, socialMinutes: null, socialWith: null, socialType: 'call' })
    expect((await patchEntry(u, e.id, { socialType: null })).status).toBe(422)
    for (const b of [{ stressLevel: 3 }, { substanceCount: 1 }, { supportLevel: 9 }, { socialType: 'fax' }]) expect((await patchEntry(u, e.id, b)).status).toBe(422)
    const moved = (await patchEntry(u, e.id, { occurredAt: iso(2 * D) }).expect(200)).body
    expect(moved.localDate).not.toBe(e.localDate)
  })

  it('sensitive isolation: `lifestyle` and `care_requests` never open it; `lifestyle_sensitive` does; the overview of a `lifestyle`-only viewer says nothing', async () => {
    const { subject, viewer } = await pair(['lifestyle', 'care_requests'])
    await consent(subject, 'lifestyle_self_report').expect(200)
    const e = (await log(subject, social({ note: SECRET })).expect(201)).body
    const get = (path: string) => api.get(viewer, `/members/${subject.userId}/lifestyle/${path}`)
    expect((await get('entries?pillar=social')).status).toBe(403); expect((await get('summary?pillar=social')).status).toBe(403)
    expect((await log(viewer, social(), subject.userId)).status).toBe(403)
    expect((await patchEntry(viewer, e.id, { note: 'x' })).status).toBe(403); expect((await api.del(viewer, `/lifestyle/entries/${e.id}`)).status).toBe(403)
    const list = (await get('entries').expect(200)).body.items; expect(list.some((i: { pillar: string }) => i.pillar === 'social')).toBe(false)
    expect((await get('overview').expect(200)).body.pillars.find((p: { pillar: string }) => p.pillar === 'social')).toEqual({ pillar: 'social', status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] })
    await share(subject, viewer, ['lifestyle_sensitive'])
    expect((await get('entries?pillar=social')).body.items).toHaveLength(1)
    expect((await get('summary?pillar=social')).status).toBe(200)
    expect((await log(viewer, social(), subject.userId)).status).toBe(403) // still only the subject writes
  })
})

describe('care tasks: authorization (a request is not a write, read access is not the right to ask)', () => {
  it('no read scope — not even all of them — lets a relative ask; a stranger gets 404; nothing is stored or notified', async () => {
    const { subject, viewer, stranger } = await pair(['summary', 'vitals', 'insights', 'alerts', 'meds', 'appointments', 'records', 'sos', 'device', 'contact', 'lifestyle', 'lifestyle_sensitive'])
    for (const r of [await ask(viewer, subject), await nudge(viewer, subject)]) expect(r.status).toBe(403)
    expect((await ask(viewer, subject)).body).toMatchObject({ code: 'PERMISSION_DENIED', scope: 'care_requests' })
    for (const r of [await ask(stranger, subject), await nudge(stranger, subject)]) expect(r.status).toBe(404)
    expect(await count('SELECT count(*) AS n FROM care_tasks WHERE subject_user_id = $1::uuid', subject.userId)).toBe(0); expect(await count('SELECT count(*) AS n FROM care_nudges WHERE recipient_user_id = $1::uuid', subject.userId)).toBe(0)
    expect(await inbox(subject)).toHaveLength(0)
  })

  it('the scope is in no preset and is granted explicitly, person by person; read_write still writes nothing of the subject\'s', async () => {
    const { subject, viewer } = await pair([])
    await consent(subject).expect(200)
    const full = await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(200)
    expect(full.body.scopes).not.toContain('care_requests')
    expect((await ask(viewer, subject)).status).toBe(403)
    await share(subject, viewer, ['care_requests'], { level: 'read_write' })
    expect((await ask(viewer, subject)).status).toBe(201)
    expect((await log(viewer, { pillar: 'nutrition', kind: 'meal', occurredAt: iso(H), mealType: 'lunch', foodGroups: ['fruit'] }, subject.userId)).status).toBe(403)
    expect((await api.get(viewer, `/members/${subject.userId}/lifestyle/entries?pillar=nutrition`)).status).toBe(403) // care_requests reads no data at all
  })

  it('without the subject\'s lifestyle_family_checkin consent the answer is the same 403 as without the grant', async () => {
    const { subject, viewer } = await pair(['care_requests'], { checkin: false })
    const a = await ask(viewer, subject); expect(a.status).toBe(403); expect(a.body).toMatchObject({ code: 'PERMISSION_DENIED', scope: 'care_requests' })
    expect((await nudge(viewer, subject)).status).toBe(403)
    await consent(subject, 'lifestyle_family_checkin').expect(200)
    expect((await ask(viewer, subject)).status).toBe(201)
  })

  it('validates input: self, unknown kind, free text, past/far due date, bad ids', async () => {
    const { subject, viewer } = await pair()
    expect((await ask(viewer, viewer)).status).toBe(422)
    for (const extra of [{ kind: 'x' }, { title: 'Nhắc bố uống thuốc' }, { dueAt: new Date(Date.now() - H).toISOString() }, { dueAt: new Date(Date.now() + 40 * 86_400_000).toISOString() }, { memberId: 'me' }, { memberId: 'nope' }]) expect((await ask(viewer, subject, 'measure_bp', extra)).status).toBe(422)
    expect((await nudge(viewer, subject, 'sms')).status).toBe(422)
    expect((await api.keyed(viewer, `/members/me/nudges`, { kind: 'general' })).status).toBe(422)
    expect((await ask(viewer, subject, 'check_in', { dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString() })).status).toBe(201)
    expect(await count('SELECT count(*) AS n FROM care_tasks WHERE subject_user_id = $1::uuid', subject.userId)).toBe(1)
  })
})

describe('care tasks: lifecycle, limits and idempotency', () => {
  it('request → subject answers with a fixed choice → requester is told; only the right party can act; nothing about health is recorded', async () => {
    const { subject, viewer, stranger } = await pair()
    const t = (await ask(viewer, subject, 'measure_bp').expect(201)).body
    expect(t).toMatchObject({ memberId: subject.userId, requesterId: viewer.userId, kind: 'measure_bp', status: 'open', respondedAt: null, dueAt: null, memberName: 'Bố', requesterName: 'Con' })
    expect((await api.get(subject, '/care-tasks').expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([t.id])
    expect((await api.get(viewer, '/care-tasks?role=sent').expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([t.id])
    expect((await api.get(viewer, '/care-tasks').expect(200)).body.items).toHaveLength(0) // `received` is about ME
    expect((await api.get(stranger, '/care-tasks?role=sent').expect(200)).body.items).toHaveLength(0)
    const patch = (u: User, body: Record<string, unknown> = { status: 'done' }) => request(http()).patch(`/api/v1/care-tasks/${t.id}`).set(bearer(u.access)).send(body)
    expect((await patch(viewer)).status).toBe(404); expect((await patch(stranger)).status).toBe(404) // the requester cannot answer for the subject
    for (const b of [{ status: 'open' }, { status: 'cancelled' }, { done: true }, {}, { status: 'done', note: 'ok' }]) expect((await patch(subject, b)).status).toBe(422)
    const done = (await patch(subject).expect(200)).body
    expect(done).toMatchObject({ id: t.id, status: 'done' }); expect(typeof done.respondedAt).toBe('string')
    expect((await patch(subject)).status).toBe(409)
    expect(await count('SELECT count(*) AS n FROM dose_events WHERE subject_user_id = $1::uuid', subject.userId)).toBe(0)
    expect(await count('SELECT count(*) AS n FROM health_measurements WHERE subject_user_id = $1::uuid', subject.userId)).toBe(0)
    const told = (await inbox(viewer)).filter((n) => n.type === 'care.task_answered')
    expect(told).toHaveLength(1); expect(told[0]?.memberId).toBe(subject.userId)
    expect(json(told)).not.toMatch(/mmHg|\d+\/\d+/)
    expect((await api.get(subject, '/care-tasks?status=open').expect(200)).body.items).toHaveLength(0)
  })

  it('the requester withdraws an open request (DELETE ⇒ cancelled, row kept); the subject cannot use DELETE; a withdrawn request cannot be answered', async () => {
    const { subject, viewer } = await pair()
    const t = (await ask(viewer, subject, 'take_meds').expect(201)).body
    expect((await api.del(subject, `/care-tasks/${t.id}`)).status).toBe(404)
    await api.del(viewer, `/care-tasks/${t.id}`).expect(204)
    expect((await api.del(viewer, `/care-tasks/${t.id}`)).status).toBe(409)
    expect((await request(http()).patch(`/api/v1/care-tasks/${t.id}`).set(bearer(subject.access)).send({ status: 'done' })).status).toBe(409)
    expect((await api.get(viewer, '/care-tasks?role=sent').expect(200)).body.items[0]).toMatchObject({ id: t.id, status: 'cancelled' })
    expect(await count(`SELECT count(*) AS n FROM care_tasks WHERE id = $1::uuid AND status = 'cancelled' AND responded_at IS NOT NULL`, t.id)).toBe(1)
    expect((await ask(viewer, subject, 'take_meds')).status).toBe(201) // a new one is allowed once the old one is closed
  })

  it('duplicates, the daily cap and idempotency: one open request per kind, 10 per pair per day, the same key never delivers twice', async () => {
    const { subject, viewer } = await pair()
    const first = await ask(viewer, subject, 'call_back', {}, K1).expect(201)
    expect((await ask(viewer, subject, 'call_back')).status).toBe(409)
    const replay = await ask(viewer, subject, 'call_back', {}, K1); expect(replay.status).toBe(201); expect(replay.body.id).toBe(first.body.id)
    expect((await ask(viewer, subject, 'check_in', {}, K1)).status).toBe(422) // same key, different body
    expect(await count('SELECT count(*) AS n FROM care_tasks WHERE subject_user_id = $1::uuid', subject.userId)).toBe(1)
    expect((await inbox(subject)).filter((n) => n.type === 'care.task_requested')).toHaveLength(1)
    for (let i = 0; i < 9; i++) { const t = await ask(viewer, subject, 'measure_glucose').expect(201); await api.del(viewer, `/care-tasks/${t.body.id}`).expect(204) }
    const over = await ask(viewer, subject, 'measure_glucose'); expect(over.status).toBe(429); expect(over.body).toMatchObject({ code: 'RATE_LIMITED' })
    expect(await count('SELECT count(*) AS n FROM care_tasks WHERE subject_user_id = $1::uuid', subject.userId)).toBe(10)
    const other = await signUp('Anh'); await relate(other, subject); await share(subject, other, ['care_requests'])
    expect((await ask(other, subject, 'measure_glucose')).status).toBe(201) // the cap is per pair
  })

  it('revocation is immediate: grant revoked, consent withdrawn or family sharing withdrawn hide the request from both sides and block new ones; re-granting brings it back', async () => {
    const { subject, viewer } = await pair()
    const t = (await ask(viewer, subject, 'measure_bp').expect(201)).body
    expect((await inbox(subject)).some((n) => n.type === 'care.task_requested')).toBe(true)
    const answer = () => request(http()).patch(`/api/v1/care-tasks/${t.id}`).set(bearer(subject.access)).send({ status: 'done' })
    const visible = async () => [(await api.get(subject, '/care-tasks').expect(200)).body.items.length, (await api.get(viewer, '/care-tasks?role=sent').expect(200)).body.items.length, (await inbox(subject)).filter((n) => n.type === 'care.task_requested').length]
    expect(await visible()).toEqual([1, 1, 1])
    await consent(subject, 'lifestyle_family_checkin', false).expect(200)
    expect(await visible()).toEqual([0, 0, 0]); expect((await answer()).status).toBe(404); expect((await ask(viewer, subject, 'check_in')).status).toBe(403); expect((await nudge(viewer, subject)).status).toBe(403)
    await consent(subject, 'lifestyle_family_checkin').expect(200)
    expect(await visible()).toEqual([1, 1, 1])
    await api.del(subject, `/me/grants/${(await api.get(subject, '/me/grants').expect(200)).body.items[0].id}`).expect(204)
    expect(await visible()).toEqual([0, 0, 0]); expect((await answer()).status).toBe(404); expect((await ask(viewer, subject, 'check_in')).status).toBe(403)
    await share(subject, viewer, ['care_requests'])
    expect(await visible()).toEqual([1, 1, 1])
    await consent(subject, 'family_sharing', false).expect(200) // revokes every grant
    expect(await visible()).toEqual([0, 0, 0]); expect((await nudge(viewer, subject)).status).toBe(403)
  })
})

describe('nudges: in-app only, limited, never a disclosure', () => {
  it('202 with {id, sentAt}; 3 per day per sender→recipient pair (429 after); the reverse pair and other pairs have their own counters', async () => {
    const { subject, viewer } = await pair()
    for (let i = 0; i < 3; i++) { const r = await nudge(viewer, subject, 'measure_bp').expect(202); expect(Object.keys(r.body).sort()).toEqual(['id', 'sentAt']) }
    const over = await nudge(viewer, subject); expect(over.status).toBe(429); expect(over.body).toMatchObject({ code: 'RATE_LIMITED' })
    expect(await count('SELECT count(*) AS n FROM care_nudges WHERE recipient_user_id = $1::uuid', subject.userId)).toBe(3); expect((await inbox(subject)).filter((n) => n.type === 'care.nudge')).toHaveLength(3)
    await relate(subject, viewer); await share(viewer, subject, ['care_requests']); await consent(viewer, 'lifestyle_family_checkin').expect(200)
    expect((await nudge(subject, viewer)).status).toBe(202) // reverse direction: own counter (needs the OTHER side's grant and consent)
    const other = await signUp('Anh'); await relate(other, subject); await share(subject, other, ['care_requests'])
    expect((await nudge(other, subject)).status).toBe(202)
  })

  it('the same Idempotency-Key never delivers twice; a muted inbox gets the same 202 (the sender cannot tell) and no notification', async () => {
    const { subject, viewer } = await pair()
    const a = await nudge(viewer, subject, 'take_meds', K1).expect(202); const b = await nudge(viewer, subject, 'take_meds', K1).expect(202)
    expect(b.body.id).toBe(a.body.id); expect(await count('SELECT count(*) AS n FROM care_nudges WHERE recipient_user_id = $1::uuid', subject.userId)).toBe(1); expect(await inbox(subject)).toHaveLength(1)
    await api.put(subject, '/me/notification-preferences', { quietHours: null, channels: { inApp: false, push: false, sms: false } }).expect(200)
    const m = await nudge(viewer, subject, 'check_in').expect(202); expect(Object.keys(m.body).sort()).toEqual(['id', 'sentAt'])
    await api.put(subject, '/me/notification-preferences', { quietHours: null, channels: { inApp: true, push: false, sms: false } }).expect(200)
    expect((await inbox(subject)).filter((n) => n.type === 'care.nudge')).toHaveLength(1)
  })

  it('claims no delivery it did not make: only an in_app delivery row exists, even if push/sms are enabled (no provider ⇒ not_supported, never "sent")', async () => {
    const { subject, viewer } = await pair()
    await api.put(subject, '/me/notification-preferences', { quietHours: null, channels: { inApp: true, push: true, sms: true } }).expect(200)
    await nudge(viewer, subject).expect(202)
    const rows = await migrator.$queryRawUnsafe<{ channel: string; status: string }[]>(`SELECT d.channel, d.status FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.recipient_user_id = $1::uuid AND n.template_code = 'care.nudge' ORDER BY d.channel`, subject.userId)
    expect(rows.find((r) => r.channel === 'in_app')?.status).toBe('sent')
    for (const r of rows.filter((x) => x.channel !== 'in_app')) expect(r.status).not.toBe('sent')
  })
})

describe('notification and audit isolation', () => {
  it('requests are visible only to their recipient; text and params hold codes and ids only — no value, note or sensitive lifestyle content — and audit rows carry only the kind', async () => {
    const { subject, viewer, stranger } = await pair(['care_requests', 'lifestyle_sensitive'])
    await consent(subject, 'lifestyle_self_report').expect(200)
    await log(subject, social({ note: SECRET })).expect(201)
    await ask(viewer, subject, 'measure_bp').expect(201); await nudge(viewer, subject, 'take_meds').expect(202)
    const mine = await inbox(subject)
    expect(mine.map((n) => n.type).sort()).toEqual(['care.nudge', 'care.task_requested'])
    expect(mine.every((n) => n.memberId === viewer.userId)).toBe(true)
    for (const n of mine) { expect(n.title).toContain('Con'); expect(n.body).toMatch(/lời nhắn trong ứng dụng/) }
    expect(await inbox(viewer)).toHaveLength(0); expect(await inbox(stranger)).toHaveLength(0)
    const params = await migrator.$queryRawUnsafe<{ params: unknown; link_path: string }[]>('SELECT params, link_path FROM notifications WHERE recipient_user_id = $1::uuid', subject.userId)
    for (const p of params) { expect(Object.keys(p.params as object)).toEqual(['kind']); expect(p.link_path).toBe('/family/tasks') }
    const audit = await migrator.$queryRawUnsafe<{ action: string; details: unknown }[]>(`SELECT action, details FROM audit_logs WHERE action LIKE 'care.%' AND subject_user_id = $1::uuid`, subject.userId)
    expect(audit.map((a) => a.action).sort()).toEqual(['care.nudge.sent', 'care.task.created'])
    for (const a of audit) expect(Object.keys(a.details as object)).toEqual(['kind'])
    expect(json([mine, params, audit, (await api.get(viewer, '/care-tasks?role=sent').expect(200)).body, (await api.get(subject, '/care-tasks').expect(200)).body])).not.toContain(SECRET)
    expect((await api.get(viewer, `/members/${subject.userId}/lifestyle/entries?pillar=social`).expect(200)).body.items).toHaveLength(1) // only because lifestyle_sensitive was granted
  })

  it('answering tells the requester only the fixed status, and only while they may still ask; a stranger cannot read or answer anything', async () => {
    const { subject, viewer, stranger } = await pair()
    const t = (await ask(viewer, subject, 'check_in').expect(201)).body
    await request(http()).patch(`/api/v1/care-tasks/${t.id}`).set(bearer(subject.access)).send({ status: 'declined' }).expect(200)
    const told = (await inbox(viewer)).filter((n) => n.type === 'care.task_answered'); expect(told).toHaveLength(1)
    expect(told[0]?.body).toMatch(/từ chối/)
    await consent(subject, 'lifestyle_family_checkin', false).expect(200)
    expect((await inbox(viewer)).filter((n) => n.type === 'care.task_answered')).toHaveLength(1) // scope still held: grant is what shows it to the requester
    await api.del(subject, `/me/grants/${(await api.get(subject, '/me/grants').expect(200)).body.items[0].id}`).expect(204)
    expect((await inbox(viewer)).filter((n) => n.type === 'care.task_answered')).toHaveLength(0)
    for (const r of [await api.get(stranger, '/care-tasks'), await api.get(stranger, '/care-tasks?role=sent')]) expect(r.body.items).toHaveLength(0)
    expect((await request(http()).patch(`/api/v1/care-tasks/${t.id}`).set(bearer(stranger.access)).send({ status: 'done' })).status).toBe(404)
    expect((await api.del(stranger, `/care-tasks/${t.id}`)).status).toBe(404)
  })
})
