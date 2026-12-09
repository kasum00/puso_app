import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { bearer, harness, type User } from './access-helpers'

/**
 * Phase 21 (2/2): access requests, provider data requests, consent, account state, isolation,
 * revocation/concurrency and the audit trail. Synthetic data only.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const db = new PrismaClient()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const h = harness(() => app, sms)
const { signUp, api, consent, relate, share } = h

beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await db.$disconnect(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const PAST = (ms: number) => new Date(Date.now() - ms)
const FUTURE = (ms: number) => new Date(Date.now() + ms)
const rows = (subject: User, grantee: User) => migrator.accessGrant.findMany({ where: { subjectUserId: subject.userId, granteeUserId: grantee.userId }, orderBy: [{ grantedAt: 'asc' }, { scope: 'asc' }] })
const audit = (where: Record<string, unknown>) => migrator.auditLog.findMany({ where, orderBy: { id: 'asc' } })
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
async function fillProfile(u: User): Promise<void> {
  await api.put(u, '/me/health-profile', { heightCm: 172.5, bloodType: 'A+', smoking: 'never' }).expect(200)
  await api.put(u, '/me/medical-history', { items: [{ category: 'allergy', label: 'Penicillin' }] }).expect(200)
}
const trio = async () => {
  const [subject, viewer, other] = [await signUp('Bố'), await signUp('Con'), await signUp('Người lạ')]
  await relate(viewer, subject)
  return { subject, viewer, other }
}

describe('access requests', () => {
  it('only a related viewer can ask; strangers, self and unknown ids are all 404', async () => {
    const { subject, viewer, other } = await trio()
    await api.post(other, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(404)
    await api.post(viewer, `/members/${viewer.userId}/access-requests`, { scopes: ['vitals'] }).expect(404)
    await api.post(viewer, `/members/me/access-requests`, { scopes: ['vitals'] }).expect(404)
    await api.post(viewer, `/members/${randomUUID()}/access-requests`, { scopes: ['vitals'] }).expect(404)
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: [] }).expect(422)
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'], status: 'approved' }).expect(422)
    expect(await migrator.accessRequest.count({ where: { requesterUserId: viewer.userId } })).toBe(0)
  })

  it('a pending request grants nothing; duplicates and already-held scopes are 409', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    const req = await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals', 'records'], message: 'Cho con xem với' }).expect(201)
    expect(req.body).toMatchObject({ status: 'pending', requesterUserId: viewer.userId, subjectId: subject.userId, scopes: ['vitals', 'records'], requesterName: 'Con', message: 'Cho con xem với' })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['meds'] }).expect(409)
    await api.post(subject, `/access-requests/${req.body.id}/decline`).expect(204)
    await share(subject, viewer, ['vitals'])
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(409) // nothing new to ask for
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals', 'meds'] }).expect(201)
  })

  it('approval gives exactly what was approved (read level); the rest of the request stays closed', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    await consent(subject).expect(200)
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals', 'records'] }).expect(201)).body
    await api.post(subject, `/access-requests/${req.id}/approve`, { scopes: ['records', 'sos'] }).expect(422) // sos was never requested
    const exp = FUTURE(86_400_000).toISOString()
    const grant = (await api.post(subject, `/access-requests/${req.id}/approve`, { scopes: ['records'], expiresAt: exp }).expect(200)).body
    expect(grant).toMatchObject({ granteeUserId: viewer.userId, scopes: ['records'], level: 'read', preset: null })
    expect(new Date(grant.expiresAt).toISOString()).toBe(exp)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    const stored = await migrator.accessRequest.findUniqueOrThrow({ where: { id: req.id } })
    expect(stored).toMatchObject({ status: 'approved', approvedScopes: ['records'] })
    expect((await rows(subject, viewer)).map((r) => [r.scope, r.source, r.accessLevel])).toEqual([['records', 'access_request', 'read']])
  })

  it('approval needs the subject’s family_sharing consent and leaves the request pending otherwise', async () => {
    const { subject, viewer } = await trio()
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    const res = await api.post(subject, `/access-requests/${req.id}/approve`, {}).expect(403)
    expect(res.body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'family_sharing' })
    expect((await migrator.accessRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('pending')
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
    await consent(subject).expect(200)
    await api.post(subject, `/access-requests/${req.id}/approve`, {}).expect(200)
  })

  it('only the subject may approve or decline, only the requester may cancel; others get 404', async () => {
    const { subject, viewer, other } = await trio()
    await consent(subject).expect(200)
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    for (const u of [viewer, other]) {
      await api.post(u, `/access-requests/${req.id}/approve`, {}).expect(404)
      await api.post(u, `/access-requests/${req.id}/decline`).expect(404)
    }
    await api.post(subject, `/access-requests/${req.id}/cancel`).expect(404)
    await api.post(other, `/access-requests/${req.id}/cancel`).expect(404)
    await api.post(subject, `/access-requests/${randomUUID()}/approve`, {}).expect(404)
    expect((await migrator.accessRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('pending')
    await api.post(viewer, `/access-requests/${req.id}/cancel`).expect(204)
    await api.post(subject, `/access-requests/${req.id}/approve`, {}).expect(409)
    await api.post(subject, `/access-requests/${req.id}/decline`).expect(409)
    await api.post(viewer, `/access-requests/${req.id}/cancel`).expect(409)
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
  })

  it('declined / replayed / expired requests cannot be approved', async () => {
    const { subject, viewer } = await trio()
    await consent(subject).expect(200)
    const a = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    await api.post(subject, `/access-requests/${a.id}/decline`).expect(204)
    await api.post(subject, `/access-requests/${a.id}/approve`, {}).expect(409)
    const b = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    await api.post(subject, `/access-requests/${b.id}/approve`, {}).expect(200)
    await api.post(subject, `/access-requests/${b.id}/approve`, {}).expect(409) // replay
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId, granteeUserId: viewer.userId } })).toBe(1)
    await api.del(subject, `/me/grants/${(await api.get(subject, '/me/grants')).body.items[0].id}`).expect(204)
    const c = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['records'] }).expect(201)).body
    await migrator.accessRequest.update({ where: { id: c.id }, data: { expiresAt: PAST(1000) } })
    expect((await api.get(subject, '/access-requests?direction=incoming&status=expired').expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([c.id])
    expect((await api.get(subject, '/access-requests?status=pending').expect(200)).body.items).toEqual([])
    await api.post(subject, `/access-requests/${c.id}/approve`, {}).expect(410)
    expect((await migrator.accessRequest.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('expired')
    await api.post(subject, `/access-requests/${c.id}/decline`).expect(409)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    const d = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['records'] }).expect(201)).body // an expired one no longer blocks a new request
    await migrator.accessRequest.update({ where: { id: d.id }, data: { expiresAt: PAST(1000) } })
    await api.post(viewer, `/access-requests/${d.id}/cancel`).expect(410)
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['records'] }).expect(201)
  })

  it('concurrent transitions: approve ∥ decline ∥ approve — exactly one wins, one grant set exists', async () => {
    const { subject, viewer } = await trio()
    await consent(subject).expect(200)
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals', 'meds'] }).expect(201)).body
    const res = await Promise.all([api.post(subject, `/access-requests/${req.id}/approve`, {}), api.post(subject, `/access-requests/${req.id}/decline`), api.post(subject, `/access-requests/${req.id}/approve`, {}), api.post(viewer, `/access-requests/${req.id}/cancel`)])
    const ok = res.filter((r) => r.status === 200 || r.status === 204)
    expect(ok).toHaveLength(1)
    expect(res.filter((r) => r.status === 409 || r.status === 404)).toHaveLength(3)
    const final = (await migrator.accessRequest.findUniqueOrThrow({ where: { id: req.id } })).status
    const granted = await migrator.accessGrant.count({ where: { subjectUserId: subject.userId, granteeUserId: viewer.userId, revokedAt: null } })
    expect(granted).toBe(final === 'approved' ? 2 : 0)
    expect((await migrator.accessGrant.findMany({ where: { subjectUserId: subject.userId } })).map((g) => g.grantSetId).filter((v, i, a) => a.indexOf(v) === i).length).toBe(final === 'approved' ? 1 : 0)
  })

  it('list isolation and filters: each side sees only its own; bad filters are 422', async () => {
    const { subject, viewer, other } = await trio()
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    expect((await api.get(subject, '/access-requests').expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([req.id])
    expect((await api.get(subject, '/access-requests?direction=outgoing').expect(200)).body.items).toEqual([])
    expect((await api.get(viewer, '/access-requests?direction=outgoing').expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([req.id])
    expect((await api.get(viewer, '/access-requests').expect(200)).body.items).toEqual([])
    for (const direction of ['incoming', 'outgoing']) expect((await api.get(other, `/access-requests?direction=${direction}`).expect(200)).body.items).toEqual([])
    await api.get(subject, '/access-requests?direction=both').expect(422)
    await api.get(subject, '/access-requests?status=weird').expect(422)
    await api.get(subject, '/access-requests?limit=5').expect(422)
  })

  it('creation is rate limited (429 + Retry-After)', async () => {
    const { subject, viewer } = await trio()
    for (let i = 0; i < 10; i++) await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(i === 0 ? 201 : 409)
    expect((await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(429)).headers['retry-after']).toBeDefined()
  })

  it('an approval for a requester who lost the relationship or was suspended is refused', async () => {
    const { subject, viewer } = await trio()
    await consent(subject).expect(200)
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'] }).expect(201)).body
    await migrator.user.update({ where: { id: viewer.userId }, data: { status: 'suspended' } })
    await api.post(subject, `/access-requests/${req.id}/approve`, {}).expect(409)
    expect((await api.get(subject, '/access-requests').expect(200)).body.items).toEqual([]) // suspended requesters are not shown
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
  })
})

describe('provider data requests', () => {
  const providerId = randomUUID()
  async function seed(subject: User, over: { expiresAt?: Date | null; windowDays?: number } = {}): Promise<string> {
    const id = randomUUID()
    await migrator.providerDataRequest.create({
      data: {
        id, providerId, providerName: 'Phòng khám Thử Nghiệm', subjectUserId: subject.userId, purposeText: 'Khám tổng quát (dữ liệu thử nghiệm)', windowDays: over.windowDays ?? 30,
        expiresAt: over.expiresAt === undefined ? FUTURE(86_400_000) : over.expiresAt,
        items: { create: [{ itemCode: 'bp', label: 'Huyết áp', scope: 'vitals', metricFilter: ['blood_pressure'] }, { itemCode: 'allergy', label: 'Dị ứng', scope: 'records' }] },
      },
    })
    return id
  }
  const respond = (u: User, id: string, body: unknown, key?: string) => api.keyed(u, `/data-requests/${id}/respond`, body, key)

  it('lists only the subject’s own requests with the exact scopes asked for', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const id = await seed(a)
    const list = (await api.get(a, '/me/data-requests').expect(200)).body.items
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id, providerId, providerName: 'Phòng khám Thử Nghiệm', scopes: ['records', 'vitals'], status: 'pending', windowDays: 30 })
    expect((await api.get(b, '/me/data-requests').expect(200)).body.items).toEqual([])
    expect((await api.get(a, '/me/data-requests?status=declined').expect(200)).body.items).toEqual([])
    await api.get(a, '/me/data-requests?status=nope').expect(422)
    await respond(b, id, { decision: 'decline' }).expect(404)
    expect((await migrator.providerDataRequest.findUniqueOrThrow({ where: { id } })).status).toBe('pending')
  })

  it('decline records the decision and grants nothing', async () => {
    const a = await signUp()
    const id = await seed(a)
    expect((await respond(a, id, { decision: 'decline' }).expect(200)).body).toMatchObject({ id, status: 'declined' })
    expect(await migrator.accessGrant.count({ where: { subjectUserId: a.userId } })).toBe(0)
    expect((await migrator.providerDataRequestItem.findMany({ where: { requestId: id } })).every((i) => i.granted === false)).toBe(true)
    await respond(a, id, { decision: 'approve' }).expect(409)
  })

  it('approve needs provider_sharing consent; then it creates provider grants limited to approved scopes and the window', async () => {
    const a = await signUp()
    const id = await seed(a)
    expect((await respond(a, id, { decision: 'approve' }).expect(403)).body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'provider_sharing' })
    await consent(a, 'provider_sharing').expect(200)
    await respond(a, id, { decision: 'approve', scopes: ['sos'] }).expect(422) // not asked for
    await respond(a, id, { decision: 'approve', scopes: [] }).expect(422)
    await respond(a, id, { decision: 'approve', expiresAt: FUTURE(40 * 86_400_000).toISOString() }).expect(422) // beyond the proposed window
    const res = await respond(a, id, { decision: 'approve' }).expect(200)
    expect(res.body).toMatchObject({ status: 'approved' })
    const g = await migrator.accessGrant.findMany({ where: { subjectUserId: a.userId }, orderBy: { scope: 'asc' } })
    expect(g.map((r) => [r.granteeType, r.granteeProviderId, r.scope, r.source, r.accessLevel])).toEqual([['provider', providerId, 'records', 'provider_data_request', 'read'], ['provider', providerId, 'vitals', 'provider_data_request', 'read']])
    expect(g.find((r) => r.scope === 'vitals')?.metricFilter).toEqual(['blood_pressure'])
    expect(g.find((r) => r.scope === 'records')?.metricFilter).toEqual([])
    const days = (g[0]!.expiresAt!.getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThanOrEqual(30)
    const mine = (await api.get(a, '/me/grants').expect(200)).body.items
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ granteeType: 'provider', granteeProviderId: providerId, granteeUserId: null, granteeName: 'Phòng khám Thử Nghiệm', scopes: ['records', 'vitals'] })
    await respond(a, id, { decision: 'approve' }).expect(409)
  })

  it('partial approval is recorded as partially_approved with per-item decisions; withdrawing consent revokes the provider grants', async () => {
    const a = await signUp()
    const id = await seed(a)
    await consent(a, 'provider_sharing').expect(200)
    expect((await respond(a, id, { decision: 'approve', scopes: ['vitals'] }).expect(200)).body.status).toBe('partially_approved')
    expect((await migrator.providerDataRequestItem.findMany({ where: { requestId: id }, orderBy: { itemCode: 'asc' } })).map((i) => [i.itemCode, i.granted])).toEqual([['allergy', false], ['bp', true]])
    expect(await migrator.accessGrant.count({ where: { subjectUserId: a.userId, revokedAt: null } })).toBe(1)
    await consent(a, 'provider_sharing', false).expect(200)
    const g = await migrator.accessGrant.findMany({ where: { subjectUserId: a.userId } })
    expect(g.every((r) => r.revokedAt !== null && r.revokeReason === 'consent_withdrawn')).toBe(true)
    expect((await api.get(a, '/me/grants').expect(200)).body.items).toEqual([])
  })

  it('an Idempotency-Key replay returns the stored answer without a second effect; a different body with the same key is rejected', async () => {
    const a = await signUp()
    const id = await seed(a)
    await consent(a, 'provider_sharing').expect(200)
    const key = randomUUID()
    const first = await respond(a, id, { decision: 'approve', scopes: ['vitals'] }, key).expect(200)
    const replay = await respond(a, id, { decision: 'approve', scopes: ['vitals'] }, key).expect(200)
    expect(replay.body).toEqual(first.body)
    expect(replay.headers['idempotent-replayed']).toBe('true')
    expect(await migrator.accessGrant.count({ where: { subjectUserId: a.userId } })).toBe(1)
    await respond(a, id, { decision: 'decline' }, key).expect(422)
  })

  it('expired requests cannot be answered (410) and concurrent answers produce one outcome', async () => {
    const a = await signUp()
    const old = await seed(a, { expiresAt: PAST(1000) })
    expect((await api.get(a, '/me/data-requests?status=expired').expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([old])
    await respond(a, old, { decision: 'decline' }).expect(410)
    expect((await migrator.providerDataRequest.findUniqueOrThrow({ where: { id: old } })).status).toBe('expired')
    await consent(a, 'provider_sharing').expect(200)
    const id = await seed(a)
    const res = await Promise.all([respond(a, id, { decision: 'approve' }), respond(a, id, { decision: 'decline' }), respond(a, id, { decision: 'approve', scopes: ['vitals'] })])
    expect(res.filter((r) => r.status === 200)).toHaveLength(1)
    expect(res.filter((r) => r.status === 409)).toHaveLength(2)
    const status = (await migrator.providerDataRequest.findUniqueOrThrow({ where: { id } })).status
    expect(await migrator.accessGrant.count({ where: { subjectUserId: a.userId, revokedAt: null } })).toBe(status === 'declined' ? 0 : status === 'approved' ? 2 : 1)
  })

  it('the database refuses what the API never does: forged responder, final states that change', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const id = await seed(a)
    await expect(migrator.providerDataRequest.update({ where: { id }, data: { status: 'declined', respondedAt: new Date(), respondedBy: b.userId } })).rejects.toThrow()
    await migrator.providerDataRequest.update({ where: { id }, data: { status: 'declined', respondedAt: new Date(), respondedBy: a.userId } })
    await expect(migrator.providerDataRequest.update({ where: { id }, data: { status: 'approved' } })).rejects.toThrow(/is final/)
  })
})

describe('consent and account state are inputs to every decision', () => {
  it('withdrawing family_sharing denies at once and revokes the grants; granting consent again does not revive them', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    await share(subject, viewer, ['vitals', 'records'])
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await consent(subject, 'family_sharing', false).expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    expect((await rows(subject, viewer)).every((r) => r.revokeReason === 'consent_withdrawn')).toBe(true)
    expect(Object.values((await api.get(viewer, `/members/${subject.userId}/access`).expect(200)).body.scopes).some(Boolean)).toBe(false)
    await consent(subject).expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403) // not revived
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }).expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    expect((await migrator.consentRecord.findMany({ where: { userId: subject.userId, purpose: 'family_sharing' } })).map((c) => c.granted)).toEqual([true, false, true]) // evidence preserved
  })

  it('consent alone is not authorization, and an unrelated purpose or an expired consent does not open anything', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    await consent(subject).expect(200)
    await consent(subject, 'ai_analysis').expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403) // consent without a grant
    await share(subject, viewer, ['vitals'])
    await consent(subject, 'family_sharing', false).expect(200)
    await consent(subject, 'ai_analysis').expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    // A newer, expired consent record means "no current consent" even if the grant row were still active.
    await consent(subject).expect(200)
    await rawGrantRow(subject, viewer)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await migrator.consentRecord.create({ data: { userId: subject.userId, purpose: 'family_sharing', purposeVersion: 0, granted: true, expiresAt: PAST(1000), source: 'settings', recordedAt: FUTURE(1000) } })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
  })

  it('a suspended or deletion-pending SUBJECT is unreachable (404) and comes back unchanged when active again', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    await share(subject, viewer, ['vitals'])
    for (const status of ['suspended', 'deletion_pending']) {
      await migrator.user.update({ where: { id: subject.userId }, data: { status } })
      await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(404)
      await api.get(viewer, `/members/${subject.userId}/access`).expect(404)
      expect((await api.get(viewer, '/family/members').expect(200)).body.items).toHaveLength(1)
      await api.get(viewer, `/family/members/${subject.userId}`).expect(404)
    }
    await migrator.user.update({ where: { id: subject.userId }, data: { status: 'active' } })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
  })

  it('a suspended or deletion-pending ACTOR is refused by the policy even with a still-valid token', async () => {
    const { subject, viewer } = await trio()
    await share(subject, viewer, ['vitals'])
    for (const status of ['suspended', 'deletion_pending']) {
      await migrator.user.update({ where: { id: viewer.userId }, data: { status } })
      await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(401)
      await api.get(viewer, `/members/${viewer.userId}/health-profile`).expect(401) // not even their own through this route
      await api.get(viewer, '/family/members').expect(401)
      await api.put(viewer, `/me/grants/users/${subject.userId}`, { scopes: ['vitals'] }).expect(401)
    }
  })

  it('unauthenticated and tampered credentials get 401 everywhere', async () => {
    const { subject } = await trio()
    const routes = [`/members/${subject.userId}/health-profile`, `/members/${subject.userId}/medical-history`, `/members/${subject.userId}/access`, '/family/members', '/family/invitations', '/me/grants', '/access-requests', '/me/data-requests']
    for (const r of routes) {
      await request(app.getHttpServer()).get(`/api/v1${r}`).expect(401)
      await request(app.getHttpServer()).get(`/api/v1${r}`).set(bearer('x.y.z')).expect(401)
    }
    await request(app.getHttpServer()).post('/api/v1/family/invitations').set('Idempotency-Key', randomUUID()).send({ phone: '+84900000003', relationLabel: 'x', direction: 'i_care_for_them' }).expect(401)
  })
})

async function rawGrantRow(subject: User, viewer: User): Promise<void> {
  // The earlier withdrawal revoked the grant; the API creates a fresh one.
  await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }).expect(200)
}

describe('isolation: IDOR / BOLA, existence leakage and field-level disclosure', () => {
  it('substituting another member’s id never works and is indistinguishable from an unknown id', async () => {
    const [victim, viewer, ally, stranger] = [await signUp('Nạn nhân'), await signUp('Con'), await signUp('Bố'), await signUp('Lạ')]
    await fillProfile(victim)
    await fillProfile(ally)
    await relate(viewer, ally)
    await share(ally, viewer, ['vitals', 'records'])
    const paths = (id: string) => [`/members/${id}/health-profile`, `/members/${id}/medical-history`, `/members/${id}/access`, `/family/members/${id}`, `/family/members/${id}/permissions`]
    for (let i = 0; i < 5; i++) {
      const real = (await api.get(viewer, paths(victim.userId)[i] as string).expect(404)).body
      const ghost = (await api.get(viewer, paths(randomUUID())[i] as string).expect(404)).body
      const upper = (await api.get(viewer, (paths(victim.userId)[i] as string).replace(victim.userId, victim.userId.toUpperCase())).expect(404)).body
      const strip = (b: Record<string, unknown>) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'instance' && k !== 'requestId'))
      const [r, g, u] = [strip(real), strip(ghost), strip(upper)]
      expect(r).toEqual(g)
      expect(u).toEqual(g)
      expect(JSON.stringify(r)).not.toMatch(/Nạn nhân|172|Penicillin/) // `instance`/`requestId` are random hex and may contain "172": compare the stripped body
    }
    // The ally's data is reachable only through the grant, with either id spelling.
    await api.get(viewer, `/members/${ally.userId.toUpperCase()}/health-profile`).expect(200)
    // `me` and identity come from the token; a spoofed query/header changes nothing.
    expect((await api.get(viewer, `/members/me/health-profile?userId=${ally.userId}&actorId=${ally.userId}`).set('X-User-Id', ally.userId).set('X-Test-User', ally.userId).expect(200)).body.memberId).toBe(viewer.userId)
    await api.get(stranger, `/members/${ally.userId}/health-profile`).expect(404)
    await api.get(viewer, '/members/not-a-uuid/health-profile').expect(422)
    await api.get(viewer, `/members/${ally.userId}/health-profile/extra`).expect(404)
  })

  it('lists are filtered by the same decision: only my relationships, never someone else’s', async () => {
    const [a, b, c, d] = [await signUp('A'), await signUp('B'), await signUp('C'), await signUp('D')]
    await relate(a, b)
    await relate(c, d)
    const mineA = (await api.get(a, '/family/members').expect(200)).body.items.map((m: { displayName: string }) => m.displayName)
    expect(mineA).toEqual(['A', 'B'])
    expect((await api.get(c, '/family/members').expect(200)).body.items.map((m: { displayName: string }) => m.displayName)).toEqual(['C', 'D'])
    expect((await api.get(b, '/family/members').expect(200)).body.items.map((m: { displayName: string }) => m.displayName)).toEqual(['B']) // the subject does not see who may be granted access as a "member"
    await api.get(a, `/family/members/${d.userId}`).expect(404)
    expect((await api.get(a, '/family/members/me').expect(200)).body).toMatchObject({ memberId: a.userId, displayName: 'A', redacted: [] })
  })

  it('field-level disclosure: contact (phone) only with the contact scope, never in lists, and audited', async () => {
    const { subject, viewer } = await trio()
    await share(subject, viewer, ['summary'])
    const noContact = (await api.get(viewer, `/family/members/${subject.userId}`).expect(200)).body
    expect(noContact).toMatchObject({ contact: null, access: { scopes: ['summary'] } })
    expect(noContact.redacted).not.toContain('summary')
    expect(noContact.redacted).toContain('contact')
    expect(JSON.stringify(noContact)).not.toContain(subject.phone)
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['summary', 'contact'] }).expect(200)
    expect((await api.get(viewer, `/family/members/${subject.userId}`).expect(200)).body.contact).toEqual({ phone: subject.phone })
    expect(JSON.stringify((await api.get(viewer, '/family/members').expect(200)).body)).not.toContain(subject.phone)
    const log = await audit({ action: 'data.family_member.read', subjectUserId: subject.userId })
    expect(log).toHaveLength(1)
    expect(json(log)).not.toContain(subject.phone)
  })

  it('the health-profile view contains only the documented fields', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    await share(subject, viewer, ['vitals'])
    expect(Object.keys((await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)).body).sort()).toEqual(['activityLevel', 'alcohol', 'bloodType', 'goals', 'heightCm', 'memberId', 'preferredProviderId', 'redacted', 'smoking', 'updatedAt'])
  })
})

describe('revocation takes effect for the next request, whatever Redis holds', () => {
  it('survives a Redis flush in both directions (PostgreSQL is the source of truth)', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    const g = (await share(subject, viewer, ['vitals'])).body
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await resetRedis(redis)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    await resetRedis(redis)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
  })

  it('reads started after a revocation committed are all denied, even in parallel', async () => {
    const { subject, viewer } = await trio()
    const g = (await share(subject, viewer, ['vitals'])).body
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    const res = await Promise.all(Array.from({ length: 12 }, () => api.get(viewer, `/members/${subject.userId}/health-profile`)))
    expect(res.every((r) => r.status === 403)).toBe(true)
  })

  it('revoke ∥ replace ∥ remove on one pair never errors, never leaves a duplicate active scope, and never grants after removal', async () => {
    const { subject, viewer } = await trio()
    const g = (await share(subject, viewer, ['vitals', 'records'])).body
    const res = await Promise.all([api.del(subject, `/me/grants/${g.id}`), api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }), api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['records'] }), api.del(subject, `/family/members/${viewer.userId}`)])
    expect(res.every((r) => [200, 204, 404].includes(r.status))).toBe(true)
    const active = await migrator.accessGrant.findMany({ where: { subjectUserId: subject.userId, granteeUserId: viewer.userId, revokedAt: null } })
    expect(new Set(active.map((r) => r.scope)).size).toBe(active.length)
    if (res[3]!.status === 204) {
      // Removal committed: whatever ran after it must have failed, and nothing may remain active.
      expect(await migrator.careRelationship.count({ where: { viewerUserId: viewer.userId, subjectUserId: subject.userId, status: 'active' } })).toBe(0)
      expect(active).toHaveLength(0)
      await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(404)
    }
  })

  it('consent withdrawal ∥ grant creation (repeated): a withdrawn consent never leaves an active grant behind', async () => {
    const { subject, viewer } = await trio()
    for (let i = 0; i < 6; i++) {
      await consent(subject).expect(200)
      const [put, wd] = await Promise.all([api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals', 'records'] }), consent(subject, 'family_sharing', false)])
      expect([200, 403]).toContain(put.status)
      expect(wd.status).toBe(200)
      expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId, revokedAt: null } })).toBe(0)
    }
  })

  it('suspending the subject mid-session denies the next read; no permission lives in the token', async () => {
    const { subject, viewer } = await trio()
    await share(subject, viewer, ['vitals'])
    const payload = JSON.parse(Buffer.from(viewer.access.split('.')[1] as string, 'base64url').toString('utf8')) as Record<string, unknown>
    expect(Object.keys(payload).filter((k) => /scope|grant|perm|member|subject|role_in|access/i.test(k))).toEqual([])
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await migrator.user.update({ where: { id: subject.userId }, data: { status: 'suspended' } })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(404)
  })
})

describe('audit trail', () => {
  it('records an allowed read of another member (actor, subject, scope, grant ref) without any health value', async () => {
    const { subject, viewer } = await trio()
    await fillProfile(subject)
    const g = (await share(subject, viewer, ['vitals', 'records'])).body
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(200)
    const [p, m] = await audit({ actorUserId: viewer.userId, action: { startsWith: 'data.' } })
    expect(p).toMatchObject({ action: 'data.health_profile.read', outcome: 'allowed', actorType: 'user', subjectUserId: subject.userId, scope: 'vitals', resourceType: 'health_profile' })
    expect(m).toMatchObject({ action: 'data.medical_history.read', scope: 'records' })
    expect((p!.details as Record<string, string>).grantSets).toBe(g.id)
    const dump = json([p, m])
    // Structural (a substring match flakes on random ids such as "…a4a21722-…"): the audit rows carry no profile VALUE and no unexpected detail key.
    const leaves = (v: unknown): unknown[] => (v !== null && typeof v === 'object' ? Object.values(v as object).flatMap(leaves) : [v])
    const values = leaves([p, m])
    expect(values).not.toContain(172)
    expect(values).not.toContain('A+')
    expect(values.filter((v) => typeof v === 'string' && /b(penicillin|never)b/i.test(v))).toEqual([])
    expect(Object.keys(p!.details as object).sort()).toEqual(['basis', 'grantSets'])
    expect(Object.keys(m!.details as object).sort()).toEqual(['basis', 'grantSets'])
    expect(dump).not.toMatch(/eyJ|passw|Bearer/i)
    expect(p!.ipHash).toBeTruthy()
    // Reading your own data through the member route is not "access by another".
    await api.get(subject, `/members/${subject.userId}/health-profile`).expect(200)
    await api.get(subject, '/members/me/medical-history').expect(200)
    expect(await audit({ actorUserId: subject.userId, action: { startsWith: 'data.' } })).toHaveLength(0)
  })

  it('the subject sees accesses and denied attempts in /me/access-log, and only there', async () => {
    const { subject, viewer, other } = await trio()
    await share(subject, viewer, ['vitals'])
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    await api.get(other, `/members/${subject.userId}/medical-history`).expect(404)
    const mine = (await api.get(subject, '/me/access-log').expect(200)).body.items
    expect(mine.map((i: { action: string; outcome: string; scope: string }) => [i.action, i.outcome, i.scope])).toEqual([['data.medical_history.denied', 'denied', 'records'], ['data.health_profile.read', 'allowed', 'vitals']])
    expect(mine[1]).toMatchObject({ actorName: 'Con', actorType: 'user' })
    expect(Object.keys(mine[1]).sort()).toEqual(['action', 'actorName', 'actorType', 'at', 'outcome', 'scope'])
    expect((await api.get(viewer, '/me/access-log').expect(200)).body.items).toEqual([]) // the viewer's own reads are not "access to their data"
    expect((await api.get(other, '/me/access-log').expect(200)).body.items).toEqual([])
  })

  it('denials are bounded: repeated probing writes one audit row per window, and unrelated probing writes none', async () => {
    const { subject, viewer, other } = await trio()
    for (let i = 0; i < 6; i++) await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    expect(await audit({ actorUserId: viewer.userId, action: 'data.health_profile.denied' })).toHaveLength(1)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403) // a different resource gets its own row
    expect(await audit({ actorUserId: viewer.userId, action: { startsWith: 'data.' } })).toHaveLength(2)
    for (let i = 0; i < 6; i++) await api.get(other, `/members/${subject.userId}/health-profile`).expect(404)
    expect(await audit({ actorUserId: other.userId, action: { startsWith: 'data.' } })).toHaveLength(0)
    await resetRedis(redis) // Redis lost: the next denial is written again rather than skipped, and still only once
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    expect(await audit({ actorUserId: viewer.userId, action: 'data.health_profile.denied' })).toHaveLength(2)
  })

  it('grant, request, relationship and consent changes are recorded with ids only (no message text, phone or scopes’ data)', async () => {
    const { subject, viewer } = await trio()
    await consent(subject).expect(200)
    const req = (await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['vitals'], message: 'BÍ-MẬT-LỜI-NHẮN' }).expect(201)).body
    await api.post(subject, `/access-requests/${req.id}/approve`, {}).expect(200)
    const g = (await api.get(subject, '/me/grants').expect(200)).body.items[0]
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    await api.del(subject, `/family/members/${viewer.userId}`).expect(204)
    const actions = (await audit({ OR: [{ actorUserId: subject.userId }, { actorUserId: viewer.userId }], action: { not: { startsWith: 'auth.' } } })).map((a) => a.action)
    for (const a of ['family.invitation.created', 'family.invitation.accepted', 'consent.record.granted', 'access.request.created', 'access.request.approved', 'access.grant.revoked', 'family.relationship.removed']) expect(actions).toContain(a)
    const dump = json(await audit({ action: { startsWith: 'access.' } })) + json(await audit({ action: { startsWith: 'family.' } }))
    expect(dump).not.toContain('BÍ-MẬT-LỜI-NHẮN')
    expect(dump).not.toContain(viewer.phone)
    expect(dump).not.toContain(subject.phone)
  })

  it('the audit log is append-only for every role', async () => {
    const { subject, viewer } = await trio()
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await expect(migrator.auditLog.deleteMany({ where: { actorUserId: viewer.userId } })).rejects.toThrow(/append-only/)
    await expect(db.auditLog.updateMany({ where: { actorUserId: viewer.userId }, data: { outcome: 'allowed' } })).rejects.toThrow()
  })
})
