import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import supertest from 'supertest'
import { Clock } from '../../src/common/time/clock'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { generateAllDoses, markMissedDoses, sendDoseReminders, type MedicationJobDeps } from '../../src/modules/medications'
import { AdherenceService } from '../../src/modules/medications/adherence.service'
import { DosesService } from '../../src/modules/medications/doses.service'
import { MedicationsService } from '../../src/modules/medications/medications.service'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 25 (1/3): medications, schedules, dose events, 14-day adherence, reminders. Synthetic accounts only.
 * Two kinds of tests: HTTP at the real clock (contract + authorization), and service-level "time travel" with a controlled clock
 * (the clock is shared with the auth guard, so no HTTP call is made while time is moved).
 */
// The dose generator sweeps EVERY active medication in the shared test database, which only grows (every run adds users and medications), so these
// tests get slower with each run; the default 5 s is not a safe bound. Isolating/pruning the test database is a Phase 31 item (PHASE_26_REPORT §6).
jest.setTimeout(30_000)

let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, relate, share } = harness(() => app, sms)

beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })
afterEach(() => { jest.restoreAllMocks() })

const VN = 'Asia/Ho_Chi_Minh'
const ctx = { ipHash: 'x', clientLabel: null, requestId: 'test' }
const freeze = (iso: string) => jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date(iso))
const hhmm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: VN, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
const med = (u: User, body: object, key = randomUUID()) => api.keyed(u, '/members/me/medications', body, key)
const patchReq = (u: User, path: string, body: object) => supertest(app.getHttpServer()).patch(`/api/v1${path}`).set({ Authorization: `Bearer ${u.access}` }).send(body)
const patchMed = (u: User, id: string, body: object) => patchReq(u, `/medications/${id}`, body)
const patchDose = (u: User, id: string | undefined, body: object) => patchReq(u, `/dose-events/${id}`, body)
interface Dose { id: string; medicationId: string; scheduledAt: string; status: string; recordedAt: string | null; recordedByUserId: string | null }
const doses = async (u: User, q = ''): Promise<Dose[]> => (await api.get(u, `/members/me/dose-events?${q}`).expect(200)).body.items
const wide = () => `from=${encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 5 * 86_400_000).toISOString())}`
const makeDue = (id: string | undefined, minutesAgo: number) => migrator.$executeRaw`UPDATE dose_events SET scheduled_for = ${new Date(Date.now() - minutesAgo * 60_000)} WHERE id = ${id as string}::uuid`
const shared = async (...a: Parameters<typeof share>) => { expect((await share(...a)).status).toBe(200) }
const audits = (subject: string, action: string) => migrator.auditLog.findMany({ where: { subjectUserId: subject, action } })
const json = (x: unknown) => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))
const count = async (q: Promise<{ n: bigint }[]>) => Number((await q)[0]?.n)

