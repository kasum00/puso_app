import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { RateLimiter, type RateLimitRule } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { normalizePhone, type RequestContext } from '../auth'

import { GrantsService } from './grants.service'
import { AccessPolicy } from './policy'
import { SCOPES, type AccessLevel, type Scope } from './scopes'
import type { InvitationCreateBody } from './schemas'

export const INVITATION_TTL_DAYS = 7
export const MAX_PENDING_INVITATIONS = 20
const INVITE_RATE: RateLimitRule = { name: 'family_invite_user_day', limit: 10, windowMs: 24 * 60 * 60_000 }

export interface InvitationView {
  id: string
  direction: 'i_care_for_them' | 'they_care_for_me'
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled'
  expiresAt: string
  relationLabel: string
  counterpartName: string | null
  createdAt: string
}

export interface FamilyMemberView {
  memberId: string
  displayName: string
  relationLabel: string | null
  avatarUrl: string | null
  access: { scopes: Scope[]; level: AccessLevel; expiresAt: string | null }
  status: null
  device: null
  contact: { phone: string } | null
  redacted: Scope[]
}

type InviteRow = Awaited<ReturnType<PrismaService['familyInvitation']['findFirstOrThrow']>>

@Injectable()
export class FamilyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly policy: AccessPolicy,
    private readonly grants: GrantsService,
    private readonly limiter: RateLimiter,
  ) {}

  private view(i: InviteRow, now: Date, counterpartName: string | null): InvitationView {
    const status = i.status === 'pending' && i.expiresAt.getTime() <= now.getTime() ? 'expired' : (i.status as InvitationView['status'])
    return { id: i.id, direction: i.direction as InvitationView['direction'], status, expiresAt: i.expiresAt.toISOString(), relationLabel: i.relationLabel, counterpartName, createdAt: i.createdAt.toISOString() }
  }

  private async ownPhone(tx: Tx, userId: string): Promise<{ phone: string; verified: boolean }> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { status: true, phoneE164: true, phoneVerifiedAt: true } })
    if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED')
    return { phone: u.phoneE164, verified: u.phoneVerifiedAt !== null }
  }

  /**
   * Always answers the same way whether or not the invited phone number belongs to an account: the
   * only exceptions concern the CALLER's own existing relationships, which they already know.
   */
  async createInvitation(inviterId: string, body: InvitationCreateBody, ctx: RequestContext): Promise<InvitationView> {
    const phone = normalizePhone(body.phone)
    if (!phone) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'phone', message: 'Số điện thoại không hợp lệ' }] })
    await this.limiter.consume(INVITE_RATE, inviterId)
    const now = this.clock.now()
    return this.prisma.$transaction(async (tx) => {
      const own = await this.ownPhone(tx, inviterId)
      if (own.phone === phone) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'phone', message: 'Không thể tự mời chính mình' }] })
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invite:${inviterId}`}, 0))`
      // An expired pending invitation would otherwise block a new one through the pending-unique index.
      await tx.familyInvitation.updateMany({ where: { inviterUserId: inviterId, status: 'pending', expiresAt: { lte: now } }, data: { status: 'expired', decidedAt: now } })
      const existing = await tx.familyInvitation.findFirst({ where: { inviterUserId: inviterId, inviteePhoneE164: phone, status: 'pending' } })
      if (existing) return this.view(existing, now, null)
      const invitee = await tx.user.findUnique({ where: { phoneE164: phone }, select: { id: true } })
      if (invitee) {
        const [viewer, subject] = body.direction === 'i_care_for_them' ? [inviterId, invitee.id] : [invitee.id, inviterId]
        const rel = await tx.careRelationship.findFirst({ where: { viewerUserId: viewer, subjectUserId: subject, status: 'active' }, select: { id: true } })
        if (rel) throw new AppError('CONFLICT', 'Quan hệ này đã tồn tại')
      }
      const pending = await tx.familyInvitation.count({ where: { inviterUserId: inviterId, status: 'pending' } })
      if (pending >= MAX_PENDING_INVITATIONS) throw new AppError('LIMIT_REACHED', 'Đã đạt số lời mời đang chờ tối đa')
      const row = await tx.familyInvitation.create({
        data: { inviterUserId: inviterId, inviteePhoneE164: phone, relationLabel: body.relationLabel, direction: body.direction, message: body.message ?? null, expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000), createdAt: now },
      })
      await this.audit.record({
        action: 'family.invitation.created', outcome: 'allowed', actorType: 'user', actorUserId: inviterId, subjectUserId: inviterId,
        resourceType: 'family_invitation', resourceId: row.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { direction: body.direction },
      }, tx)
      return this.view(row, now, null)
    })
  }

  async listInvitations(userId: string): Promise<{ sent: InvitationView[]; received: InvitationView[] }> {
    const now = this.clock.now()
    const me = await this.prisma.user.findUnique({ where: { id: userId }, select: { phoneE164: true, phoneVerifiedAt: true, status: true } })
    if (!me || me.status !== 'active') throw new AppError('UNAUTHENTICATED')
    const [sent, received] = await Promise.all([
      this.prisma.familyInvitation.findMany({ where: { inviterUserId: userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
      me.phoneVerifiedAt
        ? this.prisma.familyInvitation.findMany({ where: { inviteePhoneE164: me.phoneE164, status: { not: 'cancelled' }, inviter: { status: 'active' } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100, include: { inviter: { select: { profile: { select: { fullName: true } } } } } })
        : Promise.resolve([]),
    ])
    return {
      sent: sent.map((i) => this.view(i, now, null)),
      received: received.map((i) => this.view(i, now, i.inviter.profile?.fullName ?? null)),
    }
  }

  /** Locks the invitation row for the invited, verified caller; anything else is a 404 (no oracle). */
  private async lockForInvitee(tx: Tx, userId: string, id: string): Promise<InviteRow> {
    const own = await this.ownPhone(tx, userId)
    if (!own.verified) throw notFound()
    const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM family_invitations WHERE id = ${id}::uuid AND invitee_phone_e164 = ${own.phone} AND status <> 'cancelled' FOR UPDATE`
    if (!row) throw notFound()
    return tx.familyInvitation.findFirstOrThrow({ where: { id } })
  }

  /** Expires a stale pending invitation and reports it AFTER the commit (a throw would roll the update back). */
  async accept(userId: string, id: string, ctx: RequestContext): Promise<FamilyMemberView> {
    const now = this.clock.now()
    const out = await this.prisma.$transaction(async (tx) => {
      const inv = await this.lockForInvitee(tx, userId, id)
      if (inv.status !== 'pending') throw new AppError('CONFLICT', 'Lời mời đã được xử lý')
      if (inv.expiresAt.getTime() <= now.getTime()) {
        await tx.familyInvitation.update({ where: { id }, data: { status: 'expired', decidedAt: now } })
        return { expired: true as const }
      }
      const inviter = await tx.user.findUnique({ where: { id: inv.inviterUserId }, select: { id: true, status: true, profile: { select: { fullName: true } } } })
      if (!inviter || inviter.status !== 'active') throw notFound()
      const [viewer, subject] = inv.direction === 'i_care_for_them' ? [inv.inviterUserId, userId] : [userId, inv.inviterUserId]
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`rel:${viewer}:${subject}`}, 0))`
      const dup = await tx.careRelationship.findFirst({ where: { viewerUserId: viewer, subjectUserId: subject, status: 'active' }, select: { id: true } })
      if (dup) throw new AppError('CONFLICT', 'Quan hệ này đã tồn tại')
      const rel = await tx.careRelationship.create({ data: { viewerUserId: viewer, subjectUserId: subject, relationLabel: inv.relationLabel, createdViaInvitationId: inv.id, createdAt: now } })
      await tx.familyInvitation.update({ where: { id }, data: { status: 'accepted', decidedAt: now, acceptedBy: userId } })
      await this.audit.record({
        action: 'family.invitation.accepted', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: subject,
        resourceType: 'care_relationship', resourceId: rel.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { direction: inv.direction, inviter: inv.inviterUserId },
      }, tx)
      // An accepted relationship grants NOTHING: the subject must still share scopes explicitly.
      return { expired: false as const, member: { memberId: inviter.id, displayName: inviter.profile?.fullName ?? 'Người dùng PUSO', relationLabel: inv.relationLabel } }
    }).catch((e: unknown) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'Quan hệ này đã tồn tại')
      throw e
    })
    if (out.expired) throw new AppError('INVITATION_EXPIRED')
    return { ...out.member, avatarUrl: null, access: { scopes: [], level: 'read', expiresAt: null }, status: null, device: null, contact: null, redacted: [...SCOPES] }
  }

  async decline(userId: string, id: string, ctx: RequestContext): Promise<void> {
    const now = this.clock.now()
    const expired = await this.prisma.$transaction(async (tx) => {
      const inv = await this.lockForInvitee(tx, userId, id)
      if (inv.status !== 'pending') throw new AppError('CONFLICT', 'Lời mời đã được xử lý')
      if (inv.expiresAt.getTime() <= now.getTime()) {
        await tx.familyInvitation.update({ where: { id }, data: { status: 'expired', decidedAt: now } })
        return true
      }
      await tx.familyInvitation.update({ where: { id }, data: { status: 'declined', decidedAt: now } })
      await this.audit.record({
        action: 'family.invitation.declined', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
        resourceType: 'family_invitation', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
      }, tx)
      return false
    })
    if (expired) throw new AppError('INVITATION_EXPIRED')
  }

  async cancel(userId: string, id: string, ctx: RequestContext): Promise<void> {
    const now = this.clock.now()
    await this.prisma.$transaction(async (tx) => {
      await this.ownPhone(tx, userId)
      const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM family_invitations WHERE id = ${id}::uuid AND inviter_user_id = ${userId}::uuid FOR UPDATE`
      if (!row) throw notFound()
      const inv = await tx.familyInvitation.findFirstOrThrow({ where: { id } })
      if (inv.status !== 'pending') throw new AppError('CONFLICT', 'Lời mời đã được xử lý')
      await tx.familyInvitation.update({ where: { id }, data: { status: 'cancelled', decidedAt: now } })
      await this.audit.record({
        action: 'family.invitation.cancelled', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
        resourceType: 'family_invitation', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
      }, tx)
    })
  }

  private selfView(userId: string, name: string): FamilyMemberView {
    return { memberId: userId, displayName: name, relationLabel: null, avatarUrl: null, access: { scopes: [...SCOPES], level: 'read_write', expiresAt: null }, status: null, device: null, contact: null, redacted: [] }
  }

  /**
   * The caller plus everyone they have an active relationship with. A relationship alone reveals only
   * the display name and the relation label; every scope not granted is listed in `redacted`.
   * `status` and `device` stay null until the telemetry phases exist. Phone numbers are only on the
   * detail operation (and audited there).
   */
  async list(userId: string): Promise<{ items: FamilyMemberView[] }> {
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } })
    if (!actor || actor.status !== 'active') throw new AppError('UNAUTHENTICATED')
    const [me, access] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId }, select: { fullName: true } }),
      this.policy.effectiveAccess(userId),
    ])
    const profiles = await this.prisma.userProfile.findMany({ where: { userId: { in: access.map((a) => a.subjectId) } }, select: { userId: true, fullName: true } })
    const names = new Map(profiles.map((p) => [p.userId, p.fullName]))
    return {
      items: [
        this.selfView(userId, me?.fullName ?? 'Tôi'),
        ...access.map((a): FamilyMemberView => ({
          memberId: a.subjectId, displayName: names.get(a.subjectId) ?? 'Người dùng PUSO', relationLabel: a.relationLabel, avatarUrl: null,
          access: { scopes: a.scopes, level: a.level, expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null },
          status: null, device: null, contact: null, redacted: SCOPES.filter((s) => !a.scopes.includes(s)),
        })),
      ],
    }
  }

  async get(userId: string, memberId: string, ctx: RequestContext): Promise<FamilyMemberView> {
    if (memberId === userId) {
      const me = await this.prisma.userProfile.findUnique({ where: { userId }, select: { fullName: true } })
      return this.selfView(userId, me?.fullName ?? 'Tôi')
    }
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } })
    if (!actor || actor.status !== 'active') throw new AppError('UNAUTHENTICATED')
    return this.prisma.$transaction(async (tx) => {
      const [a] = await this.policy.effectiveAccess(userId, memberId, tx)
      if (!a) throw notFound()
      const subject = await tx.user.findUnique({ where: { id: memberId }, select: { phoneE164: true, profile: { select: { fullName: true } } } })
      if (!subject) throw notFound()
      const showContact = a.scopes.includes('contact')
      if (showContact) {
        await this.audit.record({
          action: 'data.family_member.read', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: memberId,
          resourceType: 'family_member', resourceId: memberId, scope: 'contact', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
          details: { grantSets: a.grantSetIds.join(',') },
        }, tx)
      }
      return {
        memberId, displayName: subject.profile?.fullName ?? 'Người dùng PUSO', relationLabel: a.relationLabel, avatarUrl: null,
        access: { scopes: a.scopes, level: a.level, expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null },
        status: null, device: null, contact: showContact ? { phone: subject.phoneE164 } : null, redacted: SCOPES.filter((s) => !a.scopes.includes(s)),
      }
    })
  }

  /** Either side may end a relationship; the viewer's grants end with it, in the same transaction. */
  async remove(userId: string, otherId: string, ctx: RequestContext): Promise<void> {
    if (otherId === userId) throw notFound()
    const now = this.clock.now()
    await this.prisma.$transaction(async (tx) => {
      const me = await tx.user.findUnique({ where: { id: userId }, select: { status: true } })
      if (!me || me.status !== 'active') throw new AppError('UNAUTHENTICATED')
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pair:${[userId, otherId].sort().join(':')}`}, 0))`
      const rels = await tx.careRelationship.findMany({
        where: { status: 'active', OR: [{ viewerUserId: userId, subjectUserId: otherId }, { viewerUserId: otherId, subjectUserId: userId }] },
      })
      if (rels.length === 0) throw notFound()
      // Order matters (see grantsLock): open requests first (row locks), the subject's grants lock last.
      for (const rel of rels) {
        await tx.accessRequest.updateMany({ where: { requesterUserId: rel.viewerUserId, subjectUserId: rel.subjectUserId, status: 'pending' }, data: { status: 'cancelled', decidedAt: now } })
      }
      for (const rel of rels) {
        await this.grants.lockGrants(tx, rel.subjectUserId)
        await tx.careRelationship.update({ where: { id: rel.id }, data: { status: 'removed', removedAt: now, removedBy: userId } })
        // The viewer loses access in the same transaction: grants revoked, open requests already cancelled.
        const revoked = await this.grants.revoke(tx, { subjectUserId: rel.subjectUserId, granteeUserId: rel.viewerUserId, granteeType: 'user' }, 'relationship_removed', userId)
        await this.audit.record({
          action: 'family.relationship.removed', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: rel.subjectUserId,
          resourceType: 'care_relationship', resourceId: rel.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
          details: { revokedGrantRows: revoked, removedBySubject: rel.subjectUserId === userId },
        }, tx)
      }
    })
  }
}
