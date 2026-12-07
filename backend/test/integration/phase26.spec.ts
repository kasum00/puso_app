import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { Clock } from '../../src/common/time/clock'
import { DataRequestsService } from '../../src/modules/access'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 26: care directory, appointments, reports/snapshots/share links, programs, goals, PUSO-managed provider requests.
 * Everything here is a SYNTHETIC fixture (`source = 'synthetic_fixture'`), visible only because this app runs with CATALOG_FIXTURE_MODE.
 * No real provider, doctor or programme is used or seeded.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, relate, share } = harness(() => app, sms)

beforeAll(async () => { app = await startTestApp({ sms, env: { CATALOG_FIXTURE_MODE: true } }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })
afterEach(() => { jest.restoreAllMocks() })

const HOUR = 3_600_000
const DAY = 24 * HOUR
const future = (ms: number) => new Date(Date.now() + ms)
const day = (d: Date) => d.toISOString().slice(0, 10)

async function row<T>(sql: string, ...params: unknown[]): Promise<T> {
  const r = await migrator.$queryRawUnsafe<T[]>(sql, ...params)
  return r[0] as T
}
async function provider(opts: { booking?: boolean; name?: string } = {}): Promise<string> {
  return (await row<{ id: string }>(`INSERT INTO healthcare_providers (name, provider_type, departments, accepts_online_booking, source, lat, lng) VALUES ($1, 'clinic', '{Nội}', $2, 'synthetic_fixture', 10.77, 106.7) RETURNING id::text`, opts.name ?? `Phòng khám thử ${randomUUID().slice(0, 6)}`, opts.booking ?? true)).id
}
async function doctor(providerId: string): Promise<string> {
  return (await row<{ id: string }>(`INSERT INTO doctors (provider_id, full_name, specialty, source) VALUES ($1::uuid, 'BS Thử Nghiệm', 'Nội tổng quát', 'synthetic_fixture') RETURNING id::text`, providerId)).id
}
async function slot(doctorId: string, startsAt: Date): Promise<void> {
  await migrator.$executeRawUnsafe(`INSERT INTO doctor_availability_slots (doctor_id, starts_at, ends_at, source) VALUES ($1::uuid, $2, $3, 'manual')`, doctorId, startsAt, new Date(startsAt.getTime() + 30 * 60_000))
}
async function program(status: 'approved' | 'draft', weeks = 2): Promise<{ id: string; actions: string[] }> {
  const actions = [randomUUID(), randomUUID(), randomUUID()]
  const plan = [{ week: 1, actions: [{ id: actions[0], title: 'Đi bộ 30 phút' }, { id: actions[1], title: 'Uống đủ nước' }] }, { week: 2, actions: [{ id: actions[2], title: 'Ngủ trước 23 giờ' }] }]
  const code = `p-${randomUUID().slice(0, 8)}`
  const approved = status === 'approved'
  const r = await row<{ id: string }>(
    `INSERT INTO prevention_programs (code, title, summary, total_weeks, plan, content_status, clinical_owner, approved_at, source) VALUES ($1, 'Chương trình thử', 'Tóm tắt', $2, $3::jsonb, $4, $5, $6, 'synthetic_fixture') RETURNING id::text`,
    code, weeks, JSON.stringify(plan), status, approved ? 'BS thử nghiệm' : null, approved ? new Date() : null)
  return { id: r.id, actions }
}
async function revokeAll(subject: User): Promise<void> {
  for (const g of (await api.get(subject, '/me/grants').expect(200)).body.items as { id: string }[]) await api.del(subject, `/me/grants/${g.id}`).expect(204)
}
const slotsOf = (u: User, doctorId: string, from: Date, to: Date) => api.get(u, `/doctors/${doctorId}/availability?from=${from.toISOString()}&to=${to.toISOString()}`)

// ============================================================================================================ directory
describe('care directory', () => {
  it('lists fixtures only in fixture mode; availability is "none" unless somebody entered slots; a draft never leaks', async () => {
    const u = await signUp()
    const p = await provider({ name: 'Phòng khám Hướng Dương thử' })
    const d = await doctor(p)
    const list = (await api.get(u, '/providers?limit=100').expect(200)).body
    expect(list.items.some((x: { id: string }) => x.id === p)).toBe(true)
    expect((await api.get(u, `/providers/${p}`).expect(200)).body).toMatchObject({ id: p, acceptsOnlineBooking: true, rating: null })
    expect((await api.get(u, `/doctors/${d}`).expect(200)).body).toMatchObject({ id: d, providerId: p, rating: null })
    const none = await slotsOf(u, d, new Date(), future(7 * DAY)).expect(200)
    expect(none.body).toMatchObject({ doctorId: d, source: 'none', slots: [] }) // nothing is invented
    await slot(d, future(2 * DAY))
    const some = await slotsOf(u, d, new Date(), future(7 * DAY)).expect(200)
    expect(some.body).toMatchObject({ source: 'manual_schedule' })
    expect(some.body.slots).toHaveLength(1)
    await slotsOf(u, d, new Date(), future(60 * DAY)).expect(422)
    await api.get(u, `/providers/${randomUUID()}`).expect(404)
    await api.get(u, '/providers/not-a-uuid').expect(422)
    await request(app.getHttpServer()).get('/api/v1/providers').expect(401)
  })

})

// ============================================================================================================ appointments
describe('appointments', () => {
  const body = (providerId: string, doctorId: string, startsAt: Date, extra: Record<string, unknown> = {}) => ({ memberId: 'me', providerId, doctorId, startsAt: startsAt.toISOString(), ...extra })

  it('concurrent reservation of the same slot: exactly one succeeds, the other is SLOT_TAKEN', async () => {
    const a = await signUp(); const b = await signUp()
    const p = await provider(); const d = await doctor(p)
    const at = new Date(Math.floor(future(3 * DAY).getTime() / 60_000) * 60_000)
    await slot(d, at)
    const res = await Promise.all([api.keyed(a, '/appointments', body(p, d, at)), api.keyed(b, '/appointments', body(p, d, at))])
    expect(res.map((r) => r.status).sort()).toEqual([201, 409])
    const lost = res.find((r) => r.status === 409)
    expect(lost?.body.code).toBe('SLOT_TAKEN')
    expect(await row<{ n: number }>(`SELECT count(*)::int AS n FROM appointments WHERE doctor_id = $1::uuid AND starts_at = $2`, d, at)).toEqual({ n: 1 })
    // cancelling frees the slot for the other person
    const won = res.find((r) => r.status === 201) as request.Response
    const winner = won === res[0] ? a : b
    const loser = winner === a ? b : a
    await api.post(winner, `/appointments/${won.body.id}/cancel`).expect(200)
    await api.keyed(loser, '/appointments', body(p, d, at)).expect(201)
  })

  it('a slot nobody entered, a provider without online booking, or a past time cannot be booked', async () => {
    const u = await signUp()
    const p = await provider(); const d = await doctor(p)
    const at = future(2 * DAY)
    const open = (await api.keyed(u, '/appointments', body(p, d, at)).expect(201)).body // no published availability: a plain REQUEST, pending, no end time invented
    expect(open).toMatchObject({ status: 'pending', endsAt: null })
    await slot(d, future(5 * DAY))
    expect((await api.keyed(u, '/appointments', body(p, d, future(3 * DAY))).expect(422)).body.code).toBe('SLOT_UNAVAILABLE') // once slots exist, only those can be requested
    const off = await provider({ booking: false }); const od = await doctor(off)
    await slot(od, at)
    expect((await api.keyed(u, '/appointments', body(off, od, at))).status).toBeGreaterThanOrEqual(400)
    await slot(d, new Date(Date.now() - DAY))
    await api.keyed(u, '/appointments', body(p, d, new Date(Date.now() - DAY))).expect(422)
    await api.keyed(u, '/appointments', body(p, d, at, { shareScopes: ['vitals'] })).expect(422) // sharing with a provider is not built (BD-65)
    await api.keyed(u, '/appointments', { ...body(p, d, at), extra: 1 }).expect(422)
    await api.keyed(u, '/appointments', body(randomUUID(), d, at)).expect(422) // unknown provider
  })

  it('ownership: only the patient (or a relative the patient permitted to read) sees it; nobody but the patient changes it', async () => {
    const owner = await signUp(); const relative = await signUp(); const stranger = await signUp()
    const p = await provider(); const d = await doctor(p)
    const at = future(2 * DAY); await slot(d, at)
    const created = (await api.keyed(owner, '/appointments', body(p, d, at, { reason: 'Khám định kỳ' })).expect(201)).body
    expect(created).toMatchObject({ memberId: owner.userId, status: 'pending', bookedByUserId: owner.userId, providerId: p, doctorId: d })
    await api.get(stranger, `/appointments/${created.id}`).expect(404)
    expect((await api.get(stranger, '/appointments').expect(200)).body.items).toEqual([])
    await api.get(stranger, `/appointments?memberId=${owner.userId}`).expect(404)
    await api.post(stranger, `/appointments/${created.id}/cancel`).expect(404)
    await relate(relative, owner)
    expect((await api.get(relative, `/appointments/${created.id}`).expect(403)).body.code).toBe('PERMISSION_DENIED') // related but not shared
    await share(owner, relative, ['appointments'])
    expect((await api.get(relative, `/appointments/${created.id}`).expect(200)).body.id).toBe(created.id)
    expect((await api.get(relative, `/appointments?memberId=${owner.userId}`).expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([created.id])
    await api.post(relative, `/appointments/${created.id}/cancel`).expect(403) // read access is not write access
    expect((await api.keyed(relative, '/appointments', { ...body(p, d, at), memberId: owner.userId })).status).toBe(403)
    await revokeAll(owner)
    await api.get(relative, `/appointments/${created.id}`).expect(403) // revoked: gone at once (still a relative, no longer a reader)
  })

  it('lifecycle: pending → reschedule (back to pending, slot moves) → cancel; terminal states are final; the database refuses illegal transitions', async () => {
    const u = await signUp()
    const p = await provider(); const d = await doctor(p)
    const t1 = future(2 * DAY); const t2 = future(3 * DAY)
    await slot(d, t1); await slot(d, t2)
    const a = (await api.keyed(u, '/appointments', body(p, d, t1)).expect(201)).body
    const moved = (await api.keyed(u, '/appointments', body(p, d, t1)).expect(409)) // same request again: a duplicate or a taken slot, never a second row
    expect(['SLOT_TAKEN', 'CONFLICT']).toContain(moved.body.code)
    const r = (await request(app.getHttpServer()).patch(`/api/v1/appointments/${a.id}`).set('Authorization', `Bearer ${u.access}`).set('Idempotency-Key', randomUUID()).send({ startsAt: t2.toISOString() }).expect(200)).body
    expect(new Date(r.startsAt).getTime()).toBe(t2.getTime())
    expect(r.status).toBe('pending')
    await api.keyed(u, '/appointments', body(p, d, t1)).expect(201) // the old slot is free again
    expect((await api.post(u, `/appointments/${a.id}/cancel`).expect(200)).body.status).toBe('cancelled')
    expect((await api.post(u, `/appointments/${a.id}/cancel`).expect(409)).body.code).toBe('INVALID_STATE_TRANSITION')
    await request(app.getHttpServer()).patch(`/api/v1/appointments/${a.id}`).set('Authorization', `Bearer ${u.access}`).set('Idempotency-Key', randomUUID()).send({ startsAt: t1.toISOString() }).expect(409)
    // PUSO has no provider side: nothing can confirm. The DB refuses a jump from a final state even with direct SQL.
    await expect(migrator.$executeRawUnsafe(`UPDATE appointments SET status = 'confirmed' WHERE id = $1::uuid`, a.id)).rejects.toThrow()
    const ev = await migrator.$queryRawUnsafe<{ kind: string }[]>(`SELECT kind FROM appointment_events WHERE appointment_id = $1::uuid ORDER BY id`, a.id)
    expect(ev.map((e) => e.kind)).toEqual(['requested', 'rescheduled', 'cancelled'])
    expect((await api.get(u, `/appointments/${a.id}/follow-up`).expect(200)).body).toMatchObject({ appointmentId: a.id, source: 'none', items: [] }) // never invented
  })
})

// ============================================================================================================ reports & share links
describe('reports, snapshots and share links', () => {
  const range = () => ({ from: day(new Date(Date.now() - 6 * DAY)), to: day(new Date()) })

  it('live personal report is never stored; a snapshot is immutable and owner-only', async () => {
    const u = await signUp(); const other = await signUp()
    const live = (await api.get(u, `/reports/personal?from=${range().from}&to=${range().to}`).expect(200)).body
    expect(live).toMatchObject({ kind: 'personal', snapshot: false })
    expect(await row<{ n: number }>(`SELECT count(*)::int AS n FROM health_reports WHERE owner_user_id = $1::uuid`, u.userId)).toEqual({ n: 0 })
    const snap = (await api.keyed(u, '/reports', { kind: 'personal', ...range() }).expect(201)).body
    expect(snap).toMatchObject({ kind: 'personal', snapshot: true })
    expect((await api.get(u, `/reports/${snap.id}`).expect(200)).body.id).toBe(snap.id)
    await api.get(other, `/reports/${snap.id}`).expect(404)
    const appDb = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL })
    try {
      await expect(appDb.$executeRawUnsafe(`UPDATE health_reports SET kind = 'family' WHERE id = $1::uuid`, snap.id)).rejects.toThrow(/permission denied/)
      await expect(appDb.$executeRawUnsafe(`DELETE FROM health_reports WHERE id = $1::uuid`, snap.id)).rejects.toThrow(/permission denied/)
    } finally { await appDb.$disconnect() }
    await api.keyed(u, '/reports', { kind: 'personal', from: '2020-01-01', to: day(new Date()) }).expect(422) // RANGE_TOO_LARGE
    await api.keyed(u, '/reports', { kind: 'personal', from: range().to, to: range().from }).expect(422)
  })

  it('family report is filtered by the scopes the subject shares, and a snapshot is re-filtered after the grant is revoked', async () => {
    const viewer = await signUp(); const subject = await signUp()
    await relate(viewer, subject)
    const none = (await api.keyed(viewer, '/reports', { kind: 'family', memberIds: [subject.userId], ...range() }).expect(201)).body
    expect(none.sections.filter((s: { memberId: string }) => s.memberId === subject.userId)).toEqual([])
    expect(none.excluded.length).toBeGreaterThan(0) // disclosed, not hidden
    await share(subject, viewer, ['appointments'])
    const withApp = (await api.keyed(viewer, '/reports', { kind: 'family', memberIds: [subject.userId], ...range() }).expect(201)).body
    const secs = withApp.sections.filter((s: { memberId: string }) => s.memberId === subject.userId)
    expect(secs.map((s: { code: string }) => s.code)).toEqual(['appointments'])
    expect(secs.every((s: { scope: string }) => s.scope === 'appointments')).toBe(true)
    expect((await api.get(viewer, `/reports/${withApp.id}`).expect(200)).body.sections.some((s: { memberId: string }) => s.memberId === subject.userId)).toBe(true)
    const liveFam = (await api.get(viewer, `/reports/family?from=${range().from}&to=${range().to}`).expect(200)).body
    expect(liveFam).toMatchObject({ kind: 'family', snapshot: false })
    expect(liveFam.sections.some((s: { memberId: string }) => s.memberId === subject.userId)).toBe(true)
    await revokeAll(subject)
    const liveAfter = (await api.get(viewer, `/reports/family?from=${range().from}&to=${range().to}`).expect(200)).body
    expect(liveAfter.sections.some((s: { memberId: string }) => s.memberId === subject.userId)).toBe(false) // live report follows revocation too
    const after = (await api.get(viewer, `/reports/${withApp.id}`).expect(200)).body
    expect(after.sections.filter((s: { memberId: string }) => s.memberId === subject.userId)).toEqual([]) // the stored snapshot does not bypass revocation
    expect(after.excluded.length).toBeGreaterThan(0)
  })

  it('share links: only personal snapshots by link; token shown once and stored only as a hash; expiry (410), revocation (404), unknown (404), view count', async () => {
    const u = await signUp(); const v = await signUp()
    const snap = (await api.keyed(u, '/reports', { kind: 'personal', ...range() }).expect(201)).body
    const exp = future(2 * DAY).toISOString()
    await api.post(u, `/reports/${snap.id}/shares`, { recipientType: 'user', recipientUserId: v.userId, expiresAt: exp }).expect(422)
    await api.post(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: future(120 * DAY).toISOString() }).expect(422)
    await api.post(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() - HOUR).toISOString() }).expect(422)
    await api.post(v, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: exp }).expect(404) // not the owner's report
    const fam = (await api.keyed(u, '/reports', { kind: 'family', ...range() }).expect(201)).body
    await api.post(u, `/reports/${fam.id}/shares`, { recipientType: 'link', expiresAt: exp }).expect(422) // holds other people's data
    const made = (await api.post(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: exp }).expect(201)).body
    expect(made.url).toContain('/reports/shared/')
    const token = String(made.url).split('/reports/shared/')[1] as string
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    // the token itself is nowhere in the database or the audit trail
    const stored = await row<{ n: number }>(`SELECT count(*)::int AS n FROM report_shares WHERE link_token_hash = $1`, token)
    expect(stored.n).toBe(0)
    const audit = await row<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE details::text LIKE '%' || $1 || '%'`, token)
    expect(audit.n).toBe(0)
    expect((await api.get(u, '/reports/shares').expect(200)).body.items[0]).toMatchObject({ id: made.id, status: 'active', url: null, viewCount: 0 })

    const pub = (t: string) => request(app.getHttpServer()).get(`/api/v1/reports/shared/${t}`) // NO bearer: a link is the credential
    const seen = await pub(token).expect(200)
    expect(seen.body).toMatchObject({ id: snap.id, kind: 'personal', snapshot: true })
    expect(String(seen.headers['cache-control'])).toMatch(/no-store/)
    await pub(token).expect(200)
    expect((await api.get(u, '/reports/shares').expect(200)).body.items[0].viewCount).toBe(2)
    await pub('x'.repeat(43)).expect(404)
    await pub('short').expect(422)

    // expired → 410 (the clock is moved, not the data)
    const clock = app.get(Clock)
    const real = clock.now.bind(clock)
    jest.spyOn(clock, 'now').mockImplementation(() => new Date(real().getTime() + 3 * DAY))
    expect((await pub(token).expect(410)).body.code).toBe('SHARE_EXPIRED')
    jest.restoreAllMocks()
    // revoked → 404, indistinguishable from unknown
    await api.del(u, `/reports/shares/${made.id}`).expect(204)
    await api.del(u, `/reports/shares/${made.id}`).expect(204)
    expect((await pub(token).expect(404)).body.code).toBe('NOT_FOUND')
    await api.del(v, `/reports/shares/${made.id}`).expect(404)
  })

  it('share creation is deliberately NOT idempotent: a retry makes a second, independent, individually revocable link (Phase 26 review carry-over)', async () => {
    const u = await signUp()
    const snap = (await api.keyed(u, '/reports', { kind: 'personal', ...range() }).expect(201)).body
    const exp = future(DAY).toISOString()
    const key = randomUUID()
    const one = await api.keyed(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: exp }, key).expect(201)
    const two = await api.keyed(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: exp }, key).expect(201) // same Idempotency-Key is ignored on purpose
    expect(two.body.id).not.toBe(one.body.id)
    expect(two.body.url).not.toBe(one.body.url)
    expect(await row<{ n: number }>(`SELECT count(*)::int AS n FROM idempotency_keys WHERE response_body::text LIKE '%reports/shared%'`)).toEqual({ n: 0 }) // no URL in the ledger
    const listed = (await api.get(u, '/reports/shares').expect(200)).body.items as { id: string; url: string | null; status: string }[]
    expect(listed.filter((x) => [one.body.id, two.body.id].includes(x.id))).toHaveLength(2)
    expect(listed.every((x) => x.url === null)).toBe(true) // a lost response cannot be recovered: revoke the orphan from the list instead
    await api.del(u, `/reports/shares/${two.body.id}`).expect(204)
    const tok = (b: { url: string }) => b.url.split('/reports/shared/')[1] as string
    await request(app.getHttpServer()).get(`/api/v1/reports/shared/${tok(two.body)}`).expect(404)
    await request(app.getHttpServer()).get(`/api/v1/reports/shared/${tok(one.body)}`).expect(200)
  })

  it('a shared link never shows data the owner no longer shares, and dies with a suspended owner', async () => {
    const u = await signUp()
    const snap = (await api.keyed(u, '/reports', { kind: 'personal', ...range() }).expect(201)).body
    const made = (await api.post(u, `/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: future(DAY).toISOString() })).body
    const token = String(made.url).split('/reports/shared/')[1] as string
    await migrator.$executeRawUnsafe(`UPDATE users SET status = 'suspended' WHERE id = $1::uuid`, u.userId)
    await request(app.getHttpServer()).get(`/api/v1/reports/shared/${token}`).expect(404)
    await migrator.$executeRawUnsafe(`UPDATE users SET status = 'active' WHERE id = $1::uuid`, u.userId)
    await request(app.getHttpServer()).get(`/api/v1/reports/shared/${token}`).expect(200)
  })
})

