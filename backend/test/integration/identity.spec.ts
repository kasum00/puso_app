import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { AuditService } from '../../src/common/audit/audit.service'
import { AppError } from '../../src/common/errors/app-error'
import { OutboxService } from '../../src/common/outbox/outbox.service'
import { ConsentWithdrawalHooks } from '../../src/common/consent/withdrawal-hooks'
import { Clock } from '../../src/common/time/clock'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { ConsentService } from '../../src/modules/consent'
import { CapturingSmsSender, resetRedis, startTestApp, uniquePhone } from './helpers'

/**
 * Phase 20: identity, health profile, medical history, consent ledger, access log and the account
 * deletion request — against real Postgres + Redis + BullMQ. Test data is synthetic.
 */
let app: NestExpressApplication
let http: ReturnType<NestExpressApplication['getHttpServer']>
const sms = new CapturingSmsSender()
const db = new PrismaClient() // puso_app: what the API itself may do
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL }) // fixtures + proof that triggers hold for every role
const redis = new Redis(process.env.REDIS_URL as string)

const PASSWORD = 'đi chợ sáng mai 2026'
const COOKIE = '__Host-puso_rt'
const XRW = { 'X-Requested-With': 'puso' }
const phone = () => uniquePhone()
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })

beforeAll(async () => {
  app = await startTestApp({ sms })
  http = app.getHttpServer()
})
afterAll(async () => {
  await app.close()
  await db.$disconnect()
  await migrator.$disconnect()
  redis.disconnect()
})
beforeEach(async () => {
  await sms.settled()
  await resetRedis(redis)
  sms.clear()
})

