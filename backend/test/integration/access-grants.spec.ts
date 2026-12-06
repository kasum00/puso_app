import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AccessPolicy } from '../../src/modules/access'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness, type User } from './access-helpers'

/**
 * Phase 21 (1/2): invitations, relationships, grants, presets and the policy decision — against real
 * Postgres + Redis. Data is synthetic. Authorization is asserted on BEHAVIOUR (status, body, and what
 * was or was not written), not on implementation details.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const db = new PrismaClient() // puso_app
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const h = harness(() => app, sms)
const { signUp, api, consent, relate, share } = h

beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await db.$disconnect(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const PAST = (ms: number) => new Date(Date.now() - ms)
const rows = (subject: User, grantee: User) => migrator.accessGrant.findMany({ where: { subjectUserId: subject.userId, granteeUserId: grantee.userId }, orderBy: [{ grantedAt: 'asc' }, { scope: 'asc' }] })
async function fillProfile(u: User): Promise<void> {
  await api.put(u, '/me/health-profile', { heightCm: 172.5, bloodType: 'A+', smoking: 'never' }).expect(200)
  await api.put(u, '/me/medical-history', { items: [{ category: 'allergy', label: 'Penicillin' }] }).expect(200)
}
/** Inserts a grant row the API cannot create (past, future-effective, expired), as a restored backup or clock skew could. */
async function rawGrant(subject: User, grantee: User, scope: string, over: Partial<{ grantedAt: Date; expiresAt: Date | null; revokedAt: Date | null }> = {}): Promise<void> {
  await migrator.accessGrant.create({
    data: {
      grantSetId: randomUUID(), subjectUserId: subject.userId, granteeType: 'user', granteeUserId: grantee.userId, scope, accessLevel: 'read', source: 'manual',
      grantedBy: subject.userId, grantedAt: over.grantedAt ?? PAST(3_600_000), expiresAt: over.expiresAt === undefined ? null : over.expiresAt,
      ...(over.revokedAt ? { revokedAt: over.revokedAt, revokedBy: subject.userId, revokeReason: 'subject' } : {}),
    },
  })
}

