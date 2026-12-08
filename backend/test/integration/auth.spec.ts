import { randomInt } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { AccessTokenService } from '../../src/common/auth/jwt'
import { sha256Hex } from '../../src/common/crypto/hashing'
import { PasswordHasher } from '../../src/modules/auth/password'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 19 security tests against real Postgres + Redis (SECURITY_ARCHITECTURE §1–2).
 * Every test uses fresh random phone numbers; Redis DB 15 is flushed so rate limits start empty.
 */
let app: NestExpressApplication
let http: ReturnType<NestExpressApplication['getHttpServer']>
const sms = new CapturingSmsSender()
const db = new PrismaClient()
const redis = new Redis(process.env.REDIS_URL as string)

const PASSWORD = 'đi chợ sáng mai 2026'
const NEW_PASSWORD = 'mùa thu lá vàng rơi'
const COOKIE = '__Host-puso_rt'
const XRW = { 'X-Requested-With': 'puso' }

const phone = () => `+849${String(randomInt(0, 100_000_000)).padStart(8, '0')}`

beforeAll(async () => {
  app = await startTestApp({ sms, env: { REFRESH_GRACE_SECONDS: 0 } })
  http = app.getHttpServer()
})
afterAll(async () => {
  await app.close()
  await db.$disconnect()
  redis.disconnect()
})
beforeEach(async () => {
  await sms.settled()
  await resetRedis(redis)
  sms.clear()
})

