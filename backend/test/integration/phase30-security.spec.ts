import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'
import { contract } from '../support/contract'
import { harness, bearer, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp, uniquePhone } from './helpers'
import { Redis } from 'ioredis'

/**
 * Phase 30 authorization sweep (OWASP API1 BOLA / API2 broken auth / API5 BFLA), driven by openapi.yaml so a new operation is covered automatically.
 * Synthetic users only. Asserts: no implemented, non-public operation answers a stranger or an anonymous caller with 2xx or 5xx.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)
let A: User; let B: User
jest.setTimeout(300_000)

beforeAll(async () => { app = await startTestApp({ sms }); await resetRedis(redis); A = await signUp('Chủ dữ liệu A'); B = await signUp('Người lạ B') })
afterAll(async () => { await app.close(); redis.disconnect() })

const ops = () => contract().implemented
const isPublic = (o: ReturnType<typeof ops>[number]) => Array.isArray((o.op as { security?: unknown[] }).security) && ((o.op as { security?: unknown[] }).security as unknown[]).length === 0
const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? randomUUID())
const call = (method: string, url: string, token?: string) => {
  const r = request(app.getHttpServer())[method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete'](url).set('X-Requested-With', 'puso')
  if (token) r.set(bearer(token))
  return ['GET', 'DELETE'].includes(method) ? r : r.send({})
}

describe('anonymous access (API2)', () => {
  it('every non-public implemented operation rejects an anonymous caller with 401', async () => {
    const bad: string[] = []
    for (const o of ops().filter((x) => !isPublic(x))) {
      const res = await call(o.method, fill(o.servedPath, {}))
      if (res.status !== 401) bad.push(`${o.method} ${o.servedPath} → ${res.status}`)
    }
    expect(bad).toEqual([])
  })
})

describe('stranger access (API1/API5)', () => {
  it('another user\'s memberId never yields 2xx/5xx on any operation', async () => {
    const bad: string[] = []; let n = 0
    for (const o of ops().filter((x) => !isPublic(x) && x.servedPath.includes('{memberId}'))) {
      n++
      const res = await call(o.method, fill(o.servedPath, { memberId: A.userId }), B.access)
      if (res.status < 400 || res.status >= 500) bad.push(`${o.method} ${o.servedPath} → ${res.status}`)
      if (res.status === 200 || JSON.stringify(res.body).includes(A.name)) bad.push(`LEAK ${o.method} ${o.servedPath}`)
    }
    expect(n).toBeGreaterThan(15)
    expect(bad).toEqual([])
  })

  it('unknown resource ids on every other path-parameter operation never yield 2xx/5xx for a stranger', async () => {
    const bad: string[] = []; let n = 0
    for (const o of ops().filter((x) => !isPublic(x) && /\{\w+\}/.test(x.servedPath) && !x.servedPath.includes('{memberId}') && !x.servedPath.includes('{token}'))) {
      n++
      const res = await call(o.method, fill(o.servedPath, {}), B.access)
      if (res.status < 400 || res.status >= 500) bad.push(`${o.method} ${o.servedPath} → ${res.status}`)
    }
    expect(n).toBeGreaterThan(30)
    expect(bad).toEqual([])
  })

  it('real resources of A are invisible to B: measurement, medication, goal, report, share, emergency event, invitation', async () => {
    const m = await api.keyed(A, '/members/me/measurements', { metric: 'weight', value: 61.7, measuredAt: new Date(Date.now() - 3_600_000).toISOString() }).expect(201)
    const med = await api.keyed(A, '/members/me/medications', { name: 'Thuốc riêng tư A', dose: '1 viên', schedule: { times: ['07:00'] }, startsOn: new Date().toISOString().slice(0, 10) })
    const goal = await api.keyed(A, '/members/me/goals', { title: 'Mục tiêu riêng A', metric: 'steps', target: { value: 1000, unit: 'steps', period: 'day' } }).expect(201)
    const rep = await api.keyed(A, '/reports', { kind: 'personal', from: new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) }).expect(201)
    const share = await api.post(A, `/reports/${rep.body.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + 864e5).toISOString() })
    const emg = await api.keyed(A, '/emergency/events', { countdownSeconds: 0 })
    const probes: [string, string, number[]][] = [
      ['PATCH', `/measurements/${m.body.id}`, [403, 404, 422]], ['DELETE', `/measurements/${m.body.id}`, [403, 404]],
      ['GET', `/reports/${rep.body.id}`, [403, 404]], ['DELETE', `/reports/shares/${share.body.id}`, [403, 404]],
      ['PATCH', `/goals/${goal.body.id}`, [403, 404, 422]], ['POST', `/goals/${goal.body.id}/check-ins`, [403, 404, 422]],
      ...(med.status === 201 ? [['PATCH', `/medications/${med.body.id}`, [403, 404, 422]] as [string, string, number[]]] : []),
      ...(emg.status === 201 ? [['GET', `/emergency/events/${emg.body.id}`, [403, 404]], ['POST', `/emergency/events/${emg.body.id}/cancel`, [403, 404]]] as [string, string, number[]][] : []),
    ]
    for (const [method, url, ok] of probes) {
      const res = await call(method, `/api/v1${url}`, B.access)
      expect({ url, status: res.status, ok: ok.includes(res.status) }).toEqual({ url, status: res.status, ok: true })
      const txt = JSON.stringify(res.body)
      for (const secret of ['Thuốc riêng tư A', 'Mục tiêu riêng A', '61.7']) expect(txt).not.toContain(secret)
    }
    // and B's own lists contain none of A's data
    for (const p of ['/members/me/measurements', '/members/me/medications', '/members/me/goals', '/reports/shares', '/notifications', '/alerts']) {
      const res = await api.get(B, p).expect(200)
      const txt = JSON.stringify(res.body)
      for (const secret of ['Thuốc riêng tư A', 'Mục tiêu riêng A', A.userId]) expect(txt).not.toContain(secret)
    }
  })
})

describe('Phase 30: intermittent "no OTP sent" root cause', () => {
  it('registering a number that already has an account delivers only the account_exists decoy, never a code', async () => {
    const before = sms.calls.length
    await request(app.getHttpServer()).post('/api/v1/auth/register').send({ fullName: 'Trùng số', phone: A.phone, password: 'đi chợ sáng mai 2026' }).expect(202)
    await sms.settled()
    const kinds = sms.calls.slice(before).filter((c) => c.phone === A.phone).map((c) => c.message.kind)
    expect(kinds).toEqual(['account_exists'])
    expect(() => sms.lastCodeFor('+84900000000')).toThrow(/provider calls for this number: none/)
  })
  it('uniquePhone never repeats', () => {
    const s = new Set(Array.from({ length: 2000 }, () => uniquePhone()))
    expect(s.size).toBe(2000)
  })
})