describe('medications (canonical contract)', () => {
  it('creates, lists, reads back exactly the canonical fields; unknown values stay unknown; source is user_entered', async () => {
    const A = await signUp('Bà An')
    const r = await med(A, { name: 'Thuốc thử A', dose: '1 viên', instructions: 'Sau ăn', times: ['20:00', '08:00'], startDate: '2026-12-01', endDate: '2027-01-31' }).expect(201)
    expect(r.body).toEqual({ id: expect.any(String), memberId: A.userId, name: 'Thuốc thử A', dose: '1 viên', instructions: 'Sau ăn', times: ['08:00', '20:00'], startDate: '2026-12-01', endDate: '2027-01-31', active: true, source: 'user_entered' })
    const bare = (await med(A, { name: 'Chỉ có tên', times: [] }).expect(201)).body
    expect(bare).toMatchObject({ dose: null, instructions: null, startDate: null, endDate: null, times: [] }) // nothing is invented
    expect((await api.get(A, '/members/me/medications').expect(200)).body.items).toHaveLength(2)
    expect((await api.get(A, '/members/me/medications?active=false').expect(200)).body.items).toEqual([])
    expect((await doses(A, wide())).every((d) => d.medicationId !== bare.id)).toBe(true) // no schedule, no dose events
  })

  it('rejects invalid bodies with RFC 9457 and writes nothing', async () => {
    const A = await signUp('Bà An')
    for (const bad of [{ name: 'x', times: ['8:00'] }, { name: '', times: [] }, { name: 'x', times: ['08:00'], strength: '5mg' }, { name: 'x', times: ['08:00'], startDate: '2026-02-30' }, { name: 'x', times: ['08:00'], startDate: '2026-03-02', endDate: '2026-03-01' }]) {
      const res = await med(A, bad)
      expect(res.status).toBe(422)
      expect(res.headers['content-type']).toMatch(/problem\+json/)
      expect(res.body.code).toBe('VALIDATION_FAILED')
    }
    expect((await api.get(A, '/members/me/medications').expect(200)).body.items).toEqual([])
  })

  it('a repeated create with the same Idempotency-Key does not duplicate', async () => {
    const A = await signUp('Bà An')
    const key = randomUUID()
    const a = await med(A, { name: 'Một lần', times: ['08:00'] }, key).expect(201)
    const b = await med(A, { name: 'Một lần', times: ['08:00'] }, key).expect(201)
    expect(b.body.id).toBe(a.body.id)
    expect((await api.get(A, '/members/me/medications').expect(200)).body.items).toHaveLength(1)
  })

  it('edits fields, records a revision, and writes an audit entry without the medication text', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'Tên bí mật XYZ', dose: 'liều bí mật', times: ['08:00'] }).expect(201)).body
    const res = await patchMed(A, m.id, { name: 'Tên mới', dose: '2 viên', instructions: 'Trước ăn' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'Tên mới', dose: '2 viên', instructions: 'Trước ăn', times: ['08:00'] })
    const revs = await migrator.$queryRaw<{ revision: number; changed_fields: string[] }[]>`SELECT revision, changed_fields FROM medication_revisions WHERE medication_id = ${m.id}::uuid ORDER BY revision`
    expect(revs.map((r) => r.revision)).toEqual([1, 2])
    expect(revs[1]?.changed_fields).toEqual(expect.arrayContaining(['name', 'dose', 'instructions']))
    const log = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, resourceType: 'medication' } })
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['medication.created', 'medication.updated']))
    expect(json(log)).not.toMatch(/bí mật|Tên mới|2 viên|Trước ăn/) // names, doses and instructions are never logged
    expect((await patchMed(A, m.id, { name: 'Tên mới' })).status).toBe(200)
    expect(await count(migrator.$queryRaw`SELECT count(*) AS n FROM medication_revisions WHERE medication_id = ${m.id}::uuid`)).toBe(2) // a no-op patch adds no revision
  })

  it('an empty patch, an unknown field and an unknown id are refused', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'x', times: ['08:00'] }).expect(201)).body
    expect((await patchMed(A, m.id, {})).status).toBe(422)
    expect((await patchMed(A, m.id, { strength: 1 })).status).toBe(422)
    expect((await patchMed(A, randomUUID(), { name: 'y' })).status).toBe(404)
    expect((await patchMed(A, 'not-a-uuid', { name: 'y' })).status).toBe(422)
  })
})

