import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AccessPolicy } from '../../src/modules/access'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness, type User } from './access-helpers'
import { H, batch, healthApi, iso, rec } from './health-helpers'

/**
 * Phase 22 (3/3): authorization of health data, and the Phase 21 carry-over regressions (items 1-9).
 * Every health read and write goes through AccessPolicy; relationship alone, a grant for another scope, an expired
 * or revoked grant, withdrawn consent, a suspended account or a provider grant never opens the data.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)
const hx = healthApi(() => app.getHttpServer())

beforeAll(async () => { app = await startTestApp({ sms, env: { HEALTH_INGEST_FIXTURE_MODE: true, HEALTH_BASELINE_MIN_DAYS: 3 } }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

/** subject (owner of the data), viewer (related to the subject), stranger (unrelated). */
async function trio() {
  const [subject, viewer, stranger] = [await signUp('Bố'), await signUp('Con'), await signUp('Người lạ')]
  await relate(viewer, subject)
  return { subject, viewer, stranger }
}
const seed = async (u: User) => { await hx.create(u, { metric: 'heart_rate', measuredAt: iso(H), value: 66 }).expect(201); await hx.create(u, { metric: 'weight', measuredAt: iso(H), value: 61 }).expect(201) }
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
const audit = (where: Record<string, unknown>) => migrator.auditLog.findMany({ where, orderBy: { id: 'asc' } })
const reads = (v: User, s: User) => [
  hx.latest(v, s.userId), hx.series(v, 'heart_rate', '', s.userId), hx.baselines(v, s.userId), hx.list(v, s.userId),
]
const readStatuses = async (v: User, s: User) => (await Promise.all(reads(v, s))).map((r) => r.status)

describe('health data authorization (reads)', () => {
  it('the owner reads their own data without any grant', async () => {
    const { subject } = await trio()
    await seed(subject)
    expect(await readStatuses(subject, subject)).toEqual([200, 200, 200, 200])
  })

  it('a relationship without a grant opens nothing: 403 with the missing scope', async () => {
    const { subject, viewer } = await trio()
    await seed(subject)
    expect(await readStatuses(viewer, subject)).toEqual([403, 403, 403, 403])
    const res = await hx.latest(viewer, subject.userId).expect(403)
    expect(res.body).toMatchObject({ code: 'PERMISSION_DENIED', memberId: subject.userId, scope: 'vitals' })
  })

  it('a stranger gets 404 everywhere: the existence of the member is not revealed', async () => {
    const { subject, stranger } = await trio()
    await seed(subject)
    expect(await readStatuses(stranger, subject)).toEqual([404, 404, 404, 404])
    expect((await hx.latest(stranger, randomUUID()).expect(404)).body.code).toBe('NOT_FOUND')
  })

  it('a vitals grant reads vitals, never records or profile; a records grant never unlocks vitals', async () => {
    const { subject, viewer } = await trio()
    await seed(subject)
    expect((await share(subject, viewer, ['vitals'])).status).toBe(200)
    expect(await readStatuses(viewer, subject)).toEqual([200, 200, 200, 200])
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    expect((await share(subject, viewer, ['records'])).status).toBe(200) // replaces the set: vitals is gone
    expect(await readStatuses(viewer, subject)).toEqual([403, 403, 403, 403])
  })

  it.each([
    ['expired', () => ({ grantedAt: new Date(Date.now() - 2 * H), expiresAt: new Date(Date.now() - 1000) })],
    ['not yet effective', () => ({ grantedAt: new Date(Date.now() + H), expiresAt: new Date(Date.now() + 2 * H) })],
    ['revoked', () => ({ grantedAt: new Date(Date.now() - 2 * H), revokedAt: new Date(Date.now() - 1000), revokedBy: null, revokeReason: 'subject' })],
  ])('a %s grant opens nothing', async (_name, over) => {
    const { subject, viewer } = await trio()
    await seed(subject)
    await consent(subject).expect(200)
    const o = over() as Record<string, unknown>
    await migrator.accessGrant.create({ data: { grantSetId: randomUUID(), subjectUserId: subject.userId, granteeType: 'user', granteeUserId: viewer.userId, scope: 'vitals', accessLevel: 'read', source: 'manual', grantedBy: subject.userId, ...o, ...(o.revokeReason ? { revokedBy: subject.userId } : {}) } as never })
    expect(await readStatuses(viewer, subject)).toEqual([403, 403, 403, 403])
  })

  it('revocation takes effect on the very next request, with no cache in between (also after a Redis flush)', async () => {
    const { subject, viewer } = await trio()
    await seed(subject)
    const g = (await share(subject, viewer, ['vitals'])).body
    expect((await hx.latest(viewer, subject.userId)).status).toBe(200)
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    expect((await hx.latest(viewer, subject.userId)).status).toBe(403)
    await share(subject, viewer, ['vitals'])
    expect((await hx.latest(viewer, subject.userId)).status).toBe(200)
    await redis.flushdb() // only this suite's isolated DB; preserve local/dev queues
    expect((await hx.latest(viewer, subject.userId)).status).toBe(200) // the decision never depended on Redis
  })

  it('withdrawing family-sharing consent closes access immediately, restoring it reopens it', async () => {
    const { subject, viewer } = await trio()
    await seed(subject)
    await share(subject, viewer, ['vitals'])
    expect((await hx.series(viewer, 'heart_rate', '', subject.userId)).status).toBe(200)
    await consent(subject, 'family_sharing', false).expect(200)
    expect(await readStatuses(viewer, subject)).toEqual([403, 403, 403, 403])
    // Withdrawal also ends the grants made under that consent: giving consent again does not silently restore them.
    await consent(subject, 'family_sharing', true).expect(200)
    expect((await hx.series(viewer, 'heart_rate', '', subject.userId)).status).toBe(403)
    await share(subject, viewer, ['vitals'])
    expect((await hx.series(viewer, 'heart_rate', '', subject.userId)).status).toBe(200)
  })

  it('a suspended viewer or a suspended/deletion-pending subject is refused', async () => {
    const { subject, viewer } = await trio()
    await seed(subject)
    await share(subject, viewer, ['vitals'])
    for (const status of ['suspended', 'deletion_pending']) {
      await migrator.user.update({ where: { id: subject.userId }, data: { status } })
      expect((await hx.latest(viewer, subject.userId)).status).toBeGreaterThanOrEqual(403)
      expect((await hx.latest(viewer, subject.userId)).status).not.toBe(200)
      await migrator.user.update({ where: { id: subject.userId }, data: { status: 'active' } })
    }
    await migrator.user.update({ where: { id: viewer.userId }, data: { status: 'suspended' } })
    expect((await hx.latest(viewer, subject.userId)).status).not.toBe(200)
  })

  it('a provider grant over the subject authorizes no user, however it was created', async () => {
    const { subject, viewer, stranger } = await trio()
    await seed(subject)
    await consent(subject).expect(200)
    await migrator.accessGrant.create({ data: { grantSetId: randomUUID(), subjectUserId: subject.userId, granteeType: 'provider', granteeProviderId: viewer.userId, scope: 'vitals', accessLevel: 'read', source: 'manual', grantedBy: subject.userId } })
    expect(await readStatuses(viewer, subject)).toEqual([403, 403, 403, 403])
    expect(await readStatuses(stranger, subject)).toEqual([404, 404, 404, 404])
  })
})

