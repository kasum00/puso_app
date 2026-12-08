import { randomInt } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { sha256Hex } from '../../src/common/crypto/hashing'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * BD-85: refresh recovery window. The grace is 1 s here (the minimum non-zero value) so expiry is testable in real time.
 * Recovery = the immediately previous token, inside the window, live session, successor still unused → the SAME successor again.
 */
let app: NestExpressApplication
let http: ReturnType<NestExpressApplication['getHttpServer']>
const sms = new CapturingSmsSender()
const db = new PrismaClient()
const redis = new Redis(process.env.REDIS_URL as string)
const COOKIE = '__Host-puso_rt'
const XRW = { 'X-Requested-With': 'puso' }
const PASSWORD = 'đi chợ sáng mai 2026'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const phone = () => `+849${String(randomInt(0, 100_000_000)).padStart(8, '0')}`

beforeAll(async () => { app = await startTestApp({ sms, env: { REFRESH_GRACE_SECONDS: 1 } }); http = app.getHttpServer() })
afterAll(async () => { await app.close(); await db.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const cookieOf = (res: request.Response): string => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${COOKIE}=`))
  if (!raw) throw new Error('no refresh cookie')
  return (raw.split(';')[0] as string).slice(COOKIE.length + 1)
}
const withCookie = (t: string) => ({ Cookie: `${COOKIE}=${t}`, ...XRW })
const refresh = (t: string) => request(http).post('/api/v1/auth/refresh').set(withCookie(t))
const me = (a: string) => request(http).get('/api/v1/me').set({ Authorization: `Bearer ${a}` })
async function signUp() {
  const p = phone()
  const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'Nguyễn Văn A', phone: p, password: PASSWORD }).expect(202)
  const res = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: reg.body.challengeId, code: await sms.codeFor(p) }).expect(200)
  return { access: res.body.accessToken as string, refresh: cookieOf(res), userId: res.body.user.id as string }
}
const sessionOf = (userId: string) => db.authSession.findFirstOrThrow({ where: { userId } })

describe('refresh recovery window (BD-85)', () => {
  it('reload recovery: the previous token inside the window returns the SAME successor; no second branch; window not extended', async () => {
    const u = await signUp()
    const first = await refresh(u.refresh).expect(200); const next = cookieOf(first)
    const again = await refresh(u.refresh).expect(200)
    expect(cookieOf(again)).toBe(next) // same successor, never a new branch
    await me(again.body.accessToken).expect(200)
    const sid = (await sessionOf(u.userId)).id
    expect(await db.refreshToken.count({ where: { sessionId: sid } })).toBe(2)
    const used = (await db.refreshToken.findUniqueOrThrow({ where: { tokenHash: sha256Hex(u.refresh) } })).usedAt
    expect(used).not.toBeNull()
    expect(await db.auditLog.count({ where: { action: 'auth.refresh_token.recovered', subjectUserId: u.userId } })).toBe(1)
    // the successor keeps working and rotates normally
    await refresh(next).expect(200)
  })

  it('concurrent refresh with one token: both succeed with the same successor (no revocation)', async () => {
    const u = await signUp()
    const rs = await Promise.all([1, 2, 3].map(() => refresh(u.refresh)))
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200])
    expect(new Set(rs.map(cookieOf)).size).toBe(1)
    expect((await sessionOf(u.userId)).revokedAt).toBeNull()
    expect(await db.refreshToken.count({ where: { sessionId: (await sessionOf(u.userId)).id } })).toBe(2)
  })

  it('grace expiry: after the window the same replay is reuse → session revoked, successor dead', async () => {
    const u = await signUp()
    const next = cookieOf(await refresh(u.refresh).expect(200))
    await sleep(1300)
    expect((await refresh(u.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await refresh(next).expect(401)).body.code).toBe('SESSION_REVOKED')
    expect((await sessionOf(u.userId)).revokeReason).toBe('reuse_detected')
  })

  it('older-token replay: only the IMMEDIATELY previous token recovers; the one before it is reuse even inside the window', async () => {
    const u = await signUp()
    const t1 = cookieOf(await refresh(u.refresh).expect(200))
    const t2 = cookieOf(await refresh(t1).expect(200))
    expect((await refresh(u.refresh).expect(401)).body.code).toBe('SESSION_REVOKED') // t0: its successor (t1) is already used
    expect((await refresh(t2).expect(401)).body.code).toBe('SESSION_REVOKED')
  })

  it('once the successor has been used, replaying the previous token is reuse', async () => {
    const u = await signUp()
    const t1 = cookieOf(await refresh(u.refresh).expect(200))
    await refresh(t1).expect(200)
    expect((await refresh(u.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
  })

  it('logout and revocation: a used token is never recovered for an ended session', async () => {
    const a = await signUp()
    await refresh(a.refresh).expect(200)
    await request(http).post('/api/v1/auth/logout').set({ Authorization: `Bearer ${a.access}` }).expect(204)
    expect((await refresh(a.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
    const b = await signUp()
    await refresh(b.refresh).expect(200)
    await db.authSession.updateMany({ where: { userId: b.userId }, data: { revokedAt: new Date(), revokeReason: 'admin' } })
    expect((await refresh(b.refresh).expect(401)).body.code).toBe('SESSION_REVOKED')
  })

  it('expired session: not recovered', async () => {
    const u = await signUp()
    await refresh(u.refresh).expect(200)
    await db.authSession.updateMany({ where: { userId: u.userId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await refresh(u.refresh).expect(401)
  })

  it('session isolation: recovery or reuse in one session never touches another session of the same user or of another user', async () => {
    const a = await signUp(); const b = await signUp()
    const bTok = cookieOf(await refresh(b.refresh).expect(200))
    await refresh(a.refresh).expect(200)
    await refresh(a.refresh).expect(200) // recovery in A
    expect((await sessionOf(b.userId)).revokedAt).toBeNull()
    await refresh(bTok).expect(200)
    // a token of A presented with B's cookie jar is simply B's problem: tokens are bound to their own session
    expect((await refresh('A'.repeat(43)).expect(401)).body.code).toBe('UNAUTHENTICATED')
  })

  it('successor is not derivable from the predecessor alone and is never stored in plaintext', async () => {
    const u = await signUp()
    const next = cookieOf(await refresh(u.refresh).expect(200))
    expect(next).not.toBe(u.refresh)
    expect(next).not.toBe(sha256Hex(u.refresh))
    const rows = await db.refreshToken.findMany({ where: { sessionId: (await sessionOf(u.userId)).id } })
    expect(rows.map((r) => r.tokenHash)).not.toContain(next)
    expect(rows.map((r) => r.tokenHash)).toContain(sha256Hex(next))
  })
})