describe('schedules and dose events (HTTP, real clock)', () => {
  /** A medication whose single daily dose is `afterMin` minutes from now (Vietnam wall clock), so its first occurrence is predictable. */
  async function oneDose(u: User, afterMin = 180) {
    const t = hhmm(new Date(Date.now() + afterMin * 60_000))
    const m = (await med(u, { name: 'Thuốc một liều', times: [t] }).expect(201)).body
    const all = (await doses(u, wide())).filter((x) => x.medicationId === m.id)
    return { m, first: all[0] as Dose, all }
  }

  it('creating a medication generates future dose events once each (no duplicates, vocabulary scheduled)', async () => {
    const A = await signUp('Bà An')
    const { all } = await oneDose(A)
    expect(all.length).toBeGreaterThanOrEqual(5)
    expect(new Set(all.map((d) => d.scheduledAt)).size).toBe(all.length)
    expect(all.every((d) => d.status === 'scheduled' && d.recordedAt === null && d.recordedByUserId === null)).toBe(true)
  })

  it('a dose that is not yet due cannot be confirmed; a due one can; repeats are idempotent; corrections are recorded', async () => {
    const A = await signUp('Bà An')
    const { first } = await oneDose(A, 240)
    const future = await patchDose(A, first.id, { status: 'taken' })
    expect(future.status).toBe(409)
    expect(future.body.code).toBe('INVALID_STATE_TRANSITION')
    await makeDue(first.id, 10)
    const taken = await patchDose(A, first.id, { status: 'taken' })
    expect(taken.status).toBe(200)
    expect(taken.body).toMatchObject({ id: first.id, status: 'taken', recordedByUserId: A.userId })
    expect(taken.body.recordedAt).not.toBeNull()
    const again = await patchDose(A, first.id, { status: 'taken' })
    expect(again.body.recordedAt).toBe(taken.body.recordedAt) // idempotent: nothing rewritten
    expect((await patchDose(A, first.id, { status: 'skipped' })).body.status).toBe('skipped') // a correction
    const chain = await migrator.$queryRaw<{ from_status: string; to_status: string }[]>`SELECT from_status, to_status FROM dose_event_revisions WHERE dose_event_id = ${first.id}::uuid ORDER BY at, id`
    expect(chain.map((c) => `${c.from_status}>${c.to_status}`)).toEqual(['scheduled>taken', 'taken>skipped']) // the repeat added nothing
    expect((await patchDose(A, first.id, { status: 'scheduled' })).body).toMatchObject({ status: 'scheduled', recordedAt: null, recordedByUserId: null }) // still inside the window
  })

  it('invalid transitions and values: missed cannot be set, takenAt rules, window closed', async () => {
    const A = await signUp('Bà An')
    const { first } = await oneDose(A, 240)
    await makeDue(first.id, 10)
    expect((await patchDose(A, first.id, { status: 'missed' })).status).toBe(422)
    expect((await patchDose(A, first.id, { status: 'skipped', takenAt: new Date().toISOString() })).status).toBe(422)
    expect((await patchDose(A, first.id, { status: 'taken', takenAt: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(422)
    expect((await patchDose(A, first.id, { status: 'taken', takenAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })).status).toBe(422)
    const t = new Date(Date.now() - 5 * 60_000).toISOString()
    expect((await patchDose(A, first.id, { status: 'taken', takenAt: t })).status).toBe(200)
    expect((await migrator.$queryRaw<{ taken_at: Date }[]>`SELECT taken_at FROM dose_events WHERE id = ${first.id}::uuid`)[0]?.taken_at.toISOString()).toBe(t) // the person's own time is kept
    await makeDue(first.id, 600) // 10 h ago: far past the confirmation window
    await migrator.$executeRaw`UPDATE dose_events SET status = 'missed', recorded_at = now(), recorded_by = NULL, taken_at = NULL WHERE id = ${first.id}::uuid`
    expect((await patchDose(A, first.id, { status: 'scheduled' })).status).toBe(409) // cannot be put back after the window
    expect((await patchDose(A, first.id, { status: 'taken' })).status).toBe(200) // a late confirmation of a "missed" dose is a recorded correction
  })

  it('concurrent confirmations apply one after the other: one transition, one consistent history', async () => {
    const A = await signUp('Bà An')
    const { first } = await oneDose(A, 240)
    await makeDue(first.id, 10)
    const same = await Promise.all(Array.from({ length: 6 }, () => patchDose(A, first.id, { status: 'taken' })))
    expect(same.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200])
    expect(await count(migrator.$queryRaw`SELECT count(*) AS n FROM dose_event_revisions WHERE dose_event_id = ${first.id}::uuid`)).toBe(1)
    const { first: second } = await oneDose(A, 300)
    await makeDue(second.id, 10)
    const mixed = await Promise.all([patchDose(A, second.id, { status: 'taken' }), patchDose(A, second.id, { status: 'skipped' })])
    expect(mixed.map((r) => r.status)).toEqual([200, 200])
    const chain = await migrator.$queryRaw<{ from_status: string; to_status: string }[]>`SELECT from_status, to_status FROM dose_event_revisions WHERE dose_event_id = ${second.id}::uuid ORDER BY at, id`
    expect(chain).toHaveLength(2)
    expect(chain[0]?.from_status).toBe('scheduled')
    expect(chain[1]?.from_status).toBe(chain[0]?.to_status) // an unbroken chain, never a lost update
    expect((await doses(A, wide())).find((d) => d.id === second.id)?.status).toBe(chain[1]?.to_status)
  })

  it('schedule change: history is preserved, unrecorded future doses are replaced, no duplicates; discontinuing keeps history', async () => {
    const A = await signUp('Bà An')
    const { m, first } = await oneDose(A, 240)
    await makeDue(first.id, 10)
    expect((await patchDose(A, first.id, { status: 'taken' })).status).toBe(200)
    const before = (await doses(A, wide())).filter((d) => d.medicationId === m.id)
    const upd = await patchMed(A, m.id, { times: ['06:30', '18:45'] })
    expect(upd.status).toBe(200)
    expect(upd.body.times).toEqual(['06:30', '18:45'])
    const after = (await doses(A, wide())).filter((d) => d.medicationId === m.id)
    expect(after.find((d) => d.id === first.id)).toMatchObject({ status: 'taken', scheduledAt: before.find((d) => d.id === first.id)?.scheduledAt }) // history untouched
    const future = after.filter((d) => new Date(d.scheduledAt).getTime() > Date.now() && d.id !== first.id)
    expect(future.length).toBeGreaterThan(0)
    expect(future.every((d) => ['06:30', '18:45'].includes(hhmm(new Date(d.scheduledAt))))).toBe(true) // the old unrecorded times are gone
    expect(new Set(after.map((d) => d.scheduledAt)).size).toBe(after.length)

    expect((await patchMed(A, m.id, { active: false })).body.active).toBe(false)
    const stopped = (await doses(A, wide())).filter((d) => d.medicationId === m.id)
    expect(stopped.find((d) => d.id === first.id)?.status).toBe('taken')
    expect(stopped.filter((d) => new Date(d.scheduledAt).getTime() > Date.now())).toEqual([]) // nothing is kept or generated for the future
    expect((await patchMed(A, m.id, { times: ['09:00'] })).status).toBe(409) // reactivate first
    expect((await patchMed(A, m.id, { active: true })).body).toMatchObject({ active: true, times: ['06:30', '18:45'] }) // the last schedule returns
    expect((await doses(A, wide())).filter((d) => d.medicationId === m.id && new Date(d.scheduledAt).getTime() > Date.now()).length).toBeGreaterThan(0)
  })

  it('the day filter follows the local calendar day of the user, not UTC', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'Nửa đêm', times: ['00:00', '23:59'] }).expect(201)).body
    const all = (await doses(A, wide())).filter((d) => d.medicationId === m.id)
    const probe = all.find((d) => d.scheduledAt.endsWith('T17:00:00.000Z')) as Dose // 00:00 in Vietnam is 17:00Z of the previous UTC day
    expect(probe).toBeDefined()
    const localDay = new Date(new Date(probe.scheduledAt).getTime() + 7 * 3_600_000).toISOString().slice(0, 10)
    const mine = (await doses(A, `date=${localDay}`)).filter((d) => d.medicationId === m.id).map((d) => d.scheduledAt)
    expect(mine).toEqual([probe.scheduledAt, new Date(new Date(probe.scheduledAt).getTime() + (23 * 60 + 59) * 60_000).toISOString()])
    expect((await api.get(A, `/members/me/dose-events?date=${localDay}&from=${encodeURIComponent(new Date().toISOString())}`)).status).toBe(422)
    expect((await api.get(A, '/members/me/dose-events?date=2026-02-30')).status).toBe(422)
    expect((await api.get(A, `/members/me/dose-events?from=${encodeURIComponent('2026-01-01T00:00:00Z')}&to=${encodeURIComponent('2026-06-01T00:00:00Z')}`)).status).toBe(422) // range limit
  })
})