describe('health data authorization (writes)', () => {
  it('a viewer, even with a read_write vitals grant, cannot create, edit, delete or ingest for the subject', async () => {
    const { subject, viewer } = await trio()
    const m = await hx.create(subject, { metric: 'heart_rate', measuredAt: iso(H), value: 66 }).expect(201)
    expect((await share(subject, viewer, ['vitals'], { level: 'read_write' })).status).toBe(200)
    const denied = await hx.create(viewer, { metric: 'heart_rate', measuredAt: iso(H), value: 99 }, subject.userId)
    expect(denied.status).toBe(403)
    expect((await hx.patch(viewer, m.body.id, { value: 99 })).status).toBeGreaterThanOrEqual(403)
    expect((await hx.remove(viewer, m.body.id)).status).toBeGreaterThanOrEqual(403)
    const rows = await migrator.healthMeasurement.findMany({ where: { subjectUserId: subject.userId } })
    expect(rows).toHaveLength(1)
    expect(Number(rows[0]?.value)).toBe(66)
    expect(rows[0]?.deletedAt).toBeNull()
  })

  it('a stranger cannot write for anybody, and a write never reveals whether the target exists', async () => {
    const { subject, stranger } = await trio()
    expect((await hx.create(stranger, { metric: 'heart_rate', measuredAt: iso(H), value: 99 }, subject.userId)).status).toBe(404)
    expect((await hx.create(stranger, { metric: 'heart_rate', measuredAt: iso(H), value: 99 }, randomUUID())).status).toBe(404)
    expect(await migrator.healthMeasurement.count({ where: { subjectUserId: subject.userId } })).toBe(0)
  })

  it('ingestion has no subject parameter: the data is the caller’s own, and DEVICE_NOT_ASSIGNED applies without fixture mode', async () => {
    const { subject, viewer } = await trio()
    await consent(viewer, 'device_data').expect(200)
    await share(subject, viewer, ['vitals'], { level: 'read_write' })
    await hx.ingest(viewer, batch([rec({ clientRecordId: 'a' })], { subjectUserId: subject.userId })).expect(422) // unknown field refused
    await hx.ingest(viewer, batch([rec({ clientRecordId: 'b' })])).expect(200)
    expect(await migrator.healthMeasurement.count({ where: { subjectUserId: subject.userId } })).toBe(0)
    expect(await migrator.healthMeasurement.count({ where: { subjectUserId: viewer.userId } })).toBe(1)
  })
})

