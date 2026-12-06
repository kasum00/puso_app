import { randomInt } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { UnrecoverableError } from 'bullmq'
import { Redis } from 'ioredis'
import request from 'supertest'
import { SessionState } from '../../src/common/auth/session-state'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { REDIS } from '../../src/infra/redis/redis'
import { processSmsJob, SmsDispatcher, type SmsJob } from '../../src/infra/sms/sms-queue'
import { AccountAccessService } from '../../src/modules/auth'
import { OtpService } from '../../src/modules/auth/otp.service'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 19.1 hardening: account state and revocation (M-7), passwordless login (M-6), queued SMS
 * (M-1) and the login abuse policy (M-10), against real Postgres + Redis + BullMQ.
 */
let app: NestExpressApplication
let http: ReturnType<NestExpressApplication['getHttpServer']>
let access: AccountAccessService
const sms = new CapturingSmsSender()
const db = new PrismaClient()
const redis = new Redis(process.env.REDIS_URL as string)

const PASSWORD = 'đi chợ sáng mai 2026'
const NEW_PASSWORD = 'mùa thu lá vàng rơi'
const COOKIE = '__Host-puso_rt'
const XRW = { 'X-Requested-With': 'puso' }
const phone = () => `+849${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
const ip = () => `203.0.113.${randomInt(1, 255)}`
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })
const withCookie = (token: string) => ({ Cookie: `${COOKIE}=${token}`, ...XRW })

beforeAll(async () => {
  app = await startTestApp({ sms })
  http = app.getHttpServer()
  access = app.get(AccountAccessService)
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

async function signUp(p = phone()) {
  const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'Trần Thị B', phone: p, password: PASSWORD }).expect(202)
  const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: reg.body.challengeId, code: await sms.codeFor(p) }).expect(200)
  return { phone: p, access: res.body.accessToken as string, refresh: refreshCookieFrom(res), userId: res.body.user.id as string }
}
const login = (login: string, password = PASSWORD, from?: string) => {
  const r = request(http).post('/api/v1/auth/login')
  if (from) r.set('X-Forwarded-For', from)
  return r.send({ login, password })
}
const me = (token: string) => request(http).get('/api/v1/me').set(bearer(token))
const refresh = (token: string) => request(http).post('/api/v1/auth/refresh').set(withCookie(token))
const otpStart = (p: string, from?: string) => {
  const r = request(http).post('/api/v1/auth/otp/login/start')
  if (from) r.set('X-Forwarded-For', from)
  return r.send({ phone: p })
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number

// ---------------------------------------------------------------------------------------------
describe('M-7: account state and session revocation', () => {
  it('suspension: an existing access token stops working at once; refresh is refused; login gets 403 only with the right password', async () => {
    const u = await signUp()
    await me(u.access).expect(200) // warms the 30 s "usable" cache
    const previous = await access.setAccountStatus(u.userId, 'suspended', { type: 'system' })
    expect(previous).toBe('active')
    expect((await me(u.access).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await refresh(u.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
    const right = await login(u.phone)
    expect(right.status).toBe(403)
    expect(right.body.code).toBe('FORBIDDEN')
    const wrong = await login(u.phone, 'definitely wrong pw')
    expect(wrong.status).toBe(401) // no proof → nothing revealed
    expect((await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).revokeReason).toBe('account_suspended')
    expect(await db.auditLog.count({ where: { action: 'auth.account.status_changed', subjectUserId: u.userId } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'auth.login.denied', subjectUserId: u.userId } })).toBe(1)
  })

  it('suspension is not the temporary login throttle: it survives Redis data loss and has no Retry-After', async () => {
    const u = await signUp()
    await access.setAccountStatus(u.userId, 'suspended', { type: 'admin', userId: u.userId })
    await resetRedis(redis)
    const r = await login(u.phone)
    expect(r.status).toBe(403)
    expect(r.headers['retry-after']).toBeUndefined()
    // Lifting the suspension restores access (new login).
    await access.setAccountStatus(u.userId, 'active', { type: 'system' })
    expect((await login(u.phone)).status).toBe(200)
  })

  it('deletion state: existing access token and refresh token are refused; login looks like a wrong password', async () => {
    const u = await signUp()
    await me(u.access).expect(200)
    await access.setAccountStatus(u.userId, 'deletion_pending', { type: 'user', userId: u.userId })
    expect((await me(u.access).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await refresh(u.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await login(u.phone)).body.code).toBe('INVALID_CREDENTIALS')
    expect((await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).revokeReason).toBe('account_deletion')
  })

  it('a deleted account cannot be reactivated through the public interface; unknown users are NOT_FOUND', async () => {
    const u = await signUp()
    await access.setAccountStatus(u.userId, 'deleted', { type: 'system' })
    await expect(access.setAccountStatus(u.userId, 'active', { type: 'system' })).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' })
    await expect(access.setAccountStatus('9b2f6c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b', 'suspended', { type: 'system' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(access.setAccountStatus(u.userId, 'suspended', { type: 'admin' })).rejects.toThrow(/actor.userId/)
  })

  it('revokeAllSessions ends every session and every outstanding access token', async () => {
    const u = await signUp()
    const second = await login(u.phone).expect(200)
    const n = await access.revokeAllSessions(u.userId, 'admin')
    expect(n).toBe(2)
    await me(u.access).expect(401)
    await me(second.body.accessToken).expect(401)
    await refresh(refreshCookieFrom(second)).expect(401)
    expect(await access.revokeAllSessions(u.userId, 'admin')).toBe(0)
    // A new login still works: revocation is not suspension.
    await me((await login(u.phone).expect(200)).body.accessToken).expect(200)
  })

  it('concurrent refresh and revocation: no access token or refresh token outlives the revocation', async () => {
    for (let i = 0; i < 8; i++) {
      const u = await signUp()
      const [rotated] = await Promise.all([refresh(u.refresh), access.revokeAllSessions(u.userId, 'admin')])
      expect([200, 401]).toContain(rotated.status)
      if (rotated.status === 200) {
        // The refresh won the race: its tokens belong to the session that was then revoked.
        await me(rotated.body.accessToken).expect(401)
        await refresh(refreshCookieFrom(rotated)).expect(401)
      }
      await me(u.access).expect(401)
      expect(await db.authSession.count({ where: { userId: u.userId, revokedAt: null } })).toBe(0)
    }
  })

  it('cache loss (Redis flush / restart) never revives a revoked session; PostgreSQL decides', async () => {
    const u = await signUp()
    await me(u.access).expect(200)
    await request(http).post('/api/v1/auth/logout').set(bearer(u.access)).expect(204)
    await resetRedis(redis) // the revocation marker is gone
    const state = app.get(SessionState)
    const before = state.dbLookups
    expect((await me(u.access).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect(state.dbLookups).toBe(before + 1)
    // The negative answer is cached again: the next request does not hit the database.
    await me(u.access).expect(401)
    expect(state.dbLookups).toBe(before + 1)
  })

  it('a session revoked directly in PostgreSQL (e.g. while caches were cold) is refused once the 30 s cache entry is gone', async () => {
    const u = await signUp()
    await me(u.access).expect(200)
    await db.authSession.updateMany({ where: { userId: u.userId }, data: { revokedAt: new Date(), revokeReason: 'admin' } })
    await resetRedis(redis) // simulate the cache entry expiring / Redis restarting
    await me(u.access).expect(401)
  })

  it('fails closed when Redis is unreachable: authenticated requests error instead of skipping the check', async () => {
    const u = await signUp()
    const appRedis = app.get<Redis>(REDIS)
    const spy = jest.spyOn(appRedis, 'mget').mockRejectedValue(new Error('ECONNREFUSED (simulated)'))
    try {
      const res = await me(u.access)
      expect(res.status).toBe(500)
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/)
      expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED')
    } finally {
      spy.mockRestore()
    }
    await me(u.access).expect(200)
  })

  it('measures database impact: one lookup per session per 30 s while warm', async () => {
    const u = await signUp()
    const state = app.get(SessionState)
    await me(u.access).expect(200)
    const before = state.dbLookups
    const warm: number[] = []
    for (let i = 0; i < 30; i++) {
      const t = process.hrtime.bigint()
      await me(u.access).expect(200)
      warm.push(Number(process.hrtime.bigint() - t) / 1e6)
    }
    expect(state.dbLookups - before).toBe(0)
    const cold: number[] = []
    for (let i = 0; i < 30; i++) {
      await redis.del(`auth:sess_ok:${(await db.authSession.findFirstOrThrow({ where: { userId: u.userId } })).id}`)
      const t = process.hrtime.bigint()
      await me(u.access).expect(200)
      cold.push(Number(process.hrtime.bigint() - t) / 1e6)
    }
    expect(state.dbLookups - before).toBe(30)
    // Reported in PHASE_19_1_REPORT.md; not asserted (machine dependent).
    process.stdout.write(`[measure] GET /me median warm=${median(warm).toFixed(2)}ms cold=${median(cold).toFixed(2)}ms\n`)
  })
})

// ---------------------------------------------------------------------------------------------
describe('M-6: passwordless login ("Đăng nhập bằng OTP")', () => {
  it('start → 202 challenge; the code is sent for purpose login; verify opens a session (cookie + token) and is audited', async () => {
    const u = await signUp()
    sms.clear()
    const start = await otpStart(`0${u.phone.slice(3)}`).expect(202) // national format is normalized
    expect(Object.keys(start.body).sort()).toEqual(['challengeId', 'expiresAt', 'resendAfter'])
    await sms.settled()
    expect(sms.sent[0]?.message).toMatchObject({ kind: 'otp', purpose: 'login' })
    const code = sms.lastCodeFor(u.phone)
    const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: start.body.challengeId, code }).expect(200)
    expect(res.body).toMatchObject({ tokenType: 'Bearer', user: { id: u.userId } })
    refreshCookieFrom(res)
    await me(res.body.accessToken).expect(200)
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: 'auth.login.succeeded', subjectUserId: u.userId }, orderBy: { occurredAt: 'desc' } })
    expect(audit.details).toMatchObject({ method: 'otp' })
    // Single use.
    expect((await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: start.body.challengeId, code }).expect(400)).body.code).toBe('OTP_INVALID')
  })

  it('unknown and unverified numbers get the same 202 but no SMS; the decoy can never verify', async () => {
    const pending = phone()
    await request(http).post('/api/v1/auth/register').send({ fullName: 'C', phone: pending, password: PASSWORD }).expect(202)
    await sms.settled()
    sms.clear()
    const known = await signUp()
    sms.clear()
    const strip = (r: request.Response) => ({ status: r.status, keys: Object.keys(r.body).sort(), cookie: r.headers['set-cookie'] ?? null })
    const a = await otpStart(known.phone)
    const b = await otpStart(phone())
    const c = await otpStart(pending)
    expect(strip(a)).toEqual(strip(b))
    expect(strip(a)).toEqual(strip(c))
    await sms.settled()
    expect(sms.sent.map((s) => s.phone)).toEqual([known.phone])
    for (const id of [b.body.challengeId, c.body.challengeId]) {
      expect((await db.otpChallenge.findUniqueOrThrow({ where: { id } })).deliveryStatus).toBe('suppressed')
      expect((await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: id, code: '123456' })).body.code).toBe('OTP_INVALID')
    }
  })

  it('invalid phone → 422; unknown fields → 422', async () => {
    expect((await otpStart('12345').expect(422)).body.code).toBe('VALIDATION_FAILED')
    await request(http).post('/api/v1/auth/otp/login/start').send({ phone: phone(), userId: 'x' }).expect(422)
  })

  it('does not bypass suspension: the code is consumed, then 403 and no session', async () => {
    const u = await signUp()
    await access.setAccountStatus(u.userId, 'suspended', { type: 'system' })
    sms.clear()
    const start = await otpStart(u.phone).expect(202)
    const code = await sms.codeFor(u.phone)
    const sessionsBefore = await db.authSession.count({ where: { userId: u.userId } })
    const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: start.body.challengeId, code })
    expect(res.status).toBe(403)
    expect(res.headers['set-cookie']).toBeUndefined()
    expect(await db.authSession.count({ where: { userId: u.userId } })).toBe(sessionsBefore)
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: start.body.challengeId } })).consumedAt).not.toBeNull()
  })

  it('5 wrong codes kill the challenge; a login challenge cannot complete a recovery', async () => {
    const u = await signUp()
    const start = await otpStart(u.phone).expect(202)
    const right = await sms.codeFor(u.phone)
    const wrong = right === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: start.body.challengeId, code: wrong })
    expect((await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: start.body.challengeId, code: right }).expect(429)).body.code).toBe('OTP_ATTEMPTS_EXCEEDED')
    const second = await otpStart(u.phone).expect(202)
    const code2 = await sms.codeFor(u.phone)
    await request(http).post('/api/v1/auth/recovery/complete').send({ challengeId: second.body.challengeId, code: code2, newPassword: NEW_PASSWORD }).expect(400)
  })

  it('a new login code supersedes the previous one; resend works for login challenges', async () => {
    const u = await signUp()
    const first = await otpStart(u.phone).expect(202)
    const firstCode = await sms.codeFor(u.phone)
    await db.otpChallenge.update({ where: { id: first.body.challengeId }, data: { createdAt: new Date(Date.now() - 61_000) } })
    const resent = await request(http).post('/api/v1/auth/otp/resend').send({ challengeId: first.body.challengeId }).expect(202)
    const code = await sms.codeFor(u.phone)
    expect((await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: first.body.challengeId, code: firstCode })).body.code).toBe('OTP_INVALID')
    await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: resent.body.challengeId, code }).expect(200)
  })

  it('is limited by the OTP send limits (3 per phone per 15 min)', async () => {
    const u = await signUp()
    await resetRedis(redis)
    for (let i = 0; i < 3; i++) await otpStart(u.phone).expect(202)
    const res = await otpStart(u.phone).expect(429)
    expect(res.body.code).toBe('RATE_LIMITED')
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------------------------
describe('M-1: SMS is delivered asynchronously through the queue', () => {
  it('a slow provider does not slow the response; the code arrives later', async () => {
    sms.delayMs = 1500
    const p = phone()
    const t = process.hrtime.bigint()
    const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'D', phone: p, password: PASSWORD }).expect(202)
    const ms = Number(process.hrtime.bigint() - t) / 1e6
    expect(ms).toBeLessThan(1500)
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: reg.body.challengeId } })).deliveryStatus).toBe('queued')
    await sms.settled()
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: reg.body.challengeId } })).deliveryStatus).toBe('dev_logged')
  })

  it('a transient failure is retried and then delivered (status reflects the real outcome)', async () => {
    sms.failNext = 1
    sms.throwNext = 1
    const p = phone()
    const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'E', phone: p, password: PASSWORD }).expect(202)
    await sms.settled()
    expect(sms.calls).toHaveLength(3)
    expect(sms.sent).toHaveLength(1)
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: reg.body.challengeId } })).deliveryStatus).toBe('dev_logged')
  })

  it('an unreachable provider ends as delivery_failed — never as sent — and the job is removed', async () => {
    sms.throwNext = 10
    const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'F', phone: phone(), password: PASSWORD }).expect(202)
    await sms.settled()
    expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: reg.body.challengeId } })).deliveryStatus).toBe('delivery_failed')
    expect(await app.get(SmsDispatcher).queue.getJob(`otp-${reg.body.challengeId}`)).toBeUndefined()
  })

  it('queue payloads hold neither the phone number nor the plaintext code; audit and outbox hold no code', async () => {
    const dispatcher = app.get(SmsDispatcher)
    const spy = jest.spyOn(dispatcher, 'dispatch')
    try {
      const p = phone()
      await request(http).post('/api/v1/auth/register').send({ fullName: 'G', phone: p, password: PASSWORD }).expect(202)
      const code = await sms.codeFor(p)
      const payload = JSON.stringify(spy.mock.calls)
      expect(payload).not.toContain(code)
      expect(payload).not.toContain(p)
      expect(payload).not.toContain(p.slice(3))
      const audit = JSON.stringify(await db.auditLog.findMany({ orderBy: { occurredAt: 'desc' }, take: 50 }), (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
      expect(audit).not.toContain(`"${code}"`)
      const outbox = JSON.stringify(await db.outboxEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }), (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
      expect(outbox).not.toContain(code)
    } finally {
      spy.mockRestore()
    }
  })

  describe('worker rules (processSmsJob)', () => {
    const deps = () => ({ prisma: app.get(PrismaService), sender: sms, pepper: process.env.OTP_PEPPER as string, sendTimeoutMs: 50 })
    async function challengeJob(p = phone()) {
      const otp = app.get(OtpService)
      const { challenge, job } = await otp.create({ phone: p, userId: null, purpose: 'recovery', delivery: 'code', ipHash: 'test' })
      return { challenge, job: job as Extract<SmsJob, { message: 'code' }> }
    }

    it('never sends a superseded (consumed) or expired code', async () => {
      const a = await challengeJob()
      await db.otpChallenge.update({ where: { id: a.challenge.id }, data: { consumedAt: new Date() } })
      expect(await processSmsJob(deps(), a.job, { attemptsMade: 0, maxAttempts: 3 })).toBe('cancelled')
      const b = await challengeJob()
      await db.otpChallenge.update({ where: { id: b.challenge.id }, data: { expiresAt: new Date(Date.now() - 1) } })
      expect(await processSmsJob(deps(), b.job, { attemptsMade: 0, maxAttempts: 3 })).toBe('cancelled')
      expect(sms.calls).toHaveLength(0)
      expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: a.challenge.id } })).deliveryStatus).toBe('cancelled')
    })

    it('a code sealed for another challenge, or tampered, is never sent', async () => {
      const a = await challengeJob()
      const b = await challengeJob()
      await expect(processSmsJob(deps(), { ...a.job, sealedCode: b.job.sealedCode }, { attemptsMade: 0, maxAttempts: 3 })).rejects.toBeInstanceOf(UnrecoverableError)
      expect(sms.calls).toHaveLength(0)
      expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: a.challenge.id } })).deliveryStatus).toBe('delivery_failed')
    })

    it('a provider that hangs past the timeout counts as failed; the last attempt records delivery_failed', async () => {
      sms.delayMs = 300
      const a = await challengeJob()
      await expect(processSmsJob(deps(), a.job, { attemptsMade: 0, maxAttempts: 2 })).rejects.toThrow(/provider failed/)
      expect(await processSmsJob(deps(), a.job, { attemptsMade: 1, maxAttempts: 2 })).toBe('delivery_failed')
      expect((await db.otpChallenge.findUniqueOrThrow({ where: { id: a.challenge.id } })).deliveryStatus).toBe('delivery_failed')
    })

    it('a job for an already delivered challenge is skipped (duplicate job)', async () => {
      const a = await challengeJob()
      expect(await processSmsJob(deps(), a.job, { attemptsMade: 0, maxAttempts: 3 })).toBe('dev_logged')
      expect(await processSmsJob(deps(), a.job, { attemptsMade: 0, maxAttempts: 3 })).toBe('skipped')
      expect(sms.calls).toHaveLength(1)
    })
  })
})

// ---------------------------------------------------------------------------------------------
describe('M-10: login abuse policy', () => {
  it('failures from one IP lock only that (account, IP) pair; the owner on another IP still logs in', async () => {
    const u = await signUp()
    const attacker = ip()
    for (let i = 0; i < 5; i++) expect((await login(u.phone, 'wrong password!', attacker)).status).toBe(401)
    expect((await login(u.phone, PASSWORD, attacker)).status).toBe(423)
    expect((await login(u.phone, PASSWORD, '198.51.100.7')).status).toBe(200)
  })

  it('failures spread over many IPs trigger a short account-wide throttle that grows progressively', async () => {
    const u = await signUp()
    sms.clear()
    // 4 failures from each of 5 IPs: no single (account, IP) pair reaches its own limit of 5.
    const fail20 = async (base: number) => {
      for (let i = 0; i < 20; i++) await login(u.phone, 'wrong password!', `192.0.2.${base + (i % 5)}`)
    }
    await fail20(10)
    const first = await login(u.phone, PASSWORD, '198.51.100.8')
    expect(first.status).toBe(423)
    const wait1 = Number(first.headers['retry-after'])
    expect(wait1).toBeGreaterThan(4 * 60)
    expect(wait1).toBeLessThanOrEqual(5 * 60)
    expect(await db.auditLog.count({ where: { action: 'auth.login.throttled', subjectUserId: u.userId } })).toBe(1)
    // Second throttle within 24 h lasts longer (simulate the first one expiring).
    await redis.del(`auth:login_lock:u:${u.userId}`)
    await fail20(40)
    const second = await login(u.phone, PASSWORD, '198.51.100.9')
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(14 * 60)
    // The owner was told once, not once per IP or per throttle.
    await sms.settled()
    expect(sms.sent.filter((s) => s.message.kind === 'account_locked')).toHaveLength(1)
  })

  it('OTP login keeps working while password login is throttled (no lockout of the owner)', async () => {
    const u = await signUp()
    for (let i = 0; i < 20; i++) await login(u.phone, 'wrong password!', `192.0.2.${20 + (i % 5)}`)
    expect((await login(u.phone, PASSWORD, '198.51.100.10')).status).toBe(423)
    sms.clear()
    const start = await otpStart(u.phone, '198.51.100.10').expect(202)
    const code = await sms.codeFor(u.phone)
    await request(http).post('/api/v1/auth/otp/verify').set('X-Forwarded-For', '198.51.100.10').send({ challengeId: start.body.challengeId, code }).expect(200)
  })

  it('unknown identifiers are throttled exactly like real accounts across IPs', async () => {
    const ghost = phone()
    for (let i = 0; i < 20; i++) await login(ghost, 'wrong password!', `192.0.2.${30 + (i % 5)}`)
    expect((await login(ghost, 'wrong password!', '198.51.100.11')).status).toBe(423)
  })

  it('wrong current passwords on PUT /me/password: own limit (429) and audit action; login is not locked', async () => {
    const u = await signUp()
    for (let i = 0; i < 5; i++) {
      expect((await request(http).put('/api/v1/me/password').set(bearer(u.access)).send({ currentPassword: 'wrong wrong', newPassword: NEW_PASSWORD })).status).toBe(401)
    }
    const limited = await request(http).put('/api/v1/me/password').set(bearer(u.access)).send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
    expect(limited.status).toBe(429)
    expect(limited.body.code).toBe('RATE_LIMITED')
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
    const rows = await db.auditLog.findMany({ where: { subjectUserId: u.userId, action: { in: ['auth.password.change_failed', 'auth.login.failed', 'auth.login.locked'] } } })
    expect(rows).toHaveLength(5)
    expect(rows.every((r) => r.action === 'auth.password.change_failed' && r.actorType === 'user' && r.actorUserId === u.userId)).toBe(true)
    expect((await login(u.phone)).status).toBe(200)
  })

  it('authenticated requests are limited per user (300 / min) with Retry-After', async () => {
    const u = await signUp()
    const statuses: number[] = []
    for (let i = 0; i < 301; i++) statuses.push((await me(u.access)).status)
    expect(statuses.slice(0, 300).every((s) => s === 200)).toBe(true)
    const last = await me(u.access)
    expect(last.status).toBe(429)
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0)
  }, 60_000)
})