describe('14-day adherence (service level, controlled clock; expected values derived by hand)', () => {
  /**
   * Window: the 14 local days 2026-11-24 … 2026-12-07 (Vietnam). Medication at 08:00 and 20:00 created at 2026-11-24 08:00 local.
   * "Now" = 2026-12-07 09:30 local. Doses 0..25 (the 13 past days, in order) are due; dose 26 (12-07 08:00) is due but inside the
   * confirmation window (pending); dose 27 (12-07 20:00) is upcoming.
   */
  const CREATED = '2026-11-24T01:00:00.000Z'
  const NOW = '2026-12-07T02:30:00.000Z'
  async function scenario(times = ['08:00', '20:00'], extra: object = {}) {
    const A = await signUp('Bà Tuân Thủ')
    const prisma = app.get(PrismaService)
    freeze(CREATED)
    const m = await app.get(MedicationsService).create(A.userId, A.userId, { name: 'Thuốc thử', times, ...extra }, ctx)
    freeze(NOW)
    const deps: MedicationJobDeps = { prisma, adapters: [], now: () => new Date(NOW), generateDays: 7, missedAfterMinutes: 120, reminders: false }
    await generateAllDoses(deps)
    const dosesSvc = app.get(DosesService)
    const list = (await dosesSvc.list(A.userId, A.userId, { from: '2026-11-23T17:00:00.000Z', to: '2026-12-08T17:00:00.000Z' }, ctx)).items.filter((d) => d.medicationId === m.id)
    return { A, m, deps, dosesSvc, list, adh: app.get(AdherenceService), prisma }
  }
  const id = (l: { id: string }[], i: number) => (l[i] as { id: string }).id

  it('matches the hand-computed figures and explains them', async () => {
    const { A, deps, dosesSvc, list, adh, prisma } = await scenario()
    expect(list[0]?.scheduledAt).toBe('2026-11-24T01:00:00.000Z')
    expect(list[26]?.scheduledAt).toBe('2026-12-07T01:00:00.000Z')
    for (let i = 0; i < 18; i++) await dosesSvc.patch(A.userId, id(list, i), { status: 'taken' }, ctx)
    for (let i = 18; i < 21; i++) await dosesSvc.patch(A.userId, id(list, i), { status: 'skipped' }, ctx)
    // The sweep is global (other tests' due doses may be swept too), so it is checked through THIS member's rows.
    expect(await markMissedDoses(prisma, deps.missedAfterMinutes, new Date(NOW))).toBeGreaterThanOrEqual(5)
    expect((await dosesSvc.list(A.userId, A.userId, { from: '2026-11-23T17:00:00.000Z', to: '2026-12-08T17:00:00.000Z' }, ctx)).items.slice(0, 28).map((d) => d.status).join(',')).toBe([...Array(18).fill('taken'), ...Array(3).fill('skipped'), ...Array(5).fill('missed'), 'scheduled', 'scheduled'].join(','))
    expect(await markMissedDoses(prisma, deps.missedAfterMinutes, new Date(NOW))).toBe(0) // a second sweep finds nothing

    const r = await adh.get(A.userId, A.userId, {}, ctx)
    // taken 18; skipped 3; unconfirmed (missed) 5; pending 1 (12-07 08:00); upcoming 1 (12-07 20:00)  →  18 / (18 + 5)
    expect(r).toMatchObject({ memberId: A.userId, from: '2026-11-24', to: '2026-12-07', taken: 18, scheduled: 23, skipped: 3, unconfirmed: 5, pending: 1, upcoming: 1, windowDays: 14, timeZone: VN })
    expect(r.rate).toBeCloseTo(18 / 23, 10)
    expect(r.formula).toMatch(/taken \/ \(taken \+ missed\)/)
    const by = Object.fromEntries(r.byDay.map((d) => [d.date, `${d.taken}/${d.scheduled}`]))
    expect(by['2026-11-24']).toBe('2/2')
    expect(by['2026-12-02']).toBe('2/2') // doses 16 and 17 (the last taken)
    expect(by['2026-12-03']).toBe('0/0') // both skipped: in neither the numerator nor the denominator
    expect(by['2026-12-04']).toBe('0/1') // one skipped, one unconfirmed
    expect(by['2026-12-05']).toBe('0/2')
    expect(by['2026-12-06']).toBe('0/2')
    expect(by['2026-12-07'] ?? '0/0').toBe('0/0') // pending and upcoming never count
    expect(r.byDay.reduce((a, d) => a + d.taken, 0)).toBe(18)
    expect(r.byDay.reduce((a, d) => a + d.scheduled, 0)).toBe(23)

    // A late confirmation of a missed dose is a recorded correction, and the figure moves accordingly.
    await dosesSvc.patch(A.userId, id(list, 21), { status: 'taken' }, ctx)
    const r2 = await adh.get(A.userId, A.userId, {}, ctx)
    expect(r2).toMatchObject({ taken: 19, scheduled: 23, unconfirmed: 4 })
    expect(r2.rate).toBeCloseTo(19 / 23, 10)
    const chain = await migrator.$queryRaw<{ from_status: string; to_status: string; actor_kind: string }[]>`SELECT from_status, to_status, actor_kind FROM dose_event_revisions WHERE dose_event_id = ${id(list, 21)}::uuid ORDER BY at, id`
    expect(chain.map((c) => `${c.actor_kind}:${c.from_status}>${c.to_status}`)).toEqual(['system:scheduled>missed', 'user:missed>taken'])
  })

  it('zero eligible doses gives rate null (never 0), with the reason visible in the counts', async () => {
    const A = await signUp('Bà Mới')
    const none = await signUp('Không thuốc')
    freeze(CREATED)
    await app.get(MedicationsService).create(A.userId, A.userId, { name: 'Mới bắt đầu', times: ['20:00'] }, ctx)
    freeze('2026-11-24T02:00:00.000Z') // same day, 09:00 local: the only dose of today is upcoming
    const r = await app.get(AdherenceService).get(A.userId, A.userId, {}, ctx)
    expect(r).toMatchObject({ taken: 0, scheduled: 0, rate: null, upcoming: 1, pending: 0, skipped: 0, unconfirmed: 0 })
    expect(await app.get(AdherenceService).get(none.userId, none.userId, {}, ctx)).toMatchObject({ taken: 0, scheduled: 0, rate: null, byDay: [] })
  })

  it('only skipped doses: still no rate (skipped is neither missed nor taken)', async () => {
    const { A, deps, dosesSvc, list, adh, prisma } = await scenario()
    for (let i = 0; i < 26; i++) await dosesSvc.patch(A.userId, id(list, i), { status: 'skipped' }, ctx)
    await markMissedDoses(prisma, deps.missedAfterMinutes, new Date(NOW))
    expect(await adh.get(A.userId, A.userId, {}, ctx)).toMatchObject({ taken: 0, scheduled: 0, skipped: 26, rate: null })
  })

  it('discontinued medications keep their history in the figure; nothing is generated after discontinuation', async () => {
    const { A, m, deps, dosesSvc, list, adh, prisma } = await scenario()
    for (let i = 0; i < 4; i++) await dosesSvc.patch(A.userId, id(list, i), { status: 'taken' }, ctx)
    await app.get(MedicationsService).patch(A.userId, m.id, { active: false }, ctx)
    await markMissedDoses(prisma, deps.missedAfterMinutes, new Date(NOW))
    await generateAllDoses(deps) // nothing for a discontinued medication
    const r = await adh.get(A.userId, A.userId, {}, ctx)
    // 27 doses existed up to now (26 past + the 08:00 one that was pending); the pending one is deleted only if unrecorded AND in the future
    expect(r.taken).toBe(4)
    expect(r.upcoming).toBe(0) // the future is gone
    expect(r.scheduled).toBe(r.taken + r.unconfirmed)
    expect(r.rate).toBeCloseTo(4 / r.scheduled, 10)
  })

  it('doses before startDate, and after endDate, are never created', async () => {
    const A = await signUp('Bà Biên')
    freeze(CREATED)
    const m = await app.get(MedicationsService).create(A.userId, A.userId, { name: 'Có hạn', times: ['08:00'], startDate: '2026-11-26', endDate: '2026-11-28' }, ctx)
    freeze(NOW)
    await generateAllDoses({ prisma: app.get(PrismaService), adapters: [], now: () => new Date(NOW), generateDays: 7, missedAfterMinutes: 120, reminders: false })
    const l = (await app.get(DosesService).list(A.userId, A.userId, { from: '2026-11-01T00:00:00.000Z', to: '2026-12-20T00:00:00.000Z' }, ctx)).items.filter((d) => d.medicationId === m.id)
    expect(l.map((d) => d.scheduledAt)).toEqual(['2026-11-26T01:00:00.000Z', '2026-11-27T01:00:00.000Z', '2026-11-28T01:00:00.000Z'])
  })

  it('generation is idempotent and safe to run concurrently', async () => {
    const { deps, m, prisma } = await scenario()
    const n = () => count(prisma.$queryRaw`SELECT count(*) AS n FROM dose_events WHERE medication_id = ${m.id}::uuid`)
    const before = await n()
    await Promise.all([generateAllDoses(deps), generateAllDoses(deps), generateAllDoses(deps)])
    expect(await n()).toBe(before)
  })
})