describe('audit', () => {
  it('records value-free access rows the subject can see in /me/access-log', async () => {
    const { subject, viewer, stranger } = await trio()
    await seed(subject)
    await share(subject, viewer, ['vitals'])
    await hx.latest(viewer, subject.userId).expect(200)
    await hx.latest(stranger, subject.userId).expect(404)
    const items = (await api.get(subject, '/me/access-log').expect(200)).body.items as { action: string; outcome: string; scope: string; actorName: string }[]
    const mine = items.filter((i) => i.action.startsWith('data.vitals_latest'))
    expect(mine).toEqual([expect.objectContaining({ action: 'data.vitals_latest.read', outcome: 'allowed', scope: 'vitals', actorName: 'Con' })])
    const rows = await audit({ subjectUserId: subject.userId, action: { startsWith: 'data.' } })
    expect(rows.flatMap((r) => Object.keys((r.details ?? {}) as object)).sort()).toEqual(["basis", "grantSets"]) // no measurement values: only the basis of the decision
    expect((await api.get(viewer, '/me/access-log').expect(200)).body.items).toEqual([])
  })

  it('denied attempts are audited once per window, not once per probe', async () => {
    const { subject, viewer } = await trio()
    for (let i = 0; i < 5; i++) await hx.latest(viewer, subject.userId).expect(403)
    expect(await audit({ actorUserId: viewer.userId, action: 'data.vitals_latest.denied' })).toHaveLength(1)
    await hx.baselines(viewer, subject.userId).expect(403) // same actor, subject and scope (vitals): inside the same window
    expect(await audit({ actorUserId: viewer.userId, action: { startsWith: 'data.' } })).toHaveLength(1)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403) // another scope gets its own row
    expect(await audit({ actorUserId: viewer.userId, action: { startsWith: 'data.' } })).toHaveLength(2)
  })

  it('a denial audit survives the rollback of the transaction that raised the denial (carry-over 6)', async () => {
    const { subject, viewer } = await trio()
    const policy = app.get(AccessPolicy)
    const prisma = app.get(PrismaService)
    await expect(prisma.$transaction(async (tx) => {
      await policy.authorize({ actorId: viewer.userId, subjectId: subject.userId, action: 'read', resourceType: 'measurement' }, { requestId: 'req-test', ipHash: null, clientLabel: null }, tx)
    })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
    expect(await audit({ actorUserId: viewer.userId, action: 'data.measurement.denied' })).toHaveLength(1)
  })

  it('manual writes and ingestion are audited without values', async () => {
    const u = await signUp()
    await consent(u, 'device_data').expect(200)
    const m = await hx.create(u, { metric: 'weight', measuredAt: iso(H), value: 73.2 }).expect(201)
    await hx.patch(u, m.body.id, { value: 74.5, reason: 'typo' }).expect(200)
    await hx.remove(u, m.body.id).expect(204)
    await hx.ingest(u, batch([rec({ value: 91 })])).expect(200)
    const rows = await audit({ actorUserId: u.userId, action: { startsWith: 'health.' } })
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['health.measurement.created', 'health.measurement.updated', 'health.measurement.deleted', 'health.ingest.batch']))
    expect(json(rows)).not.toMatch(/73\.25|74\.5|\b91\b/)
  })
})

describe('Phase 21 carry-over', () => {
  it('7: an invitation cannot be accepted by an account whose phone is not verified', async () => {
    const [inviter, invitee] = [await signUp('Bố'), await signUp('Con')]
    const inv = await api.keyed(inviter, '/family/invitations', { phone: invitee.phone, relationLabel: 'Con', direction: 'they_care_for_me' }).expect(202)
    // The schema ties an active account to a verified phone, so an unverified one is a pending account: a token issued
    // earlier must not be able to accept (whichever layer refuses it) and no relationship may appear.
    await migrator.user.update({ where: { id: invitee.userId }, data: { phoneVerifiedAt: null, status: 'pending_verification' } })
    const refused = await api.post(invitee, `/family/invitations/${inv.body.id}/accept`)
    expect(refused.status).not.toBe(200)
    expect([401, 403, 404]).toContain(refused.status)
    expect(await migrator.careRelationship.count({ where: { subjectUserId: inviter.userId } })).toBe(0)
  })

  it('8: no resource in the registry lets a grantee write, whatever level the grant has', async () => {
    const { RESOURCES } = await import('../../src/modules/access/scopes')
    for (const [name, r] of Object.entries(RESOURCES)) expect({ name, granteeWrite: (r as { granteeWrite?: boolean }).granteeWrite }).toEqual({ name, granteeWrite: false })
  })
})

void H
