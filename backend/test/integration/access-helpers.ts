import { randomInt, randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'
import type { CapturingSmsSender } from './helpers'

export const PASSWORD = 'đi chợ sáng mai 2026'
const COOKIE = '__Host-puso_rt'
export const phone = () => `+849${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })

export interface User { phone: string; access: string; userId: string; name: string }

/** Synthetic users and HTTP helpers for the Phase 21 suites. No real data. */
export function harness(getApp: () => NestExpressApplication, sms: CapturingSmsSender) {
  const http = () => getApp().getHttpServer()
  async function signUp(name = 'Nguyễn Văn Thử', p = phone()): Promise<User> {
    const reg = await request(http()).post('/api/v1/auth/register').send({ fullName: name, phone: p, password: PASSWORD }).expect(202)
    const res = await request(http()).post('/api/v1/auth/otp/verify').send({ challengeId: reg.body.challengeId, code: await sms.codeFor(p) }).expect(200)
    void COOKIE
    return { phone: p, access: res.body.accessToken, userId: res.body.user.id, name }
  }
  const api = {
    get: (u: User, path: string) => request(http()).get(`/api/v1${path}`).set(bearer(u.access)),
    put: (u: User, path: string, body: unknown) => request(http()).put(`/api/v1${path}`).set(bearer(u.access)).send(body as object),
    post: (u: User, path: string, body?: unknown) => request(http()).post(`/api/v1${path}`).set(bearer(u.access)).send((body ?? {}) as object),
    keyed: (u: User, path: string, body: unknown, key: string = randomUUID()) => request(http()).post(`/api/v1${path}`).set(bearer(u.access)).set('Idempotency-Key', key).send(body as object),
    del: (u: User, path: string) => request(http()).delete(`/api/v1${path}`).set(bearer(u.access)),
  }
  const consent = (u: User, purpose = 'family_sharing', granted = true) => api.put(u, `/me/consents/${purpose}`, { granted, textVersion: '0' })

  /** `subject` invites `viewer` ("they care for me"); `viewer` accepts. Result: viewer may be granted access to subject. No grant yet. */
  async function relate(viewer: User, subject: User, label = 'Con'): Promise<string> {
    const inv = await api.keyed(subject, '/family/invitations', { phone: viewer.phone, relationLabel: label, direction: 'they_care_for_me' }).expect(202)
    await api.post(viewer, `/family/invitations/${inv.body.id}/accept`).expect(200)
    return inv.body.id as string
  }
  /** Subject consents to family sharing and shares `scopes` with `viewer`. */
  async function share(subject: User, viewer: User, scopes: string[], extra: Record<string, unknown> = {}) {
    await consent(subject).expect(200)
    return api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes, ...extra })
  }
  return { signUp, api, consent, relate, share }
}