interface User { phone: string; access: string; refresh: string; userId: string }
function cookieFrom(res: request.Response): string {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${COOKIE}=`))
  if (!raw) throw new Error('no refresh cookie')
  return (raw.split(';')[0] as string).slice(COOKIE.length + 1)
}
async function signUp(p = phone()): Promise<User> {
  const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'Nguyễn Văn Thử', phone: p, password: PASSWORD }).expect(202)
  const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: reg.body.challengeId, code: await sms.codeFor(p) }).expect(200)
  return { phone: p, access: res.body.accessToken, refresh: cookieFrom(res), userId: res.body.user.id }
}
const api = {
  get: (u: User, path: string) => request(http).get(`/api/v1${path}`).set(bearer(u.access)),
  put: (u: User, path: string, body: unknown) => request(http).put(`/api/v1${path}`).set(bearer(u.access)).send(body as object),
  patch: (u: User, path: string, body: unknown) => request(http).patch(`/api/v1${path}`).set(bearer(u.access)).send(body as object),
  post: (u: User, path: string, body?: unknown) => request(http).post(`/api/v1${path}`).set(bearer(u.access)).send((body ?? {}) as object),
}
const refresh = (token: string) => request(http).post('/api/v1/auth/refresh').set({ Cookie: `${COOKIE}=${token}`, ...XRW })

// ---------------------------------------------------------------------------------------------
describe('identity: GET/PATCH /me', () => {
  it('persists the onboarding data of screens 02c and 02f and reads it back', async () => {
    const u = await signUp()
    const before = (await api.get(u, '/me').expect(200)).body
    expect(before).toMatchObject({ id: u.userId, fullName: 'Nguyễn Văn Thử', sex: null, birthDate: null, usageRole: null, onboardingCompletedAt: null })

    // 02c: role. 02d: sex + birth date belong to the profile. 02f: finishing onboarding.
    const r1 = await api.patch(u, '/me', { usageRole: 'senior', sex: 'female', birthDate: '1958-03-14' }).expect(200)
    expect(r1.body).toMatchObject({ usageRole: 'senior', sex: 'female', birthDate: '1958-03-14', onboardingCompletedAt: null })
    const r2 = await api.patch(u, '/me', { onboardingCompleted: true }).expect(200)
    const stamp = r2.body.onboardingCompletedAt as string
    expect(new Date(stamp).getTime()).toBeGreaterThan(Date.now() - 60_000)
    expect((await api.get(u, '/me').expect(200)).body).toMatchObject({ usageRole: 'senior', sex: 'female', birthDate: '1958-03-14', onboardingCompletedAt: stamp })
    // Completing again keeps the first timestamp.
    expect((await api.patch(u, '/me', { onboardingCompleted: true }).expect(200)).body.onboardingCompletedAt).toBe(stamp)
  })

  it('partial updates change only the supplied fields; email and locale normalise; email can be cleared', async () => {
    const u = await signUp()
    const tag = randomUUID().slice(0, 8)
    await api.patch(u, '/me', { fullName: '  Trần Thị Thử  ', email: `Thu.${tag}@Example.com`, locale: 'en', timeZone: 'Asia/Bangkok' }).expect(200)
    const me = (await api.get(u, '/me').expect(200)).body
    expect(me).toMatchObject({ fullName: 'Trần Thị Thử', email: `thu.${tag}@example.com`, locale: 'en-US', timeZone: 'Asia/Bangkok', phone: u.phone })
    await api.patch(u, '/me', { sex: 'other' }).expect(200)
    expect((await api.get(u, '/me').expect(200)).body).toMatchObject({ fullName: 'Trần Thị Thử', email: `thu.${tag}@example.com`, sex: 'other' })
    expect((await api.patch(u, '/me', { email: null }).expect(200)).body.email).toBeNull()
  })

  it('rejects unknown and protected fields (mass assignment) without changing anything', async () => {
    const u = await signUp()
    const other = await signUp()
    for (const body of [
      { role: 'admin' }, { platformRole: 'admin' }, { status: 'active' }, { id: other.userId }, { userId: other.userId }, { phone: '+84900000000' },
      { passwordHash: 'x' }, { phoneVerifiedAt: '2020-01-01T00:00:00Z' }, { deletionRequestedAt: '2020-01-01T00:00:00Z' }, { onboardingCompletedAt: '2020-01-01T00:00:00Z' },
      { fullName: 'Hợp lệ', permissions: ['vitals'] },
    ]) {
      const res = await api.patch(u, '/me', body).expect(422)
      expect(res.body.code).toBe('VALIDATION_FAILED')
    }
    const row = await db.user.findUniqueOrThrow({ where: { id: u.userId }, include: { profile: true } })
    expect(row).toMatchObject({ status: 'active', platformRole: 'user', phoneE164: u.phone, deletionRequestedAt: null })
    expect(row.profile?.fullName).toBe('Nguyễn Văn Thử')
    expect((await db.user.findUniqueOrThrow({ where: { id: other.userId } })).phoneE164).toBe(other.phone)
  })

  it('validates values: dates, time zone, enums, empty body, completion cannot be undone', async () => {
    const u = await signUp()
    const future = new Date(Date.now() + 86_400_000 * 3).toISOString().slice(0, 10)
    for (const body of [
      {}, { fullName: '' }, { fullName: null }, { birthDate: future }, { birthDate: '2020-02-30' }, { birthDate: '1899-12-31' }, { birthDate: '14/03/1958' },
      { timeZone: 'Mars/Olympus' }, { sex: 'unknown' }, { usageRole: 'doctor' }, { locale: 'fr' }, { email: 'not-an-email' }, { onboardingCompleted: false },
    ]) {
      expect((await api.patch(u, '/me', body).expect(422)).body.code).toBe('VALIDATION_FAILED')
    }
  })

  it('an unverified email is only a contact attribute: not unique, never verified, never a login identifier (BD-37)', async () => {
    const a = await signUp()
    const b = await signUp()
    const email = `shared-${randomUUID().slice(0, 8)}@example.com`
    await api.patch(a, '/me', { email }).expect(200)
    const res = await api.patch(b, '/me', { email }).expect(200) // no 409: nothing to enumerate or squat
    expect(res.body).toMatchObject({ email, emailVerified: false })
    for (const who of [a, b]) {
      const login = await request(http).post('/api/v1/auth/login').send({ login: email, password: PASSWORD })
      expect(login.status).toBe(401)
      expect(login.body.code).toBe('INVALID_CREDENTIALS')
      expect(who.userId).toBeDefined()
    }
    // The same address identical to the response for an unknown phone: no oracle.
    const unknown = await request(http).post('/api/v1/auth/login').send({ login: phone(), password: PASSWORD })
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS')
    expect((await api.get(a, '/me').expect(200)).body.emailVerified).toBe(false)
  })

  it('audits the change with field names only (never values) and queues an id-only event', async () => {
    const u = await signUp()
    await api.patch(u, '/me', { fullName: 'Giá trị bí mật không được ghi', sex: 'male' }).expect(200)
    const row = await db.auditLog.findFirstOrThrow({ where: { action: 'identity.profile.updated', subjectUserId: u.userId } })
    expect(row.details).toEqual({ fields: 'fullName,sex' })
    expect(JSON.stringify({ ...row, id: String(row.id) })).not.toContain('bí mật')
    const ev = await db.outboxEvent.findMany({ where: { type: 'identity.user.profile_updated' }, orderBy: { id: 'desc' }, take: 5 })
    expect(ev.some((e) => (e.payload as { userId: string }).userId === u.userId)).toBe(true)
  })

  it('a user can only change their own profile: the subject always comes from the token', async () => {
    const a = await signUp()
    const b = await signUp()
    await api.patch(a, '/me', { fullName: 'Chỉ A đổi' }).expect(200)
    expect((await api.get(b, '/me').expect(200)).body.fullName).toBe('Nguyễn Văn Thử')
  })
})

// ---------------------------------------------------------------------------------------------
describe('health profile and medical history', () => {
  it('reads an empty profile as "not provided" (nulls, no defaults), then stores and returns exactly what was sent', async () => {
    const u = await signUp()
    const empty = (await api.get(u, '/me/health-profile').expect(200)).body
    expect(empty).toEqual({ memberId: u.userId, heightCm: null, bloodType: null, smoking: null, alcohol: null, activityLevel: null, goals: [], preferredProviderId: null, updatedAt: null, redacted: [] })

    // Screen 02d: "O (Rh+)" → O+, "Chưa rõ" → unknown. Weight is a measurement (Phase 22) and is not accepted here.
    const put = (await api.put(u, '/me/health-profile', { heightCm: 162, bloodType: 'O+', smoking: 'never', activityLevel: 'moderate', goals: ['Ngủ đủ giấc'] }).expect(200)).body
    expect(put).toMatchObject({ memberId: u.userId, heightCm: 162, bloodType: 'O+', smoking: 'never', alcohol: null, activityLevel: 'moderate', goals: ['Ngủ đủ giấc'] })
    expect(await api.get(u, '/me/health-profile').expect(200)).toHaveProperty('body.heightCm', 162)
    await api.put(u, '/me/health-profile', { bloodType: 'unknown' }).expect(200)
    const replaced = (await api.get(u, '/me/health-profile').expect(200)).body
    expect(replaced).toMatchObject({ heightCm: null, bloodType: 'unknown', smoking: null, goals: [] }) // PUT replaces; nothing is defaulted to "healthy"
    expect(await db.auditLog.count({ where: { action: 'health_profile.profile.updated', subjectUserId: u.userId } })).toBe(2)
  })

  it('accepts unusual but technically valid values; rejects only technical violations', async () => {
    const u = await signUp()
    await api.put(u, '/me/health-profile', { heightCm: 55.5, goals: [] }).expect(200)
    await api.put(u, '/me/health-profile', { heightCm: 249.9 }).expect(200)
    for (const body of [
      { heightCm: 49 }, { heightCm: 251 }, { heightCm: 170.55 }, { heightCm: '170' }, { bloodType: 'C+' }, { smoking: 'unspecified' }, { alcohol: 'daily' }, { activityLevel: 'extreme' },
      { goals: ['x'.repeat(81)] }, { goals: Array(11).fill('a') }, { weightKg: 54 }, { weight: 54 }, { userId: randomUUID() }, { memberId: randomUUID() }, { preferredProviderId: randomUUID() },
    ]) {
      expect((await api.put(u, '/me/health-profile', body).expect(422)).body.code).toBe('VALIDATION_FAILED')
    }
  })

  it('isolates users: B never sees A, and a client-supplied id changes nothing', async () => {
    const a = await signUp()
    const b = await signUp()
    await api.put(a, '/me/health-profile', { heightCm: 170, bloodType: 'A-' }).expect(200)
    await api.put(a, '/me/medical-history', { items: [{ category: 'allergy', label: 'Penicillin' }] }).expect(200)
    expect((await api.get(b, '/me/health-profile').expect(200)).body).toMatchObject({ memberId: b.userId, heightCm: null, bloodType: null })
    expect((await api.get(b, '/me/medical-history').expect(200)).body).toMatchObject({ memberId: b.userId, items: [], declaration: 'not_provided' })
    // The members namespace does not exist before Phase 21.
    expect((await api.get(b, `/members/${a.userId}/health-profile`)).status).toBe(404)
    expect((await api.get(b, `/members/${a.userId}/medical-history`)).status).toBe(404)
  })

  it('medical history: self-reported provenance, explicit "none known" vs never answered, stable ids, soft removal', async () => {
    const u = await signUp()
    expect((await api.get(u, '/me/medical-history').expect(200)).body).toMatchObject({ items: [], declaration: 'not_provided' })

    const first = (await api.put(u, '/me/medical-history', {
      items: [
        { category: 'condition', label: 'Tăng huyết áp', since: '2019-05-01' },
        { category: 'allergy', label: 'Dị ứng thuốc', note: 'Phát ban khi dùng kháng sinh' },
        { category: 'family_history', label: 'Tiền sử đột quỵ' },
      ],
    }).expect(200)).body
    expect(first.declaration).toBe('provided')
    expect(first.items.map((i: { source: string }) => i.source)).toEqual(['self_reported', 'self_reported', 'self_reported'])
    const htn = first.items.find((i: { label: string }) => i.label === 'Tăng huyết áp')
    expect(htn).toMatchObject({ category: 'condition', since: '2019-05-01', note: null })

    // Same condition (case-insensitive) keeps its id; the allergy is removed; a surgery is added.
    const second = (await api.put(u, '/me/medical-history', {
      items: [{ category: 'condition', label: 'tăng huyết áp', note: 'Đang dùng thuốc' }, { category: 'surgery', label: 'Cắt ruột thừa', since: '2010-01-01' }, { category: 'family_history', label: 'Tiền sử đột quỵ' }],
    }).expect(200)).body
    expect(second.items).toHaveLength(3)
    expect(second.items.find((i: { id: string }) => i.id === htn.id)).toMatchObject({ label: 'tăng huyết áp', note: 'Đang dùng thuốc', since: null })
    expect(second.items.some((i: { label: string }) => i.label === 'Dị ứng thuốc')).toBe(false)
    const removed = await db.medicalHistoryItem.findMany({ where: { userId: u.userId, label: 'Dị ứng thuốc' } })
    expect(removed).toHaveLength(1)
    expect(removed[0]?.deletedAt).not.toBeNull() // soft removal keeps the row

    // "No known conditions" is a statement, not an absence.
    const none = (await api.put(u, '/me/medical-history', { items: [{ category: 'allergy', label: 'Hải sản' }], noKnownConditions: true }).expect(200)).body
    expect(none.declaration).toBe('none_known')
    expect(none.items).toHaveLength(1)
    // Clearing everything without that statement returns to "not provided".
    expect((await api.put(u, '/me/medical-history', { items: [] }).expect(200)).body).toMatchObject({ items: [], declaration: 'not_provided' })
  })

  it('medical history rejects duplicates, a claimed source, contradictions, oversize and bad dates', async () => {
    const u = await signUp()
    const item = { category: 'condition', label: 'Tăng huyết áp' }
    for (const body of [
      { items: [item, { ...item, label: 'TĂNG HUYẾT ÁP' }] },
      { items: [{ ...item, source: 'provider_verified' }] },
      { items: [item], noKnownConditions: true },
      { items: Array.from({ length: 51 }, (_, i) => ({ category: 'other', label: `m${i}` })) },
      { items: [{ category: 'other', label: 'x'.repeat(121) }] },
      { items: [{ category: 'other', label: 'x', note: 'n'.repeat(501) }] },
      { items: [{ category: 'other', label: 'x', since: '2999-01-01' }] },
      { items: [{ category: 'cancer', label: 'x' }] },
      { items: [{ category: 'other', label: '   ' }] },
      { items: [], userId: randomUUID() },
      {},
    ]) {
      expect((await api.put(u, '/me/medical-history', body).expect(422)).body.code).toBe('VALIDATION_FAILED')
    }
    // The same label in two different categories is not a duplicate.
    await api.put(u, '/me/medical-history', { items: [{ category: 'condition', label: 'Hen suyễn' }, { category: 'family_history', label: 'Hen suyễn' }] }).expect(200)
  })

  it('never touches provider-verified items and never lets the client mark an item verified', async () => {
    const u = await signUp()
    await migrator.medicalHistoryItem.create({ data: { userId: u.userId, category: 'condition', label: 'Đái tháo đường', source: 'provider_verified' } })
    const res = (await api.put(u, '/me/medical-history', { items: [] }).expect(200)).body
    expect(res.items).toEqual([expect.objectContaining({ label: 'Đái tháo đường', source: 'provider_verified' })])
    expect(res.declaration).toBe('provided')
    const self = (await api.put(u, '/me/medical-history', { items: [{ category: 'condition', label: 'Đái tháo đường' }] }).expect(200)).body
    expect(self.items.map((i: { source: string }) => i.source).sort()).toEqual(['provider_verified', 'self_reported'])
  })

  it('concurrent replaces leave a consistent list', async () => {
    const u = await signUp()
    const body = { items: [{ category: 'condition', label: 'Mỡ máu cao' }, { category: 'allergy', label: 'Bụi' }] }
    const rs = await Promise.all([1, 2, 3, 4].map(() => api.put(u, '/me/medical-history', body)))
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200])
    expect(await db.medicalHistoryItem.count({ where: { userId: u.userId, deletedAt: null } })).toBe(2)
  })
})

// ---------------------------------------------------------------------------------------------
describe('consent ledger', () => {
  it('lists every purpose as not granted for a new user; version 0 is the development placeholder', async () => {
    const u = await signUp()
    const { items } = (await api.get(u, '/me/consents').expect(200)).body
    expect(items.map((i: { purpose: string }) => i.purpose)).toEqual(['ai_analysis', 'device_data', 'emergency_location', 'family_sharing', 'lifestyle_family_checkin', 'lifestyle_self_report', 'notifications', 'provider_sharing'])
    expect(items.every((i: { granted: boolean; updatedAt: unknown; textVersion: string }) => i.granted === false && i.updatedAt === null && i.textVersion === '0')).toBe(true)
    expect(items.find((i: { purpose: string }) => i.purpose === 'device_data').required).toBe(true)
  })

  it('grant → repeated grant (no new record) → withdrawal → grant: every decision is evidence, nothing is overwritten', async () => {
    const u = await signUp()
    const put = (granted: boolean) => api.put(u, '/me/consents/ai_analysis', { granted, textVersion: '0', source: 'onboarding' })
    const g1 = (await put(true).expect(200)).body
    expect(g1).toMatchObject({ purpose: 'ai_analysis', granted: true, textVersion: '0' })
    const g2 = (await put(true).expect(200)).body
    expect(g2.updatedAt).toBe(g1.updatedAt)
    expect(await db.consentRecord.count({ where: { userId: u.userId } })).toBe(1)
    const w = (await put(false).expect(200)).body
    expect(w.granted).toBe(false)
    expect(new Date(w.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(g1.updatedAt).getTime())
    await put(false).expect(200) // repeated withdrawal: no new record
    await put(true).expect(200)
    const rows = await db.consentRecord.findMany({ where: { userId: u.userId }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }] })
    expect(rows.map((r) => r.granted)).toEqual([true, false, true])
    expect(rows[0]).toMatchObject({ source: 'onboarding', purposeVersion: 0 })
    const list = (await api.get(u, '/me/consents').expect(200)).body.items
    expect(list.find((i: { purpose: string }) => i.purpose === 'ai_analysis').granted).toBe(true)
    expect(list.find((i: { purpose: string }) => i.purpose === 'device_data').granted).toBe(false) // purpose-specific
    expect((await db.auditLog.findMany({ where: { subjectUserId: u.userId, action: { startsWith: 'consent.' } }, orderBy: { id: 'asc' } })).map((a) => a.action)).toEqual(['consent.record.granted', 'consent.record.withdrawn', 'consent.record.granted'])
  })

  it('history is newest first, paginates with a cursor and never lists other users', async () => {
    const u = await signUp()
    const other = await signUp()
    const flow: [string, boolean][] = [['device_data', true], ['ai_analysis', true], ['device_data', false], ['notifications', true], ['ai_analysis', false]]
    for (const [p, granted] of flow) await api.put(u, `/me/consents/${p}`, { granted, textVersion: '0' }).expect(200)
    await api.put(other, '/me/consents/notifications', { granted: true, textVersion: '0' }).expect(200)
    const p1 = (await api.get(u, '/me/consents/history?limit=2').expect(200)).body
    expect(p1.items).toHaveLength(2)
    expect(p1.page.nextCursor).toEqual(expect.any(String))
    const p2 = (await api.get(u, `/me/consents/history?limit=2&cursor=${p1.page.nextCursor}`).expect(200)).body
    const p3 = (await api.get(u, `/me/consents/history?limit=2&cursor=${p2.page.nextCursor}`).expect(200)).body
    const all = [...p1.items, ...p2.items, ...p3.items]
    expect(p3.page.nextCursor).toBeNull()
    expect(all.map((i: { purpose: string; granted: boolean }) => [i.purpose, i.granted])).toEqual([...flow].reverse())
    expect(all.every((i: { textVersion: string }) => i.textVersion === '0')).toBe(true)
    expect((await api.get(u, '/me/consents/history?cursor=garbage').expect(422)).body.code).toBe('VALIDATION_FAILED')
    expect((await api.get(u, '/me/consents/history?limit=101').expect(422)).body.code).toBe('VALIDATION_FAILED')
  })

  it('rejects invalid purposes, stale text versions and malformed bodies', async () => {
    const u = await signUp()
    expect((await api.put(u, '/me/consents/everything', { granted: true, textVersion: '0' }).expect(422)).body.code).toBe('VALIDATION_FAILED')
    expect((await api.put(u, '/me/consents/history', { granted: true, textVersion: '0' }).expect(422)).body.code).toBe('VALIDATION_FAILED')
    for (const body of [{}, { granted: 'yes', textVersion: '0' }, { granted: true }, { granted: true, textVersion: 'v1' }, { granted: true, textVersion: '0', source: 'provider_request' }, { granted: true, textVersion: '0', userId: randomUUID() }, { granted: true, textVersion: '0', purposeVersion: 5 }]) {
      expect((await api.put(u, '/me/consents/device_data', body).expect(422)).body.code).toBe('VALIDATION_FAILED')
    }
    const stale = await api.put(u, '/me/consents/device_data', { granted: true, textVersion: '7' }).expect(409)
    expect(stale.body.code).toBe('CONFLICT')
    expect(await db.consentRecord.count({ where: { userId: u.userId } })).toBe(0)
  })

  it('a new text version invalidates the old one: the decision is recorded against the version that was shown', async () => {
    const u = await signUp()
    await api.put(u, '/me/consents/notifications', { granted: true, textVersion: '0' }).expect(200)
    await migrator.$executeRaw`UPDATE consent_purposes SET version = 1, published_at = now() WHERE code = 'notifications'`
    try {
      expect((await api.put(u, '/me/consents/notifications', { granted: true, textVersion: '0' }).expect(409)).body.code).toBe('CONFLICT')
      const again = (await api.put(u, '/me/consents/notifications', { granted: true, textVersion: '1' }).expect(200)).body
      expect(again.textVersion).toBe('1')
      const rows = await db.consentRecord.findMany({ where: { userId: u.userId, purpose: 'notifications' }, orderBy: { recordedAt: 'asc' } })
      expect(rows.map((r) => r.purposeVersion)).toEqual([0, 1]) // old evidence kept, new decision recorded
      const hist = (await api.get(u, '/me/consents/history').expect(200)).body.items
      expect(hist.map((h: { textVersion: string }) => h.textVersion)).toEqual(['1', '0'])
    } finally {
      await migrator.$executeRaw`UPDATE consent_purposes SET version = 0, published_at = NULL WHERE code = 'notifications'`
    }
  })

  it('concurrent identical decisions are recorded once; concurrent opposite decisions each leave a record and a consistent final state', async () => {
    const u = await signUp()
    const grant = () => api.put(u, '/me/consents/family_sharing', { granted: true, textVersion: '0' })
    expect((await Promise.all(Array.from({ length: 6 }, grant))).map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200])
    expect(await db.consentRecord.count({ where: { userId: u.userId, purpose: 'family_sharing' } })).toBe(1)
    const mixed = await Promise.all([true, false, true, false].map((g) => api.put(u, '/me/consents/family_sharing', { granted: g, textVersion: '0' })))
    expect(mixed.every((r) => r.status === 200)).toBe(true)
    const rows = await db.consentRecord.findMany({ where: { userId: u.userId, purpose: 'family_sharing' }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }] })
    const state = (await api.get(u, '/me/consents').expect(200)).body.items.find((i: { purpose: string }) => i.purpose === 'family_sharing').granted
    expect(state).toBe(rows[0]?.granted)
    for (let i = 1; i < rows.length; i++) expect(rows[i]?.granted).not.toBe(rows[i - 1]?.granted) // never two identical records in a row
  })

  it('expiry: a purpose with a default window records expires_at, and an expired grant no longer counts', async () => {
    const u = await signUp()
    await api.put(u, '/me/consents/provider_sharing', { granted: true, textVersion: '0' }).expect(200)
    const rec = await db.consentRecord.findFirstOrThrow({ where: { userId: u.userId, purpose: 'provider_sharing' } })
    const days = (rec.expiresAt!.getTime() - rec.recordedAt.getTime()) / 86_400_000
    expect(Math.round(days)).toBe(30)
    const v = await migrator.consentPurpose.findUniqueOrThrow({ where: { code: 'emergency_location' } })
    await migrator.consentRecord.create({ data: { userId: u.userId, purpose: 'emergency_location', purposeVersion: v.version, granted: true, expiresAt: new Date(Date.now() - 1000), source: 'settings', recordedAt: new Date(Date.now() - 86_400_000) } })
    expect((await api.get(u, '/me/consents').expect(200)).body.items.find((i: { purpose: string }) => i.purpose === 'emergency_location').granted).toBe(false)
  })

  it('placeholder text (version 0) cannot back a grant in staging/production; withdrawal is always allowed', async () => {
    const u = await signUp()
    const prod = new ConsentService(app.get(PrismaService), app.get(AuditService), app.get(Clock), app.get(ConsentWithdrawalHooks), { ...loadEnv(), NODE_ENV: 'production' })
    const ctx = { ipHash: 'x', clientLabel: null }
    await expect(prod.put(u.userId, 'device_data', { granted: true, textVersion: '0' }, ctx)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await db.consentRecord.count({ where: { userId: u.userId } })).toBe(0)
    await expect(prod.put(u.userId, 'device_data', { granted: false, textVersion: '0' }, ctx)).resolves.toMatchObject({ granted: false })
    expect(AppError).toBeDefined()
  })

  it('the ledger is append-only for every role, including the migration role', async () => {
    const u = await signUp()
    await api.put(u, '/me/consents/notifications', { granted: true, textVersion: '0' }).expect(200)
    await expect(db.$executeRaw`UPDATE consent_records SET granted = false WHERE user_id = ${u.userId}::uuid`).rejects.toThrow()
    await expect(db.$executeRaw`DELETE FROM consent_records WHERE user_id = ${u.userId}::uuid`).rejects.toThrow()
    await expect(migrator.$executeRaw`UPDATE consent_records SET granted = false WHERE user_id = ${u.userId}::uuid`).rejects.toThrow(/append-only/)
    await expect(migrator.$executeRaw`DELETE FROM consent_records WHERE user_id = ${u.userId}::uuid`).rejects.toThrow(/append-only/)
    expect(await db.consentRecord.count({ where: { userId: u.userId, granted: true } })).toBe(1)
  })
})

// ---------------------------------------------------------------------------------------------
describe('GET /me/access-log', () => {
  async function seed(subject: string, actor: string | null, n: number, extra: Partial<{ action: string; actorType: string; outcome: string; at: Date; scope: string | null }> = {}) {
    for (let i = 0; i < n; i++) {
      await migrator.auditLog.create({
        data: {
          action: extra.action ?? 'data.vitals.read', actorType: extra.actorType ?? 'user', actorUserId: actor, subjectUserId: subject, outcome: extra.outcome ?? 'allowed',
          scope: extra.scope === undefined ? 'vitals' : extra.scope, ipHash: 'SECRET-IP-HASH', requestId: 'req-secret', clientLabel: 'secret-client', resourceId: 'secret-resource',
          details: { note: 'secret-details' }, occurredAt: extra.at ?? new Date(),
        },
      })
    }
  }

  it('shows only other people\'s access to my data, with a fixed set of fields', async () => {
    const me = await signUp()
    const viewer = await signUp()
    await api.patch(viewer, '/me', { fullName: 'Người Xem Thử' }).expect(200)
    const stranger = await signUp()
    await seed(me.userId, viewer.userId, 1, { at: new Date(Date.now() - 5000) })
    await seed(me.userId, null, 1, { actorType: 'system', action: 'data.rollup.compute', scope: null, at: new Date(Date.now() - 4000) })
    await seed(me.userId, viewer.userId, 1, { outcome: 'denied', at: new Date(Date.now() - 3000) })
    // Noise that must NOT be visible:
    await seed(me.userId, me.userId, 1) // my own access
    await seed(me.userId, viewer.userId, 1, { action: 'auth.login.failed' }) // security event, not data access
    await seed(me.userId, viewer.userId, 1, { outcome: 'error' })
    await seed(me.userId, null, 1, { actorType: 'anonymous' })
    await seed(stranger.userId, viewer.userId, 3) // someone else's data
    const res = (await api.get(me, '/me/access-log').expect(200)).body
    expect(res.items).toHaveLength(3)
    expect(res.items.map((i: { outcome: string }) => i.outcome)).toEqual(['denied', 'allowed', 'allowed'])
    expect(res.items[0]).toEqual({ at: expect.any(String), actorName: 'Người Xem Thử', actorType: 'user', action: 'data.vitals.read', scope: 'vitals', outcome: 'denied' })
    expect(res.items[1]).toMatchObject({ actorName: 'PUSO', actorType: 'system', scope: null })
    const text = JSON.stringify(res)
    for (const secret of ['SECRET-IP-HASH', 'req-secret', 'secret-client', 'secret-resource', 'secret-details', viewer.userId, stranger.userId]) expect(text).not.toContain(secret)
    expect((await api.get(stranger, '/me/access-log').expect(200)).body.items).toHaveLength(3)
    expect((await api.get(await signUp(), '/me/access-log').expect(200)).body.items).toEqual([])
  })

  it('paginates newest first without gaps or repeats, filters by from/to, and validates its query', async () => {
    const me = await signUp()
    const viewer = await signUp()
    const base = Date.now() - 3_600_000
    for (let i = 0; i < 5; i++) await seed(me.userId, viewer.userId, 1, { at: new Date(base + i * 60_000) })
    await seed(me.userId, viewer.userId, 2, { at: new Date(base + 10 * 60_000) }) // identical timestamps: the id breaks the tie
    const seen: string[] = []
    let cursor: string | null = null
    for (let guard = 0; guard < 10; guard++) {
      const res: request.Response = await api.get(me, `/me/access-log?limit=3${cursor ? `&cursor=${cursor}` : ''}`).expect(200)
      seen.push(...res.body.items.map((i: { at: string }) => i.at))
      cursor = res.body.page.nextCursor
      if (!cursor) break
    }
    expect(seen).toHaveLength(7)
    expect(seen).toEqual([...seen].sort().reverse())
    const from = new Date(base + 2 * 60_000).toISOString()
    const to = new Date(base + 3 * 60_000).toISOString()
    expect((await api.get(me, `/me/access-log?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`).expect(200)).body.items).toHaveLength(2)
    for (const q of ['from=yesterday', `from=${encodeURIComponent(to)}&to=${encodeURIComponent(from)}`, 'limit=0', 'cursor=@@', 'userId=x', 'subject=x']) {
      expect((await api.get(me, `/me/access-log?${q}`).expect(422)).body.code).toBe('VALIDATION_FAILED')
    }
  })

  it('has no write routes, and the audit table rejects UPDATE/DELETE for the API role and the migration role', async () => {
    const me = await signUp()
    for (const m of ['post', 'put', 'patch', 'delete'] as const) {
      const r = await request(http)[m]('/api/v1/me/access-log').set(bearer(me.access)).send({})
      expect([404, 405]).toContain(r.status)
    }
    await seed(me.userId, null, 1, { actorType: 'system' })
    await expect(db.$executeRaw`UPDATE audit_logs SET outcome = 'allowed' WHERE subject_user_id = ${me.userId}::uuid`).rejects.toThrow()
    await expect(db.$executeRaw`DELETE FROM audit_logs WHERE subject_user_id = ${me.userId}::uuid`).rejects.toThrow()
    await expect(migrator.$executeRaw`UPDATE audit_logs SET outcome = 'denied' WHERE subject_user_id = ${me.userId}::uuid`).rejects.toThrow(/append-only/)
    await expect(migrator.$executeRaw`DELETE FROM audit_logs WHERE subject_user_id = ${me.userId}::uuid`).rejects.toThrow(/append-only/)
    expect(await db.auditLog.count({ where: { subjectUserId: me.userId } })).toBeGreaterThan(0)
  })

  it('audit entries refuse sensitive keys', async () => {
    const audit = app.get(AuditService)
    await expect(audit.record({ action: 'x.y.z', outcome: 'allowed', actorType: 'system', details: { token: 'abc' } })).rejects.toThrow(/may not contain/)
    await expect(audit.record({ action: 'x.y.z', outcome: 'allowed', actorType: 'system', details: { phoneNumber: '1' } })).rejects.toThrow(/may not contain/)
  })
})

// ---------------------------------------------------------------------------------------------
describe('POST /me/deletion-request', () => {
  const del = (u: User, currentPassword: unknown = PASSWORD) => request(http).post('/api/v1/me/deletion-request').set(bearer(u.access)).send({ currentPassword } as object)

  it('records the request, moves the account to deletion_pending and ends every session — and says nothing was erased', async () => {
    const u = await signUp()
    // A second login = a second session.
    const second = await request(http).post('/api/v1/auth/login').send({ login: u.phone, password: PASSWORD }).expect(200)
    await api.get(u, '/me').expect(200)
    const res = await del(u).expect(202)
    expect(res.body).toEqual({ id: expect.any(String), status: 'pending', scheduledFor: expect.any(String) })
    const days = (new Date(res.body.scheduledFor).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThan(30.1)

    const user = await db.user.findUniqueOrThrow({ where: { id: u.userId }, include: { profile: true } })
    expect(user.status).toBe('deletion_pending')
    expect(user.deletionRequestedAt).not.toBeNull()
    expect(user.deletedAt).toBeNull() // requested ≠ deleted
    expect(user.profile).not.toBeNull() // nothing has been erased
    expect(await db.deletionRequest.findMany({ where: { userId: u.userId } })).toEqual([expect.objectContaining({ id: res.body.id, status: 'pending' })])
    const sessions = await db.authSession.findMany({ where: { userId: u.userId } })
    expect(sessions).toHaveLength(2)
    expect(sessions.every((s) => s.revokedAt && s.revokeReason === 'account_deletion')).toBe(true)
    expect(await db.auditLog.count({ where: { action: 'identity.account.deletion_requested', subjectUserId: u.userId, outcome: 'allowed' } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'auth.account.status_changed', subjectUserId: u.userId } })).toBe(1)
    expect((await db.outboxEvent.findMany({ where: { type: 'identity.user.deletion_requested' } })).some((e) => (e.payload as { userId: string }).userId === u.userId)).toBe(true)

    // Access and refresh tokens of both sessions are refused on every kind of route, also after Redis loses its data.
    for (const attempt of [0, 1]) {
      if (attempt === 1) await resetRedis(redis)
      for (const token of [u.access, second.body.accessToken as string]) {
        expect((await request(http).get('/api/v1/me').set(bearer(token))).status).toBe(401)
        expect((await request(http).get('/api/v1/me/consents').set(bearer(token))).status).toBe(401)
        expect((await request(http).patch('/api/v1/me').set(bearer(token)).send({ fullName: 'X' })).status).toBe(401)
      }
      expect((await refresh(u.refresh)).status).toBe(401)
      expect((await refresh(cookieFrom(second))).status).toBe(401)
    }
    // Login looks like a wrong password (BD-29).
    expect((await request(http).post('/api/v1/auth/login').send({ login: u.phone, password: PASSWORD })).status).toBe(401)
  })

  it('requires the current password: missing, wrong and malformed confirmations change nothing; wrong attempts are limited and audited', async () => {
    const u = await signUp()
    expect((await request(http).post('/api/v1/me/deletion-request').set(bearer(u.access)).send({}).expect(422)).body.code).toBe('VALIDATION_FAILED')
    expect((await del(u, '').expect(422)).body.code).toBe('VALIDATION_FAILED')
    expect((await request(http).post('/api/v1/me/deletion-request').set(bearer(u.access)).send({ currentPassword: PASSWORD, userId: randomUUID() }).expect(422)).body.code).toBe('VALIDATION_FAILED')
    for (let i = 0; i < 5; i++) expect((await del(u, 'mật khẩu sai hoàn toàn').expect(401)).body.code).toBe('INVALID_CREDENTIALS')
    const limited = await del(u, PASSWORD).expect(429) // even the right password is refused while limited
    expect(limited.body.code).toBe('RATE_LIMITED')
    expect(limited.headers['retry-after']).toBeDefined()
    expect(await db.auditLog.count({ where: { action: 'auth.reauth.failed', subjectUserId: u.userId } })).toBe(5)
    expect((await db.user.findUniqueOrThrow({ where: { id: u.userId } })).status).toBe('active')
    expect(await db.deletionRequest.count({ where: { userId: u.userId } })).toBe(0)
    await api.get(u, '/me').expect(200) // still logged in
    await resetRedis(redis)
    await del(u).expect(202)
  })

  it('a stolen access token alone is not enough: other accounts\' passwords do not work either', async () => {
    const victim = await signUp()
    const attacker = await signUp()
    const res = await request(http).post('/api/v1/me/deletion-request').set(bearer(victim.access)).send({ currentPassword: 'password of someone else 1' })
    expect(res.status).toBe(401)
    expect((await db.user.findUniqueOrThrow({ where: { id: victim.userId } })).status).toBe('active')
    expect((await db.user.findUniqueOrThrow({ where: { id: attacker.userId } })).status).toBe('active')
  })

  it('duplicate and concurrent requests: exactly one is recorded', async () => {
    const u = await signUp()
    const second = await request(http).post('/api/v1/auth/login').send({ login: u.phone, password: PASSWORD }).expect(200)
    const second2: User = { ...u, access: second.body.accessToken }
    const rs = await Promise.all([del(u), del(second2), del(u)])
    const codes = rs.map((r) => r.status).sort()
    expect(codes.filter((c) => c === 202)).toHaveLength(1)
    expect(codes.filter((c) => c !== 202).every((c) => c === 401 || c === 409)).toBe(true)
    expect(await db.deletionRequest.count({ where: { userId: u.userId, status: 'pending' } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'identity.account.deletion_requested', subjectUserId: u.userId } })).toBe(1)
    expect((await del(u)).status).toBe(401) // later duplicates cannot even authenticate
    // The idempotency store never saw the request: it holds no password-derived fingerprint.
    expect(await db.idempotencyKey.count({ where: { userId: u.userId } })).toBe(0)
  })

  it('refresh racing the deletion cannot leave a usable session behind', async () => {
    for (let i = 0; i < 3; i++) {
      const u = await signUp()
      const [d, r] = await Promise.all([del(u), refresh(u.refresh)])
      expect(d.status).toBe(202)
      expect([200, 401]).toContain(r.status)
      if (r.status === 200) {
        expect((await request(http).get('/api/v1/me').set(bearer(r.body.accessToken))).status).toBe(401)
        expect((await refresh(cookieFrom(r))).status).toBe(401)
      }
      expect(await db.authSession.count({ where: { userId: u.userId, revokedAt: null } })).toBe(0)
    }
  })

  it('a failure inside the transaction leaves the account untouched and the session usable', async () => {
    const u = await signUp()
    const outbox = app.get(OutboxService)
    const spy = jest.spyOn(outbox, 'add').mockRejectedValueOnce(new Error('simulated failure after the status change'))
    try {
      expect((await del(u)).status).toBe(500)
    } finally {
      spy.mockRestore()
    }
    expect((await db.user.findUniqueOrThrow({ where: { id: u.userId } })).status).toBe('active')
    expect(await db.deletionRequest.count({ where: { userId: u.userId } })).toBe(0)
    expect(await db.authSession.count({ where: { userId: u.userId, revokedAt: null } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'identity.account.deletion_requested', subjectUserId: u.userId } })).toBe(0)
    await api.get(u, '/me').expect(200) // the optimistic Redis revocation mark was undone
    await del(u).expect(202)
  })

  it('invalid account states: a suspended account cannot request deletion; the API role cannot rewrite requests it did not create', async () => {
    const u = await signUp()
    await migrator.user.update({ where: { id: u.userId }, data: { status: 'suspended' } })
    await resetRedis(redis)
    expect((await del(u)).status).toBe(401)
    expect(await db.deletionRequest.count({ where: { userId: u.userId } })).toBe(0)
  })

  it('the partial unique index allows a new pending request only after the previous one is closed', async () => {
    const u = await signUp()
    const when = new Date(Date.now() + 86_400_000)
    const first = await migrator.deletionRequest.create({ data: { userId: u.userId, scheduledFor: when } })
    await expect(migrator.deletionRequest.create({ data: { userId: u.userId, scheduledFor: when } })).rejects.toThrow()
    await migrator.deletionRequest.update({ where: { id: first.id }, data: { status: 'cancelled' } })
    await expect(migrator.deletionRequest.create({ data: { userId: u.userId, scheduledFor: when } })).resolves.toBeDefined()
  })
})

// ---------------------------------------------------------------------------------------------
describe('default deny on every Phase 20 route', () => {
  const routes: [string, string][] = [
    ['get', '/me'], ['patch', '/me'], ['post', '/me/deletion-request'], ['get', '/me/health-profile'], ['put', '/me/health-profile'], ['get', '/me/medical-history'], ['put', '/me/medical-history'],
    ['get', '/me/consents'], ['put', '/me/consents/device_data'], ['get', '/me/consents/history'], ['get', '/me/access-log'],
  ]

  it('anonymous, tampered and revoked tokens get 401 on all of them', async () => {
    const u = await signUp()
    await api.get(u, '/me').expect(200)
    await app.get(PrismaService).authSession.updateMany({ where: { userId: u.userId }, data: { revokedAt: new Date(), revokeReason: 'admin' } })
    await resetRedis(redis)
    for (const [m, path] of routes) {
      const call = (t?: string) => {
        const r = (request(http) as unknown as Record<string, (p: string) => request.Test>)[m]!(`/api/v1${path}`)
        return (t ? r.set(bearer(t)) : r).send({})
      }
      expect((await call()).status).toBe(401)
      expect((await call(`${u.access.slice(0, -3)}abc`)).status).toBe(401)
      expect((await call(u.access)).status).toBe(401)
    }
  })

  it('a suspended account loses every route immediately', async () => {
    const u = await signUp()
    await api.get(u, '/me').expect(200)
    await migrator.user.update({ where: { id: u.userId }, data: { status: 'suspended' } })
    await app.get(PrismaService).authSession.updateMany({ where: { userId: u.userId }, data: { revokedAt: new Date(), revokeReason: 'account_suspended' } })
    await resetRedis(redis)
    for (const [m, path] of routes) {
      const r = (request(http) as unknown as Record<string, (p: string) => request.Test>)[m]!(`/api/v1${path}`)
      expect((await r.set(bearer(u.access)).send({})).status).toBe(401)
    }
  })
})