describe('adherence over HTTP and the contract', () => {
  it('returns the documented shape for self and validates the window', async () => {
    const A = await signUp('Bà An')
    expect((await api.get(A, '/members/me/medication-adherence').expect(200)).body).toMatchObject({ memberId: A.userId, taken: 0, scheduled: 0, rate: null, windowDays: 14, timeZone: VN })
    expect((await api.get(A, `/members/me/medication-adherence?from=${encodeURIComponent('2026-12-02T00:00:00Z')}&to=${encodeURIComponent('2026-12-01T00:00:00Z')}`)).status).toBe(422)
    expect((await api.get(A, '/members/me/medication-adherence?from=yesterday')).status).toBe(422)
  })
})

describe('reminders (reuse the Phase 24 notification pipeline; in-app only)', () => {
  // The reminder sweep is global: park every dose left due by earlier tests so counts below are about this test's doses only.
  beforeEach(async () => { await migrator.$executeRaw`UPDATE dose_events SET reminded_at = now() WHERE reminded_at IS NULL AND scheduled_for <= now()` })
  const deps = (reminders = true): MedicationJobDeps => ({ prisma: app.get(PrismaService), adapters: [], now: () => new Date(), generateDays: 7, missedAfterMinutes: 120, reminders })

  it('one reminder per due unconfirmed dose, never twice, cancelled by confirmation', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'Thuốc nhắc', times: [hhmm(new Date(Date.now() + 4 * 3_600_000))] }).expect(201)).body
    const d = (await doses(A, wide())).filter((x) => x.medicationId === m.id)
    expect(await sendDoseReminders(deps())).toBe(0) // nothing is due yet
    await makeDue(d[0]?.id, 5)
    expect(await sendDoseReminders(deps())).toBe(1)
    expect(await sendDoseReminders(deps())).toBe(0) // exactly once
    const inbox = (await api.get(A, '/notifications').expect(200)).body.items as { type: string; title: string; body: string; read: boolean }[]
    const mine = inbox.filter((n) => n.type === 'medication.reminder')
    expect(mine).toHaveLength(1)
    expect(`${mine[0]?.title} ${mine[0]?.body}`).toContain('Thuốc nhắc') // rendered at read time for the recipient's own medication
    expect(`${mine[0]?.title} ${mine[0]?.body}`).not.toMatch(/đã nhận|đã gửi tới|đảm bảo/i) // no claim that anyone was reached
    expect((await patchDose(A, d[0]?.id, { status: 'taken' })).status).toBe(200)
    const after = (await api.get(A, '/notifications').expect(200)).body.items as { type: string; read: boolean }[]
    expect(after.find((n) => n.type === 'medication.reminder')?.read).toBe(true) // dealt with: it stops nagging
  })

  it('a dose removed by a schedule change or discontinuation is never reminded; reminders can be switched off; no SMS is produced', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'Đổi lịch', times: [hhmm(new Date(Date.now() + 5 * 3_600_000))] }).expect(201)).body
    const d = (await doses(A, wide())).filter((x) => x.medicationId === m.id)
    await makeDue(d[0]?.id, 5)
    expect(await sendDoseReminders(deps(false))).toBe(0)
    expect((await patchMed(A, m.id, { active: false })).status).toBe(200)
    expect(await sendDoseReminders(deps())).toBe(0) // a discontinued medication is not reminded, even for a dose that was already due
    expect(sms.sent.filter((s) => !/OTP/i.test(JSON.stringify(s)))).toEqual([])
  })
})