describe('family invitations and relationships', () => {
  it('invitation → accept creates a relationship that grants NOTHING', async () => {
    const [father, son] = [await signUp('Bố'), await signUp('Con')]
    await fillProfile(father)
    const invId = await relate(son, father)
    expect((await migrator.familyInvitation.findUniqueOrThrow({ where: { id: invId } })).status).toBe('accepted')
    expect(await migrator.careRelationship.count({ where: { viewerUserId: son.userId, subjectUserId: father.userId, status: 'active' } })).toBe(1)
    expect(await migrator.accessGrant.count({ where: { subjectUserId: father.userId } })).toBe(0)

    const summary = (await api.get(son, `/members/${father.userId}/access`).expect(200)).body
    expect(summary).toMatchObject({ memberId: father.userId, isSelf: false, relationship: 'Con', level: null })
    expect(Object.values(summary.scopes).every((v) => v === false)).toBe(true)
    const denied = await api.get(son, `/members/${father.userId}/health-profile`).expect(403)
    expect(denied.body).toMatchObject({ code: 'PERMISSION_DENIED', memberId: father.userId, scope: 'vitals' })
    expect(JSON.stringify(denied.body)).not.toMatch(/172|A\+/)
    const list = (await api.get(son, '/family/members').expect(200)).body.items
    expect(list).toHaveLength(2)
    expect(list[1]).toMatchObject({ memberId: father.userId, displayName: 'Bố', relationLabel: 'Con', access: { scopes: [], level: 'read' }, status: null, device: null, contact: null })
    expect(list[1].redacted).toHaveLength(10)
  })

  it('create answers identically whether or not the invited phone has an account (no enumeration)', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const known = await api.keyed(a, '/family/invitations', { phone: b.phone, relationLabel: 'Bạn', direction: 'i_care_for_them' }).expect(202)
    const unknown = await api.keyed(a, '/family/invitations', { phone: '+84900000001', relationLabel: 'Bạn', direction: 'i_care_for_them' }).expect(202)
    expect(Object.keys(known.body).sort()).toEqual(Object.keys(unknown.body).sort())
    expect(known.body).toMatchObject({ status: 'pending', counterpartName: null })
    expect(unknown.body).toMatchObject({ status: 'pending', counterpartName: null })
  })

  it('rejects self-invitation, bad phone, unknown direction and mass-assigned fields', async () => {
    const a = await signUp()
    await api.keyed(a, '/family/invitations', { phone: a.phone, relationLabel: 'Tôi', direction: 'i_care_for_them' }).expect(422)
    await api.keyed(a, '/family/invitations', { phone: 'abc', relationLabel: 'x', direction: 'i_care_for_them' }).expect(422)
    await api.keyed(a, '/family/invitations', { phone: '+84900000002', relationLabel: 'x', direction: 'sideways' }).expect(422)
    await api.keyed(a, '/family/invitations', { phone: '+84900000002', relationLabel: 'x', direction: 'i_care_for_them', inviterUserId: randomUUID(), status: 'accepted' }).expect(422)
    expect(await migrator.familyInvitation.count({ where: { inviterUserId: a.userId } })).toBe(0)
  })

  it('a repeated invitation to the same phone returns the same pending one; related users get 409', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const body = { phone: b.phone, relationLabel: 'Con', direction: 'i_care_for_them' }
    const first = await api.keyed(a, '/family/invitations', body).expect(202)
    const again = await api.keyed(a, '/family/invitations', body).expect(202)
    expect(again.body.id).toBe(first.body.id)
    await api.post(b, `/family/invitations/${first.body.id}/accept`).expect(200)
    await api.keyed(a, '/family/invitations', body).expect(409)
  })

  it('only the invited phone owner can accept or decline; everyone else gets 404', async () => {
    const [inviter, invitee, stranger] = [await signUp(), await signUp(), await signUp()]
    const inv = await api.keyed(inviter, '/family/invitations', { phone: invitee.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    await api.post(stranger, `/family/invitations/${inv.body.id}/accept`).expect(404)
    await api.post(stranger, `/family/invitations/${inv.body.id}/decline`).expect(404)
    await api.post(inviter, `/family/invitations/${inv.body.id}/accept`).expect(404) // the inviter cannot accept their own invitation
    await api.post(invitee, `/family/invitations/${randomUUID()}/accept`).expect(404)
    expect(await migrator.careRelationship.count({ where: { OR: [{ viewerUserId: stranger.userId }, { subjectUserId: stranger.userId }] } })).toBe(0)
    expect((await api.get(stranger, '/family/invitations').expect(200)).body).toEqual({ sent: [], received: [] })
    const mine = (await api.get(invitee, '/family/invitations').expect(200)).body
    expect(mine.received).toHaveLength(1)
    expect(mine.received[0]).toMatchObject({ id: inv.body.id, counterpartName: inviter.name, status: 'pending' })
    expect(JSON.stringify(mine)).not.toContain(inviter.phone)
  })

  it('direction decides who is the viewer: i_care_for_them makes the INVITER the viewer', async () => {
    const [viewerInviter, subjectInvitee] = [await signUp('Con'), await signUp('Bố')]
    const inv = await api.keyed(viewerInviter, '/family/invitations', { phone: subjectInvitee.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    await api.post(subjectInvitee, `/family/invitations/${inv.body.id}/accept`).expect(200)
    const rel = await migrator.careRelationship.findFirstOrThrow({ where: { createdViaInvitationId: inv.body.id } })
    expect(rel).toMatchObject({ viewerUserId: viewerInviter.userId, subjectUserId: subjectInvitee.userId })
    await api.get(subjectInvitee, `/members/${viewerInviter.userId}/health-profile`).expect(404) // not the viewer of the inviter
    await api.get(viewerInviter, `/members/${subjectInvitee.userId}/health-profile`).expect(403) // related, nothing granted
  })

  it('accept twice → 409; decline/cancel lifecycle; cancelled invitations vanish for the invitee', async () => {
    const [a, b, c] = [await signUp(), await signUp(), await signUp()]
    const i1 = await api.keyed(a, '/family/invitations', { phone: b.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    await api.post(b, `/family/invitations/${i1.body.id}/accept`).expect(200)
    await api.post(b, `/family/invitations/${i1.body.id}/accept`).expect(409)
    await api.post(b, `/family/invitations/${i1.body.id}/decline`).expect(409)
    await api.del(a, `/family/invitations/${i1.body.id}`).expect(409)

    const i2 = await api.keyed(a, '/family/invitations', { phone: c.phone, relationLabel: 'Bạn', direction: 'i_care_for_them' }).expect(202)
    await api.del(c, `/family/invitations/${i2.body.id}`).expect(404) // not the sender
    await api.del(a, `/family/invitations/${i2.body.id}`).expect(204)
    await api.post(c, `/family/invitations/${i2.body.id}/accept`).expect(404)
    expect((await api.get(c, '/family/invitations').expect(200)).body.received).toEqual([])
    expect((await api.get(a, '/family/invitations').expect(200)).body.sent.map((i: { status: string }) => i.status).sort()).toEqual(['accepted', 'cancelled'])

    const i3 = await api.keyed(c, '/family/invitations', { phone: a.phone, relationLabel: 'Bạn', direction: 'they_care_for_me' }).expect(202)
    await api.post(a, `/family/invitations/${i3.body.id}/decline`).expect(204)
    await api.post(a, `/family/invitations/${i3.body.id}/accept`).expect(409)
    expect(await migrator.careRelationship.count({ where: { OR: [{ viewerUserId: c.userId }, { subjectUserId: c.userId }] } })).toBe(0)
  })

  it('an expired invitation cannot be accepted (410) and becomes expired; the sender may invite again', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const inv = await api.keyed(a, '/family/invitations', { phone: b.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    await migrator.familyInvitation.update({ where: { id: inv.body.id }, data: { expiresAt: PAST(1000) } })
    expect((await api.get(b, '/family/invitations').expect(200)).body.received[0].status).toBe('expired')
    await api.post(b, `/family/invitations/${inv.body.id}/accept`).expect(410)
    expect((await migrator.familyInvitation.findUniqueOrThrow({ where: { id: inv.body.id } })).status).toBe('expired')
    expect(await migrator.careRelationship.count({ where: { subjectUserId: b.userId } })).toBe(0)
    const fresh = await api.keyed(a, '/family/invitations', { phone: b.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    expect(fresh.body.id).not.toBe(inv.body.id)
  })

  it('concurrent accepts of one invitation create exactly one relationship', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const inv = await api.keyed(a, '/family/invitations', { phone: b.phone, relationLabel: 'Con', direction: 'i_care_for_them' }).expect(202)
    const res = await Promise.all([1, 2, 3].map(() => api.post(b, `/family/invitations/${inv.body.id}/accept`)))
    expect(res.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect(await migrator.careRelationship.count({ where: { createdViaInvitationId: inv.body.id } })).toBe(1)
  })

  it('removal by either party ends access in the same transaction and cancels open requests', async () => {
    const [subject, viewer] = [await signUp('Bố'), await signUp('Con')]
    await fillProfile(subject)
    await relate(viewer, subject)
    expect((await share(subject, viewer, ['vitals', 'records'])).status).toBe(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['meds'] }).expect(201)
    await api.del(subject, `/family/members/${viewer.userId}`).expect(204)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(404)
    await api.get(viewer, `/members/${subject.userId}/access`).expect(404)
    await api.del(subject, `/family/members/${viewer.userId}`).expect(404)
    expect((await rows(subject, viewer)).every((g) => g.revokedAt !== null && g.revokeReason === 'relationship_removed')).toBe(true)
    expect((await migrator.accessRequest.findMany({ where: { subjectUserId: subject.userId } })).map((q) => q.status)).toEqual(['cancelled'])
    expect((await api.get(subject, '/me/grants').expect(200)).body.items).toEqual([])
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }).expect(404) // a removed relationship does not revive
    await relate(viewer, subject)
    await api.del(viewer, `/family/members/${subject.userId}`).expect(204) // the viewer may leave as well
    expect(await migrator.careRelationship.count({ where: { status: 'active', OR: [{ viewerUserId: viewer.userId }, { subjectUserId: viewer.userId }] } })).toBe(0)
  })

  it('a stranger cannot remove a relationship and learns nothing', async () => {
    const [subject, viewer, stranger] = [await signUp(), await signUp(), await signUp()]
    await relate(viewer, subject)
    await api.del(stranger, `/family/members/${subject.userId}`).expect(404)
    await api.del(stranger, `/family/members/${randomUUID()}`).expect(404)
    await api.del(stranger, '/family/members/me').expect(404)
    expect(await migrator.careRelationship.count({ where: { status: 'active', subjectUserId: subject.userId } })).toBe(1)
  })

  it('limits: creation is rate limited (429 + Retry-After) and pending invitations are capped (LIMIT_REACHED)', async () => {
    const a = await signUp()
    const send = (n: number) => api.keyed(a, '/family/invitations', { phone: `+8490100${String(1000 + n)}`, relationLabel: 'x', direction: 'i_care_for_them' })
    for (let i = 0; i < 10; i++) await send(i).expect(202)
    expect((await send(10).expect(429)).headers['retry-after']).toBeDefined()
    await resetRedis(redis)
    for (let i = 10; i < 20; i++) await send(i).expect(202)
    await resetRedis(redis)
    expect((await send(20).expect(409)).body.code).toBe('LIMIT_REACHED')
  })
})

describe('grants, presets and the policy decision', () => {
  let subject: User, viewer: User, other: User
  beforeEach(async () => {
    ;[subject, viewer, other] = [await signUp('Bố'), await signUp('Con'), await signUp('Người lạ')]
    await fillProfile(subject)
    await relate(viewer, subject)
  })

  it('needs family_sharing consent: without it no grant can be created (403 CONSENT_REQUIRED)', async () => {
    const res = await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }).expect(403)
    expect(res.body).toMatchObject({ code: 'CONSENT_REQUIRED', purpose: 'family_sharing' })
    await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(403)
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
  })

  it('a valid grant opens exactly the granted scope: vitals → health-profile yes, medical-history no', async () => {
    const g = await share(subject, viewer, ['vitals'])
    expect(g.status).toBe(200)
    expect(g.body).toMatchObject({ granteeType: 'user', granteeUserId: viewer.userId, granteeName: 'Con', scopes: ['vitals'], level: 'read', preset: null, expiresAt: null })
    const ok = await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    expect(ok.body).toMatchObject({ memberId: subject.userId, heightCm: 172.5, bloodType: 'A+', redacted: [] })
    const no = await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    expect(no.body).toMatchObject({ code: 'PERMISSION_DENIED', scope: 'records' })
    expect(JSON.stringify(no.body)).not.toContain('Penicillin')
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals', 'records'] }).expect(200)
    expect((await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(200)).body.items[0]).toMatchObject({ label: 'Penicillin', category: 'allergy' })
    const summary = (await api.get(viewer, `/members/${subject.userId}/access`).expect(200)).body
    expect(summary.scopes).toMatchObject({ vitals: true, records: true, meds: false, sos: false })
    expect(summary.level).toBe('read')
    expect((await api.get(viewer, `/family/members/${subject.userId}/permissions`).expect(200)).body).toEqual(summary)
  })

  it('PUT replaces: the previous grant set is revoked as "replaced" and the new set id differs', async () => {
    const first = (await share(subject, viewer, ['vitals', 'records'])).body
    const second = (await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['records'] }).expect(200)).body
    expect(second.id).not.toBe(first.id)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(200)
    const all = await rows(subject, viewer)
    expect(all.filter((g) => g.revokedAt === null).map((g) => g.scope)).toEqual(['records'])
    expect(all.filter((g) => g.revokeReason === 'replaced').map((g) => g.scope).sort()).toEqual(['records', 'vitals'])
    expect((await api.get(subject, '/me/grants').expect(200)).body.items).toHaveLength(1)
  })

  it('validation: unknown scope, wildcard, duplicates, empty, bad level, past/too-far expiry, extra fields', async () => {
    await consent(subject).expect(200)
    const put = (b: unknown) => api.put(subject, `/me/grants/users/${viewer.userId}`, b)
    await put({ scopes: ['admin'] }).expect(422)
    await put({ scopes: ['*'] }).expect(422)
    await put({ scopes: ['vitals', 'vitals'] }).expect(422)
    await put({ scopes: [] }).expect(422)
    await put({ scopes: ['vitals'], level: 'admin' }).expect(422)
    await put({ scopes: ['vitals'], expiresAt: new Date(Date.now() - 1000).toISOString() }).expect(422)
    await put({ scopes: ['vitals'], expiresAt: new Date(Date.now() + 11 * 365 * 86_400_000).toISOString() }).expect(422)
    await put({ scopes: ['vitals'], grantedBy: other.userId }).expect(422)
    await put({ scopes: ['vitals'], granteeUserId: other.userId, subjectUserId: other.userId }).expect(422)
    await api.put(subject, '/me/grants/users/not-a-uuid', { scopes: ['vitals'] }).expect(422)
    expect(await migrator.accessGrant.count({ where: { subjectUserId: subject.userId } })).toBe(0)
  })

  it('the grantee must be a related, active user; self and strangers are 404', async () => {
    await consent(subject).expect(200)
    await api.put(subject, `/me/grants/users/${other.userId}`, { scopes: ['vitals'] }).expect(404)
    await api.put(subject, `/me/grants/users/${subject.userId}`, { scopes: ['vitals'] }).expect(404)
    await api.put(subject, `/me/grants/users/${randomUUID()}`, { scopes: ['vitals'] }).expect(404)
    await migrator.user.update({ where: { id: viewer.userId }, data: { status: 'suspended' } })
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'] }).expect(404)
  })

  it('there is no delegation or escalation: a grantee cannot grant, revoke or widen anyone else’s data', async () => {
    const g = (await share(subject, viewer, ['vitals'])).body
    // The viewer "granting" acts on the viewer's OWN data only; the subject's data stays unreachable for others.
    await relate(other, viewer)
    await consent(viewer).expect(200)
    await api.put(viewer, `/me/grants/users/${other.userId}`, { scopes: ['vitals'] }).expect(200)
    await api.get(other, `/members/${subject.userId}/health-profile`).expect(404)
    await api.get(other, `/members/${viewer.userId}/health-profile`).expect(200)
    await api.del(viewer, `/me/grants/${g.id}`).expect(404)
    const req = await api.post(viewer, `/members/${subject.userId}/access-requests`, { scopes: ['records'] }).expect(201)
    await api.post(viewer, `/access-requests/${req.body.id}/approve`, {}).expect(404) // the requester cannot approve their own request
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    await api.post(subject, `/access-requests/${req.body.id}/approve`, {}).expect(200)
    expect((await rows(subject, viewer)).every((r) => r.accessLevel === 'read')).toBe(true) // approvals never create write access
  })

  it('presets expand to explicit scope rows (snapshot): rows carry scopes, never a reference to the definition', async () => {
    await consent(subject).expect(200)
    const g = (await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'emergency' }).expect(200)).body
    expect(g).toMatchObject({ preset: 'emergency', scopes: ['contact', 'sos'], level: 'read' })
    const stored = await rows(subject, viewer)
    expect(stored.map((r) => r.scope).sort()).toEqual(['contact', 'sos'])
    expect(stored.every((r) => r.source === 'preset' && r.presetId === 'emergency')).toBe(true)
    expect((await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full' }).expect(200)).body.scopes).toHaveLength(10)
    await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'everything' }).expect(422)
    await api.post(subject, `/me/grants/users/${viewer.userId}/preset`, { preset: 'full', scopes: ['vitals'] }).expect(422)
  })

  it('policy: write needs read_write; unknown actions/resources are denied; self is allowed; stranger is not_found', async () => {
    await share(subject, viewer, ['vitals'])
    const policy = app.get(AccessPolicy)
    const base = { actorId: viewer.userId, subjectId: subject.userId }
    expect(await policy.decide({ ...base, action: 'read', resourceType: 'health_profile' })).toMatchObject({ effect: 'allow', basis: 'grant' })
    expect(await policy.decide({ ...base, action: 'write', resourceType: 'health_profile' })).toMatchObject({ effect: 'deny', reason: 'insufficient_level' })
    expect(await policy.decide({ ...base, action: 'delete', resourceType: 'health_profile' })).toMatchObject({ effect: 'deny', reason: 'unknown_action' })
    expect(await policy.decide({ ...base, action: 'read', resourceType: 'vitals_series' })).toMatchObject({ effect: 'deny', reason: 'unknown_resource' })
    expect(await policy.decide({ ...base, action: 'read', resourceType: '' })).toMatchObject({ effect: 'deny', reason: 'unknown_resource' })
    expect(await policy.decide({ ...base, action: 'read', resourceType: 'medical_history' })).toMatchObject({ effect: 'deny', reason: 'no_grant' })
    expect(await policy.decide({ actorId: other.userId, subjectId: subject.userId, action: 'read', resourceType: 'health_profile' })).toMatchObject({ effect: 'deny', reason: 'no_relationship', disclose: 'not_found' })
    expect(await policy.decide({ actorId: subject.userId, subjectId: subject.userId, action: 'read', resourceType: 'medical_history' })).toMatchObject({ effect: 'allow', basis: 'self' })
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'], level: 'read_write' }).expect(200)
    // BD-46: a read_write grant records the level, but no resource lets a grantee write (no approved family-write flow yet).
    expect(await policy.decide({ ...base, action: 'write', resourceType: 'health_profile' })).toMatchObject({ effect: 'deny' })
    expect((await api.get(viewer, `/members/${subject.userId}/access`).expect(200)).body.level).toBe('read_write')
  })

  it('expired, revoked and not-yet-effective grants give no access; an API expiry is honoured', async () => {
    await consent(subject).expect(200)
    await rawGrant(subject, viewer, 'vitals', { grantedAt: PAST(7_200_000), expiresAt: PAST(1000) })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await migrator.accessGrant.updateMany({ where: { subjectUserId: subject.userId }, data: { revokedAt: new Date(), revokedBy: subject.userId, revokeReason: 'subject' } })
    await rawGrant(subject, viewer, 'vitals', { revokedAt: PAST(5000) })
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await rawGrant(subject, viewer, 'records', { grantedAt: new Date(Date.now() + 3_600_000), expiresAt: new Date(Date.now() + 7_200_000) })
    await api.get(viewer, `/members/${subject.userId}/medical-history`).expect(403)
    expect((await api.get(subject, '/me/grants').expect(200)).body.items).toEqual([])
    await api.put(subject, `/me/grants/users/${viewer.userId}`, { scopes: ['vitals'], expiresAt: new Date(Date.now() + 1500).toISOString() }).expect(200)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await new Promise((r) => setTimeout(r, 1700))
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
  })

  it('rows are append-and-revoke: the database refuses edits, deletes and a non-subject grantor for every role', async () => {
    const g = (await share(subject, viewer, ['vitals'])).body
    const row = await migrator.accessGrant.findFirstOrThrow({ where: { grantSetId: g.id } })
    await expect(migrator.accessGrant.update({ where: { id: row.id }, data: { scope: 'records' } })).rejects.toThrow(/only revocation may update/)
    await expect(migrator.accessGrant.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() + 9e9) } })).rejects.toThrow()
    await expect(migrator.accessGrant.delete({ where: { id: row.id } })).rejects.toThrow(/never deleted/)
    await expect(db.accessGrant.delete({ where: { id: row.id } })).rejects.toThrow()
    await expect(migrator.accessGrant.create({ data: { grantSetId: randomUUID(), subjectUserId: subject.userId, granteeType: 'user', granteeUserId: viewer.userId, scope: 'summary', source: 'manual', grantedBy: viewer.userId } })).rejects.toThrow() // granted_by must be the subject
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    await expect(migrator.accessGrant.update({ where: { id: row.id }, data: { revokedAt: null, revokeReason: null } })).rejects.toThrow(/revoked grant cannot change/)
  })

  it('DELETE /me/grants/{id} is effective for the very next request; repeated or foreign ids are 404', async () => {
    const g = (await share(subject, viewer, ['vitals'])).body
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.del(other, `/me/grants/${g.id}`).expect(404)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(200)
    await api.del(subject, `/me/grants/${g.id}`).expect(204)
    await api.get(viewer, `/members/${subject.userId}/health-profile`).expect(403)
    await api.del(subject, `/me/grants/${g.id}`).expect(404)
    await api.del(subject, `/me/grants/${randomUUID()}`).expect(404)
    await api.del(subject, '/me/grants/xyz').expect(422)
  })

  it('/me/grants lists only what the caller shares', async () => {
    await share(subject, viewer, ['vitals'])
    expect((await api.get(viewer, '/me/grants').expect(200)).body.items).toEqual([])
    expect((await api.get(other, '/me/grants').expect(200)).body.items).toEqual([])
    const mine = (await api.get(subject, '/me/grants').expect(200)).body.items
    expect(mine).toHaveLength(1)
    expect(mine[0].granteeName).toBe('Con')
  })
})