function refreshCookieFrom(res: request.Response): string {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${COOKIE}=`))
  if (!raw) throw new Error('no refresh cookie')
  return (raw.split(';')[0] as string).slice(COOKIE.length + 1)
}
const withCookie = (token: string) => ({ Cookie: `${COOKIE}=${token}`, ...XRW })

async function register(p = phone(), password = PASSWORD) {
  const res = await request(http).post('/api/v1/auth/register').send({ fullName: 'Nguyễn Văn A', phone: p, password }).expect(202)
  return { phone: p, challengeId: res.body.challengeId as string, res }
}

/** Registers and verifies; returns tokens of the first session. */
async function signUp(p = phone()) {
  const { challengeId } = await register(p)
  const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code: await sms.codeFor(p) }).expect(200)
  return { phone: p, access: res.body.accessToken as string, refresh: refreshCookieFrom(res), userId: res.body.user.id as string, res }
}

async function login(login: string, password = PASSWORD) {
  return request(http).post('/api/v1/auth/login').send({ login, password })
}

async function loginOk(p: string, password = PASSWORD) {
  const res = await (await login(p, password))
  expect(res.status).toBe(200)
  return { access: res.body.accessToken as string, refresh: refreshCookieFrom(res) }
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })

describe('registration + OTP', () => {
  it('register → 202 challenge; code is stored only as an HMAC; SMS outcome is recorded honestly', async () => {
    const { phone: p, challengeId, res } = await register()
    expect(Object.keys(res.body).sort()).toEqual(['challengeId', 'expiresAt', 'resendAfter'])
    expect(res.headers['set-cookie']).toBeUndefined()
    const code = await sms.codeFor(p)
    expect(code).toMatch(/^\d{6}$/)
    const row = await db.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })
    expect(row.codeHash).not.toContain(code)
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/)
    expect(row.deliveryStatus).toBe('dev_logged') // the dev adapter delivered nothing — never "sent"
    expect(new Date(res.body.expiresAt).getTime() - row.createdAt.getTime()).toBe(5 * 60_000)
    const user = await db.user.findUniqueOrThrow({ where: { phoneE164: p } })
    expect(user.status).toBe('pending_verification')
    expect(user.passwordHash?.startsWith('$argon2id$')).toBe(true)
  })

  it('records a failed SMS as delivery_failed (not as sent) after the last retry, and still answers 202', async () => {
    sms.failNext = 3
    const { challengeId } = await register()
    await sms.settled()
    const row = await db.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })
    expect(row.deliveryStatus).toBe('delivery_failed')
    expect(sms.calls).toHaveLength(3)
    expect(sms.sent).toHaveLength(0)
  })

  it('verify → TokenResponse + __Host- refresh cookie with strict flags; account active; audited', async () => {
    const { res, userId, phone: p } = await signUp()
    expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 600, user: { id: userId, phone: p, fullName: 'Nguyễn Văn A' } })
    expect(res.body.user.passwordHash).toBeUndefined()
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0] as string
    expect(cookie).toMatch(new RegExp(`^${COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=\\d+; HttpOnly; Secure; SameSite=Strict$`))
    expect(Number(/Max-Age=(\d+)/.exec(cookie)?.[1])).toBeGreaterThan(30 * 86_400 - 10) // 30 days
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe('active')
    expect(await db.auditLog.count({ where: { action: 'auth.user.registered', subjectUserId: userId } })).toBe(1)
    // Refresh token stored only as SHA-256.
    expect(await db.refreshToken.count({ where: { tokenHash: sha256Hex(refreshCookieFrom(res)) } })).toBe(1)
  })

  it('a consumed challenge cannot be used again', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    const code = await sms.codeFor(p)
    await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code }).expect(200)
    const again = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code }).expect(400)
    expect(again.body.code).toBe('OTP_INVALID')
  })

  it('expired OTP → 410 OTP_EXPIRED', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    // Let delivery finish first: a challenge that expires before the worker runs is (correctly) never sent.
    const code = await sms.codeFor(p)
    await db.otpChallenge.update({ where: { id: challengeId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code }).expect(410)
    expect(res.body.code).toBe('OTP_EXPIRED')
  })

  it('5 wrong codes kill the challenge — even the right code is refused afterwards', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    const right = await sms.codeFor(p)
    const wrong = right === '000000' ? '111111' : '000000'
    const codes: string[] = []
    for (let i = 0; i < 5; i++) codes.push((await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code: wrong })).body.code)
    expect(codes).toEqual(['OTP_INVALID', 'OTP_INVALID', 'OTP_INVALID', 'OTP_INVALID', 'OTP_ATTEMPTS_EXCEEDED'])
    const last = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code: right }).expect(429)
    expect(last.body.code).toBe('OTP_ATTEMPTS_EXCEEDED')
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })).attempts).toBe(5)
    expect(await db.auditLog.count({ where: { action: 'auth.otp.attempts_exceeded', resourceId: challengeId } })).toBeGreaterThan(0)
  })

  it('concurrent guesses cannot exceed 5 counted attempts', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    const wrong = await sms.codeFor(p) === '000000' ? '111111' : '000000'
    await Promise.all(Array.from({ length: 12 }, () => request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code: wrong })))
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })).attempts).toBe(5)
  })

  it('resend: too soon → 429 with Retry-After; later → new challenge, old one retired', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    const soon = await request(http).post('/api/v1/auth/otp/resend').send({ challengeId }).expect(429)
    expect(soon.body.code).toBe('OTP_RESEND_TOO_SOON')
    expect(Number(soon.headers['retry-after'])).toBeGreaterThan(0)
    await db.otpChallenge.update({ where: { id: challengeId }, data: { createdAt: new Date(Date.now() - 61_000) } })
    const res = await request(http).post('/api/v1/auth/otp/resend').send({ challengeId }).expect(202)
    expect(res.body.challengeId).not.toBe(challengeId)
    const code = await sms.codeFor(p)
    await request(http).post('/api/v1/auth/otp/verify').send({ challengeId, code }).expect(400)
    await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: res.body.challengeId, code }).expect(200)
  })

  it('re-registering an unverified number retires the earlier challenge (no takeover via a stale code)', async () => {
    const p = phone()
    const first = await register(p)
    const firstCode = await sms.codeFor(p)
    await register(p, NEW_PASSWORD)
    const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: first.challengeId, code: firstCode }).expect(400)
    expect(res.body.code).toBe('OTP_INVALID')
  })

  it('OTP send limit: 3 per phone per 15 min → 429 RATE_LIMITED with Retry-After', async () => {
    const p = phone()
    for (let i = 0; i < 3; i++) await register(p)
    const res = await request(http).post('/api/v1/auth/register').send({ fullName: 'A', phone: p, password: PASSWORD }).expect(429)
    expect(res.body.code).toBe('RATE_LIMITED')
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('rejects unknown body fields and weak passwords with 422', async () => {
    const extra = await request(http).post('/api/v1/auth/register').send({ fullName: 'A', phone: phone(), password: PASSWORD, role: 'admin' }).expect(422)
    expect(extra.body.code).toBe('VALIDATION_FAILED')
    const weak = await request(http).post('/api/v1/auth/register').send({ fullName: 'A', phone: phone(), password: '12345678' }).expect(422)
    expect(weak.body.errors[0].path).toBe('password')
  })
})

describe('no account enumeration', () => {
  const strip = (r: request.Response) => ({ status: r.status, keys: Object.keys(r.body).sort(), cookie: r.headers['set-cookie'] ?? null, ct: r.headers['content-type'] })

  it('register: an existing number gets the same 202 shape; the SMS is a notice, never a code; the decoy cannot verify', async () => {
    const existing = await signUp()
    sms.clear()
    const a = await request(http).post('/api/v1/auth/register').send({ fullName: 'X', phone: existing.phone, password: PASSWORD })
    const b = await request(http).post('/api/v1/auth/register').send({ fullName: 'X', phone: phone(), password: PASSWORD })
    expect(strip(a)).toEqual(strip(b))
    await sms.settled()
    const notice = sms.sent.find((s) => s.phone === existing.phone)
    expect(notice?.message).toEqual({ kind: 'account_exists' })
    for (const code of ['000000', '123456']) {
      const v = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: a.body.challengeId, code })
      expect(v.body.code).toBe('OTP_INVALID')
    }
    // The existing account is untouched (password unchanged).
    await loginOk(existing.phone)
  })

  it('register: similar response time for new vs existing numbers', async () => {
    const existing = await signUp()
    const time = async (p: string) => {
      await resetRedis(redis)
      const t = process.hrtime.bigint()
      await request(http).post('/api/v1/auth/register').send({ fullName: 'X', phone: p, password: PASSWORD }).expect(202)
      return Number(process.hrtime.bigint() - t) / 1e6
    }
    const known: number[] = []
    const unknown: number[] = []
    for (let i = 0; i < 9; i++) {
      known.push(await time(existing.phone))
      unknown.push(await time(phone()))
    }
    // Minimum, not median: the fastest of N interleaved samples is the noise-floor estimate of the
    // fixed work (hashing); a loaded machine inflates single samples but cannot make work disappear.
    const ratio = Math.min(...known) / Math.min(...unknown)
    expect(ratio).toBeGreaterThan(0.5)
    expect(ratio).toBeLessThan(2)
  })

  it('login: unknown account and wrong password give the same 401 and similar timing', async () => {
    const u = await signUp()
    const wrong = await login(u.phone, 'not the password at all')
    const unknown = await login(phone(), 'not the password at all')
    expect(wrong.status).toBe(401)
    expect(strip(wrong)).toEqual(strip(unknown))
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS')
    expect(unknown.body.detail).toBe(wrong.body.detail)

    const time = async (p: string) => {
      await resetRedis(redis)
      const t = process.hrtime.bigint()
      await login(p, 'not the password at all')
      return Number(process.hrtime.bigint() - t) / 1e6
    }
    const known: number[] = []
    const missing: number[] = []
    for (let i = 0; i < 9; i++) {
      known.push(await time(u.phone))
      missing.push(await time(phone()))
    }
    const ratio = Math.min(...known) / Math.min(...missing)
    expect(ratio).toBeGreaterThan(0.5)
    expect(ratio).toBeLessThan(2)
  })

  it('structural (deterministic): known, unknown, email-form and locked logins all do exactly one password verification', async () => {
    // Timing assertions can only detect large differences on a noisy machine. This test proves the
    // property that actually matters — the same expensive work happens on every path — without a clock.
    const hasher = app.get(PasswordHasher, { strict: false })
    const verify = jest.spyOn(hasher, 'verify')
    const hash = jest.spyOn(hasher, 'hash')
    try {
      const u = await signUp()
      for (const target of [u.phone, phone(), 'someone@example.com']) {
        await resetRedis(redis)
        verify.mockClear()
        expect((await login(target, 'not the password at all')).status).toBe(401)
        expect(verify).toHaveBeenCalledTimes(1)
      }
      hash.mockClear()
      for (const p of [u.phone, phone()]) {
        await resetRedis(redis)
        await request(http).post('/api/v1/auth/register').send({ fullName: 'X', phone: p, password: PASSWORD }).expect(202)
      }
      expect(hash).toHaveBeenCalledTimes(2)
    } finally {
      verify.mockRestore()
      hash.mockRestore()
    }
  })

  it('an unverified account cannot log in and looks like any wrong login', async () => {
    const { phone: p } = await register()
    const res = await login(p)
    expect(res.status).toBe(401)
    expect(res.body.code).toBe('INVALID_CREDENTIALS')
  })

  it('recovery/start: same 202 shape for unknown numbers, but no SMS is sent to them', async () => {
    const u = await signUp()
    sms.clear()
    const unknownPhone = phone()
    const a = await request(http).post('/api/v1/auth/recovery/start').send({ phone: u.phone })
    const b = await request(http).post('/api/v1/auth/recovery/start').send({ phone: unknownPhone })
    expect(strip(a)).toEqual(strip(b))
    expect(a.status).toBe(202)
    await sms.settled()
    expect(sms.sent.map((s) => s.phone)).toEqual([u.phone])
    const decoy = await db.otpChallenge.findUniqueOrThrow({ where: { id: b.body.challengeId } })
    expect(decoy.deliveryStatus).toBe('suppressed')
  })
})

describe('login, lockout and rate limits', () => {
  it('login by phone (national format) returns a session; GET /me works with the access token', async () => {
    const u = await signUp()
    const national = `0${u.phone.slice(3)}`
    const { access } = await loginOk(national)
    const me = await request(http).get('/api/v1/me').set(bearer(access)).expect(200)
    expect(me.body).toMatchObject({ id: u.userId, phone: u.phone })
    expect(await db.auditLog.count({ where: { action: 'auth.login.succeeded', subjectUserId: u.userId } })).toBe(1)
  })

  it('requires a valid bearer token everywhere except @Public routes', async () => {
    expect((await request(http).get('/api/v1/me').expect(401)).body.code).toBe('UNAUTHENTICATED')
    await request(http).get('/api/v1/me').set(bearer('garbage')).expect(401)
    await request(http).get('/api/v1/auth/sessions').expect(401)
    await request(http).get('/healthz').expect(200)
  })

  it('rejects an expired access token', async () => {
    const u = await signUp()
    const { token } = await app.get(AccessTokenService).sign({ userId: u.userId, sessionId: (await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).id, role: 'user' }, new Date(Date.now() - 11 * 60_000))
    await request(http).get('/api/v1/me').set(bearer(token)).expect(401)
  })

  it('locks the (account, IP) pair for 15 min after 5 failures (even for the right password) and notifies the owner', async () => {
    const u = await signUp()
    sms.clear()
    for (let i = 0; i < 5; i++) expect((await login(u.phone, 'wrong password!')).body.code).toBe('INVALID_CREDENTIALS')
    const locked = await login(u.phone)
    expect(locked.status).toBe(423)
    expect(locked.body.code).toBe('ACCOUNT_LOCKED')
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(14 * 60)
    await sms.settled()
    expect(sms.sent).toEqual([{ phone: u.phone, message: { kind: 'account_locked', minutes: 15 } }])
    expect(await db.auditLog.count({ where: { action: 'auth.login.locked', subjectUserId: u.userId } })).toBe(1)
  })

  it('unknown identifiers lock exactly like real accounts', async () => {
    const ghost = phone()
    for (let i = 0; i < 5; i++) await login(ghost, 'wrong password!')
    const res = await login(ghost, 'wrong password!')
    expect(res.status).toBe(423)
  })

  it('30 login attempts per IP per 15 min', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 31; i++) statuses.push((await login(phone(), 'x')).status)
    expect(statuses.slice(0, 30).every((s) => s === 401)).toBe(true)
    expect(statuses[30]).toBe(429)
  })

  it('60 requests per IP per minute on public auth endpoints', async () => {
    let last = 0
    for (let i = 0; i < 61; i++) {
      last = (await request(http).post('/api/v1/auth/otp/resend').send({ challengeId: '9b2f6c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b' })).status
    }
    expect(last).toBe(429)
  })
})

describe('refresh rotation and reuse detection', () => {
  it('rotates: new access + new cookie; old token marked used and linked to its successor', async () => {
    const u = await signUp()
    const res = await request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh)).expect(200)
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn', 'tokenType'])
    const next = refreshCookieFrom(res)
    expect(next).not.toBe(u.refresh)
    const old = await db.refreshToken.findUniqueOrThrow({ where: { tokenHash: sha256Hex(u.refresh) } })
    const successor = await db.refreshToken.findUniqueOrThrow({ where: { tokenHash: sha256Hex(next) } })
    expect(old.usedAt).not.toBeNull()
    expect(old.replacedBy).toBe(successor.id)
    await request(http).get('/api/v1/me').set(bearer(res.body.accessToken)).expect(200)
  })

  it('reuse of a used refresh token revokes the whole session and its live access tokens', async () => {
    const u = await signUp()
    const rotated = await request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh)).expect(200)
    const access2 = rotated.body.accessToken as string
    const next = refreshCookieFrom(rotated)

    const reuse = await request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh)).expect(401)
    expect(reuse.body.code).toBe('SESSION_REVOKED')
    expect(([] as string[]).concat(reuse.headers['set-cookie'] ?? [])[0]).toMatch(/Max-Age=0/)

    // The legitimate successor is dead too, and so are access tokens issued for the session.
    expect((await request(http).post('/api/v1/auth/refresh').set(withCookie(next)).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await request(http).get('/api/v1/me').set(bearer(access2)).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await request(http).get('/api/v1/me').set(bearer(u.access)).expect(401)).body.code).toBe('SESSION_REVOKED')

    const session = await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })
    expect(session.revokeReason).toBe('reuse_detected')
    expect(await db.auditLog.count({ where: { action: 'auth.refresh_token.reuse_detected', subjectUserId: u.userId } })).toBe(1)
  })

  it('concurrent use of one refresh token: exactly one wins, then the session is revoked', async () => {
    const u = await signUp()
    const results = await Promise.all([1, 2].map(() => request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh))))
    expect(results.map((r) => r.status).sort()).toEqual([200, 401])
    expect((await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).revokeReason).toBe('reuse_detected')
  })

  it('CSRF defences: requires X-Requested-With: puso and the app Origin', async () => {
    const u = await signUp()
    await request(http).post('/api/v1/auth/refresh').set({ Cookie: `${COOKIE}=${u.refresh}` }).expect(403)
    await request(http).post('/api/v1/auth/refresh').set({ ...withCookie(u.refresh), Origin: 'https://evil.example' }).expect(403)
    await request(http).post('/api/v1/auth/refresh').set({ ...withCookie(u.refresh), Origin: process.env.APP_ORIGIN as string }).expect(200)
  })

  it('missing, unknown or expired refresh tokens → 401', async () => {
    await request(http).post('/api/v1/auth/refresh').set(XRW).expect(401)
    await request(http).post('/api/v1/auth/refresh').set(withCookie('A'.repeat(43))).expect(401)
    const u = await signUp()
    await db.refreshToken.updateMany({ where: { tokenHash: sha256Hex(u.refresh) }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh)).expect(401)
  })

  it('refresh is rate limited per session (30/min)', async () => {
    const u = await signUp()
    let token = u.refresh
    for (let i = 0; i < 30; i++) token = refreshCookieFrom(await request(http).post('/api/v1/auth/refresh').set(withCookie(token)).expect(200))
    const res = await request(http).post('/api/v1/auth/refresh').set(withCookie(token)).expect(429)
    expect(res.body.code).toBe('RATE_LIMITED')
  })
})

describe('logout and sessions', () => {
  it('logout invalidates the access token immediately and the refresh cookie', async () => {
    const u = await signUp()
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(200)
    const out = await request(http).post('/api/v1/auth/logout').set(bearer(u.access)).expect(204)
    expect(([] as string[]).concat(out.headers['set-cookie'] ?? [])[0]).toMatch(new RegExp(`^${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict$`))
    // The JWT is still cryptographically valid for ~10 min, yet it is refused now.
    expect((await request(http).get('/api/v1/me').set(bearer(u.access)).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await request(http).post('/api/v1/auth/refresh').set(withCookie(u.refresh)).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).revokeReason).toBe('logout')
  })

  it('lists own sessions, revokes one, refuses someone else’s session id with 404', async () => {
    const u = await signUp()
    const second = await loginOk(u.phone)
    const list = await request(http).get('/api/v1/auth/sessions').set(bearer(second.access)).expect(200)
    expect(list.body.items).toHaveLength(2)
    expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1)
    const firstId = list.body.items.find((s: { current: boolean }) => !s.current).id as string

    const other = await signUp()
    await request(http).delete(`/api/v1/auth/sessions/${firstId}`).set(bearer(other.access)).expect(404)
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(200)

    await request(http).delete(`/api/v1/auth/sessions/${firstId}`).set(bearer(second.access)).expect(204)
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(401)
    await request(http).get('/api/v1/me').set(bearer(second.access)).expect(200)
    await request(http).delete('/api/v1/auth/sessions/not-a-uuid').set(bearer(second.access)).expect(404)
  })

  it('revoke-others keeps only the current session', async () => {
    const u = await signUp()
    const b = await loginOk(u.phone)
    const c = await loginOk(u.phone)
    await request(http).post('/api/v1/auth/sessions/revoke-others').set(bearer(c.access)).expect(204)
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(401)
    await request(http).get('/api/v1/me').set(bearer(b.access)).expect(401)
    await request(http).get('/api/v1/me').set(bearer(c.access)).expect(200)
  })
})

describe('password recovery and change', () => {
  it('recovery: OTP → new password; every session revoked; old password stops working', async () => {
    const u = await signUp()
    const start = await request(http).post('/api/v1/auth/recovery/start').send({ phone: u.phone }).expect(202)
    const code = await sms.codeFor(u.phone)
    await request(http)
      .post('/api/v1/auth/recovery/complete')
      .send({ challengeId: start.body.challengeId, code, newPassword: NEW_PASSWORD })
      .expect(204)
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(401)
    expect((await login(u.phone)).status).toBe(401)
    await loginOk(u.phone, NEW_PASSWORD)
    expect(await db.auditLog.count({ where: { action: 'auth.password.reset', subjectUserId: u.userId } })).toBe(1)
  })

  it('a registration challenge cannot complete a recovery (purpose bound)', async () => {
    const p = phone()
    const { challengeId } = await register(p)
    const res = await request(http).post('/api/v1/auth/recovery/complete').send({ challengeId, code: await sms.codeFor(p), newPassword: NEW_PASSWORD }).expect(400)
    expect(res.body.code).toBe('OTP_INVALID')
  })

  it('change password: wrong current → 401; success revokes other sessions only', async () => {
    const u = await signUp()
    const other = await loginOk(u.phone)
    const bad = await request(http).put('/api/v1/me/password').set(bearer(u.access)).send({ currentPassword: 'nope nope', newPassword: NEW_PASSWORD }).expect(401)
    expect(bad.body.code).toBe('INVALID_CREDENTIALS')
    await request(http).put('/api/v1/me/password').set(bearer(u.access)).send({ currentPassword: PASSWORD, newPassword: '12345678' }).expect(422)
    await request(http).put('/api/v1/me/password').set(bearer(u.access)).send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }).expect(204)
    await request(http).get('/api/v1/me').set(bearer(u.access)).expect(200)
    await request(http).get('/api/v1/me').set(bearer(other.access)).expect(401)
    await loginOk(u.phone, NEW_PASSWORD)
  })
})

describe('audit log', () => {
  it('is append-only for the application role and never stores secrets', async () => {
    const u = await signUp()
    await expect(db.$executeRaw`UPDATE audit_logs SET outcome = 'error' WHERE subject_user_id = ${u.userId}::uuid`).rejects.toThrow()
    await expect(db.$executeRaw`DELETE FROM audit_logs WHERE subject_user_id = ${u.userId}::uuid`).rejects.toThrow()
    const rows = await db.auditLog.findMany({ where: { subjectUserId: u.userId } })
    const dump = JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
    expect(dump).not.toContain(u.phone)
    expect(dump).not.toContain(PASSWORD)
    expect(dump).not.toContain(u.refresh)
    expect(dump).not.toMatch(/\b(127\.0\.0\.1|::1|::ffff)/)
  })
})