describe('authorization (medications and doses)', () => {
  async function cast() {
    const [A, rel, stranger, readOnly, wrongScope] = [await signUp('Bà An'), await signUp('Họ hàng'), await signUp('Người lạ'), await signUp('Con đọc'), await signUp('Con vitals')]
    for (const u of [rel, readOnly, wrongScope]) await relate(u, A)
    const m = (await med(A, { name: 'Thuốc của An', times: [hhmm(new Date(Date.now() + 3 * 3_600_000))] }).expect(201)).body
    const d = (await doses(A, wide())).filter((x) => x.medicationId === m.id)
    return { A, rel, stranger, readOnly, wrongScope, m, d }
  }

  it('family: related-without-grant 403, stranger 404, wrong scope 403, meds read allowed and logged; nobody else writes (BD-46)', async () => {
    const { A, rel, stranger, readOnly, wrongScope, m, d } = await cast()
    await shared(A, readOnly, ['meds'])
    await shared(A, wrongScope, ['vitals'])
    expect((await api.get(rel, `/members/${A.userId}/medications`)).status).toBe(403)
    expect((await api.get(wrongScope, `/members/${A.userId}/medications`)).status).toBe(403)
    expect((await api.get(wrongScope, `/members/${A.userId}/dose-events`)).status).toBe(403)
    expect((await api.get(wrongScope, `/members/${A.userId}/medication-adherence`)).status).toBe(403)
    expect((await api.get(stranger, `/members/${A.userId}/medications`)).status).toBe(404)
    expect((await api.get(stranger, `/members/${randomUUID()}/medications`)).status).toBe(404)
    expect((await api.get(readOnly, `/members/${A.userId}/medications`).expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([m.id])
    expect((await api.get(readOnly, `/members/${A.userId}/dose-events?${wide()}`).expect(200)).body.items.length).toBeGreaterThan(0)
    expect((await api.get(readOnly, `/members/${A.userId}/medication-adherence`).expect(200)).body.memberId).toBe(A.userId)
    expect(await migrator.auditLog.count({ where: { subjectUserId: A.userId, actorUserId: readOnly.userId, outcome: 'allowed' } })).toBeGreaterThan(0) // cross-user reads are logged
    expect(await migrator.auditLog.count({ where: { subjectUserId: A.userId, actorUserId: wrongScope.userId, outcome: 'denied' } })).toBeGreaterThan(0) // so are denials

    // writes: only the owner (BD-46). A viewer, even one holding the scope, cannot create, edit or record; a stranger sees nothing.
    expect((await api.keyed(readOnly, `/members/${A.userId}/medications`, { name: 'Chen vào', times: [] })).status).toBe(403)
    expect((await patchMed(readOnly, m.id, { name: 'Sửa' })).status).toBe(403)
    expect((await patchDose(readOnly, d[0]?.id, { status: 'taken' })).status).toBe(403)
    expect((await patchMed(stranger, m.id, { name: 'Sửa' })).status).toBe(404)
    expect((await patchDose(stranger, d[0]?.id, { status: 'taken' })).status).toBe(404)
    expect((await api.keyed(stranger, `/members/${A.userId}/medications`, { name: 'Chen', times: [] })).status).toBe(404)
    expect((await api.get(A, '/members/me/medications').expect(200)).body.items[0].name).toBe('Thuốc của An')
    expect((await doses(A, wide())).find((x) => x.id === d[0]?.id)?.status).toBe('scheduled')
  })

  it('revoking the grant, withdrawing consent, and a suspended or deletion-pending subject all stop access at once', async () => {
    const { A, readOnly } = await cast()
    await shared(A, readOnly, ['meds'])
    await api.get(readOnly, `/members/${A.userId}/medications`).expect(200)
    const gs = (await api.get(A, '/me/grants').expect(200)).body.items as { id: string; granteeUserId: string | null }[]
    for (const g of gs.filter((x) => x.granteeUserId === readOnly.userId)) await api.del(A, `/me/grants/${g.id}`).expect(204)
    expect((await api.get(readOnly, `/members/${A.userId}/medications`)).status).toBe(403)
    await shared(A, readOnly, ['meds'])
    await api.get(readOnly, `/members/${A.userId}/medications`).expect(200)
    await api.put(A, '/me/consents/family_sharing', { granted: false, textVersion: '0' }).expect(200)
    expect((await api.get(readOnly, `/members/${A.userId}/medications`)).status).toBe(403)
    await shared(A, readOnly, ['meds'])
    for (const status of ['suspended', 'deletion_pending']) {
      await migrator.user.update({ where: { id: A.userId }, data: { status } })
      expect((await api.get(readOnly, `/members/${A.userId}/medications`)).status).toBe(404)
    }
    await migrator.user.update({ where: { id: A.userId }, data: { status: 'active' } })
  })

  it('a dose id or medication id of someone else is indistinguishable from a missing one', async () => {
    const { stranger, d, m } = await cast()
    const a = await patchDose(stranger, d[0]?.id, { status: 'taken' })
    const b = await patchDose(stranger, randomUUID(), { status: 'taken' })
    expect(a.status).toBe(404)
    expect(b.status).toBe(404)
    expect(a.body.code).toBe(b.body.code)
    expect((await patchMed(stranger, m.id, { name: 'x' })).status).toBe(404)
  })

  it('every dose change is audited with the status change and never with names', async () => {
    const A = await signUp('Bà An')
    const m = (await med(A, { name: 'Tên riêng tư', times: [hhmm(new Date(Date.now() + 4 * 3_600_000))] }).expect(201)).body
    const d = (await doses(A, wide())).filter((x) => x.medicationId === m.id)
    await makeDue(d[0]?.id, 10)
    expect((await patchDose(A, d[0]?.id, { status: 'taken' })).status).toBe(200)
    const log = await audits(A.userId, 'dose.recorded')
    expect(log).toHaveLength(1)
    expect(json(log[0])).not.toContain('Tên riêng tư')
    expect(JSON.stringify(log[0]?.details)).toContain('taken')
  })
})

describe('emergency medical card (screens 13, 13c)', () => {
  it('shows ACTIVE medications as entered; a non-owner needs the meds scope, an sos grant alone is not enough', async () => {
    const [A, sosOnly, sosAndMeds] = [await signUp('Bà An'), await signUp('Chỉ SOS'), await signUp('SOS và thuốc')]
    for (const u of [sosOnly, sosAndMeds]) await relate(u, A)
    await med(A, { name: 'Thuốc đang dùng', dose: '1 viên', times: ['08:00'] }).expect(201)
    const stopped = (await med(A, { name: 'Thuốc đã ngừng', dose: '2 viên', times: [] }).expect(201)).body
    expect((await patchMed(A, stopped.id, { active: false })).status).toBe(200)
    await shared(A, sosOnly, ['sos'])
    await shared(A, sosAndMeds, ['sos', 'meds'])
    expect((await api.get(A, '/members/me/medical-card').expect(200)).body).toMatchObject({ medications: [{ name: 'Thuốc đang dùng', dose: '1 viên' }], redacted: [] })
    const a = (await api.get(sosOnly, `/members/${A.userId}/medical-card`).expect(200)).body
    expect(a.medications).toEqual([])
    expect(a.redacted).toContain('meds')
    expect(JSON.stringify(a)).not.toContain('Thuốc đang dùng')
    const b = (await api.get(sosAndMeds, `/members/${A.userId}/medical-card`).expect(200)).body
    expect(b.medications).toEqual([{ name: 'Thuốc đang dùng', dose: '1 viên' }]) // the discontinued one is not listed
    expect(b.redacted).not.toContain('meds')
  })
})