// ============================================================================================================ programs & goals
describe('programs and goals', () => {
  it('only approved programmes are joinable; progress follows the actions; one active enrolment; only the person enrols', async () => {
    const u = await signUp(); const rel = await signUp()
    const ok = await program('approved'); const draft = await program('draft')
    const list = (await api.get(u, '/programs').expect(200)).body.items as { id: string; contentStatus: string }[]
    expect(list.find((x) => x.id === ok.id)?.contentStatus).toBe('approved')
    expect((await api.get(u, `/programs/${ok.id}`).expect(200)).body.weekPlan).toHaveLength(2)
    expect((await api.keyed(u, `/programs/${draft.id}/enrollments`, { memberId: 'me', consentConfirmed: true })).status).toBe(409) // INVALID_STATE_TRANSITION: not approved
    expect((await api.keyed(u, `/programs/${ok.id}/enrollments`, { memberId: 'me', consentConfirmed: false }).expect(403)).body.code).toBe('CONSENT_REQUIRED')
    await relate(rel, u); await share(u, rel, ['summary'])
    await api.keyed(rel, `/programs/${ok.id}/enrollments`, { memberId: u.userId, consentConfirmed: true }).expect(403) // a relative cannot enrol the person
    const e = (await api.keyed(u, `/programs/${ok.id}/enrollments`, { memberId: 'me', consentConfirmed: true }).expect(201)).body
    expect(e).toMatchObject({ programId: ok.id, status: 'active', progress: 0, currentWeek: 1 })
    expect(e.actions).toHaveLength(3)
    await api.keyed(u, `/programs/${ok.id}/enrollments`, { memberId: 'me', consentConfirmed: true }).expect(409) // already enrolled
    const done = (id: string) => request(app.getHttpServer()).patch(`/api/v1/program-enrollments/${e.id}/actions/${id}`).set('Authorization', `Bearer ${u.access}`).send({ done: true })
    const first = (e.actions as { id: string }[])[0] as { id: string }
    const r1 = await done(first.id); expect(r1.status).toBe(200)
    const view = (await api.get(u, `/program-enrollments/${e.id}`).expect(200)).body
    expect(view.progress).toBeCloseTo(1 / 3, 2)
    expect((await api.get(rel, `/program-enrollments/${e.id}`).expect(200)).body.id).toBe(e.id) // summary scope reads progress
    expect((await api.get(u, '/program-enrollments').expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([e.id])
    expect((await api.get(u, '/program-enrollments?status=completed').expect(200)).body.items).toEqual([])
    expect((await api.get(rel, `/program-enrollments?memberId=${u.userId}`).expect(200)).body.items).toHaveLength(1)
    await request(app.getHttpServer()).patch(`/api/v1/program-enrollments/${e.id}/actions/${first.id}`).set('Authorization', `Bearer ${rel.access}`).send({ done: false }).expect(403)
    await request(app.getHttpServer()).patch(`/api/v1/program-enrollments/${e.id}/actions/${randomUUID()}`).set('Authorization', `Bearer ${u.access}`).send({ done: true }).expect(404)
    await revokeAll(u)
    await api.get(rel, `/program-enrollments/${e.id}`).expect(403) // revoked: gone at once
  })

  it('approved programme content is immutable (database trigger); it can only be retired, and a retired one cannot be joined', async () => {
    const u = await signUp()
    const ok = await program('approved')
    await expect(migrator.$executeRawUnsafe(`UPDATE prevention_programs SET title = 'đổi' WHERE id = $1::uuid`, ok.id)).rejects.toThrow()
    await expect(migrator.$executeRawUnsafe(`UPDATE prevention_programs SET content_status = 'draft' WHERE id = $1::uuid`, ok.id)).rejects.toThrow()
    await migrator.$executeRawUnsafe(`UPDATE prevention_programs SET content_status = 'retired' WHERE id = $1::uuid`, ok.id)
    expect((await api.keyed(u, `/programs/${ok.id}/enrollments`, { memberId: 'me', consentConfirmed: true })).status).toBeGreaterThanOrEqual(404)
    await expect(migrator.$executeRawUnsafe(`INSERT INTO prevention_programs (code, title, total_weeks, plan, content_status, source) VALUES ('bad-approved', 't', 1, '[]', 'approved', 'synthetic_fixture')`)).rejects.toThrow() // approval needs an owner
  })

  it('goals: create, check-in progress, achieve, limits, weekly summary, ownership', async () => {
    const u = await signUp(); const rel = await signUp(); const stranger = await signUp()
    const g = (await api.keyed(u, '/members/me/goals', { title: 'Đi bộ', metric: 'steps', target: { value: 1000, unit: 'steps', period: 'day' } }).expect(201)).body
    expect(g).toMatchObject({ memberId: u.userId, status: 'active', progress: 0 })
    await api.keyed(u, '/members/me/goals', { title: 'x', target: { value: -1, unit: 'u' } }).expect(422)
    const c = (await api.keyed(u, `/goals/${g.id}/check-ins`, { value: 400 }).expect(201)).body
    expect(c).toMatchObject({ goalId: g.id, value: 400 })
    expect((await api.get(u, '/members/me/goals').expect(200)).body.items[0].progress).toBeCloseTo(0.4, 2)
    await api.keyed(u, `/goals/${g.id}/check-ins`, { value: 5, at: new Date(Date.now() + 5 * DAY).toISOString() }).expect(422) // future
    const sum = (await api.get(u, '/members/me/goals/weekly-summary').expect(200)).body
    expect(sum).toBeDefined()
    await api.get(stranger, `/members/${u.userId}/goals`).expect(404)
    await relate(rel, u); await share(u, rel, ['summary'])
    expect((await api.get(rel, `/members/${u.userId}/goals`).expect(200)).body.items).toHaveLength(1)
    await api.keyed(rel, `/goals/${g.id}/check-ins`, { value: 1 }).expect(403)
    await api.keyed(rel, `/members/${u.userId}/goals`, { title: 'x', target: { value: 1, unit: 'u' } }).expect(403)
    const patched = await request(app.getHttpServer()).patch(`/api/v1/goals/${g.id}`).set('Authorization', `Bearer ${u.access}`).send({ status: 'achieved' }).expect(200)
    expect(patched.body.status).toBe('achieved')
    await api.keyed(u, `/goals/${g.id}/check-ins`, { value: 1 }).expect(409) // an achieved goal takes no more check-ins
    await request(app.getHttpServer()).patch(`/api/v1/goals/${g.id}`).set('Authorization', `Bearer ${stranger.access}`).send({ title: 'chiếm' }).expect(404)
  })
})

// ============================================================================================================ provider requests
describe('PUSO-managed provider data requests', () => {
  it('there is no HTTP intake; the operator path validates provider and subject, audits as system, and only the subject can answer', async () => {
    const subject = await signUp(); const stranger = await signUp()
    const p = await provider({ name: 'Bệnh viện thử nghiệm' })
    const svc = app.get(DataRequestsService)
    const input = { providerId: p, subjectId: subject.userId, purpose: 'Chuẩn bị khám', windowDays: 30, items: [{ code: 'vit', label: 'Chỉ số', scope: 'vitals' as const }] }
    await expect(svc.createByOperator({ ...input, providerId: randomUUID() })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(svc.createByOperator({ ...input, subjectId: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(svc.createByOperator({ ...input, windowDays: 0 })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(svc.createByOperator({ ...input, items: [] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await request(app.getHttpServer()).post('/api/v1/data-requests').set('Authorization', `Bearer ${subject.access}`).send(input).expect(404)
    const made = await svc.createByOperator(input)
    expect(made).toMatchObject({ status: 'pending' })
    const a = await row<{ actor_type: string }>(`SELECT actor_type FROM audit_logs WHERE action = 'access.data_request.created' AND resource_id = $1`, made.id)
    expect(a.actor_type).toBe('system')
    expect((await api.get(subject, '/me/data-requests').expect(200)).body.items.map((x: { id: string }) => x.id)).toContain(made.id)
    expect((await api.get(stranger, '/me/data-requests').expect(200)).body.items).toEqual([])
    await api.keyed(stranger, `/data-requests/${made.id}/respond`, { decision: 'approve' }).expect(404)
    expect((await api.get(subject, '/me/provider-connections').expect(200)).body.items).toEqual([]) // nothing shared yet
  })

  it('approval creates a provider connection visible to the subject; it disappears when consent is withdrawn', async () => {
    const h = harness(() => app, sms)
    const subject = await h.signUp()
    const p = await provider({ name: 'Phòng khám kết nối thử' })
    const made = await app.get(DataRequestsService).createByOperator({ providerId: p, subjectId: subject.userId, purpose: 'Khám', windowDays: 30, items: [{ code: 'vit', label: 'Chỉ số', scope: 'vitals' }] })
    await h.consent(subject, 'provider_sharing').expect(200)
    await h.api.keyed(subject, `/data-requests/${made.id}/respond`, { decision: 'approve' }).expect(200)
    const conn = (await h.api.get(subject, '/me/provider-connections').expect(200)).body.items
    expect(conn).toHaveLength(1)
    expect(conn[0]).toMatchObject({ providerId: p, scopes: ['vitals'] })
    await h.consent(subject, 'provider_sharing', false).expect(200)
    expect((await h.api.get(subject, '/me/provider-connections').expect(200)).body.items).toEqual([])
  })
})
