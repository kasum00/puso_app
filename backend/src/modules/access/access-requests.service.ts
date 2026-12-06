import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { RateLimiter, type RateLimitRule } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { GrantsService, type GrantView } from './grants.service'
import { AccessPolicy } from './policy'
import { SCOPES, isScope, type AccessLevel, type Scope } from './scopes'
import type { AccessRequestApproveBody, AccessRequestCreateBody } from './schemas'

export const ACCESS_REQUEST_TTL_DAYS = 30
const REQUEST_RATE: RateLimitRule = { name: 'access_request_user_day', limit: 10, windowMs: 24 * 60 * 60_000 }

export interface AccessRequestView {
  id: string
  requesterName: string
  requesterUserId: string
  subjectId: string
  scopes: Scope[]
  status: 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired'
  message: string | null
  createdAt: string
}

export interface AccessSummaryView {
  memberId: string
  isSelf: boolean
  relationship: string | null
  scopes: Record<Scope, boolean>
  level: AccessLevel | null
  expiresAt: string | null
}

type ReqRow = Awaited<ReturnType<PrismaService['accessRequest']['findFirstOrThrow']>>
const allScopes = (v: boolean): Record<Scope, boolean> => Object.fromEntries(SCOPES.map((s) => [s, v])) as Record<Scope, boolean>

@Injectable()
export class AccessRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly policy: AccessPolicy,
    private readonly grants: GrantsService,
    private readonly limiter: RateLimiter,
  ) {}

  private view(r: ReqRow, requesterName: string, now: Date): AccessRequestView {
    const status = r.status === 'pending' && r.expiresAt.getTime() <= now.getTime() ? 'expired' : (r.status as AccessRequestView['status'])
    return { id: r.id, requesterName, requesterUserId: r.requesterUserId, subjectId: r.subjectUserId, scopes: r.scopes.filter(isScope), status, message: r.message, createdAt: r.createdAt.toISOString() }
  }

  /** What the subject currently shares with the caller. Self sees everything; a stranger sees a 404. */
  async summary(actorId: string, subjectId: string): Promise<AccessSummaryView> {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { status: true } })
    if (!actor || actor.status !== 'active') throw new AppError('UNAUTHENTICATED')
    if (actorId === subjectId) return { memberId: subjectId, isSelf: true, relationship: null, scopes: allScopes(true), level: 'read_write', expiresAt: null }
    const [a] = await this.policy.effectiveAccess(actorId, subjectId)
    if (!a) throw notFound()
    const scopes = allScopes(false)
    for (const s of a.scopes) scopes[s] = true
    return { memberId: subjectId, isSelf: false, relationship: a.relationLabel, scopes, level: a.scopes.length > 0 ? a.level : null, expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null }
  }

  async create(requesterId: string, subjectId: string, body: AccessRequestCreateBody, ctx: RequestContext): Promise<AccessRequestView> {
    if (requesterId === subjectId) throw notFound()
    await this.limiter.consume(REQUEST_RATE, requesterId)
    const now = this.clock.now()
    return this.prisma.$transaction(async (tx) => {
      await this.grants.requireActive(tx, requesterId)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`areq:${requesterId}:${subjectId}`}, 0))`
      const [a] = await this.policy.effectiveAccess(requesterId, subjectId, tx)
      if (!a) throw notFound() // no active relationship (or subject unavailable): same answer as "no such member"
      const wanted = [...new Set(body.scopes)]
      await tx.accessRequest.updateMany({ where: { requesterUserId: requesterId, subjectUserId: subjectId, status: 'pending', expiresAt: { lte: now } }, data: { status: 'expired', decidedAt: now } })
      if (await tx.accessRequest.findFirst({ where: { requesterUserId: requesterId, subjectUserId: subjectId, status: 'pending' }, select: { id: true } })) throw new AppError('CONFLICT', 'Đã có yêu cầu đang chờ')
      if (wanted.every((s) => a.scopes.includes(s))) throw new AppError('CONFLICT', 'Bạn đã có các quyền này')
      const row = await tx.accessRequest.create({ data: { requesterUserId: requesterId, subjectUserId: subjectId, scopes: wanted, message: body.message ?? null, createdAt: now, expiresAt: new Date(now.getTime() + ACCESS_REQUEST_TTL_DAYS * 86_400_000) } })
      const me = await tx.userProfile.findUnique({ where: { userId: requesterId }, select: { fullName: true } })
      await this.audit.record({
        action: 'access.request.created', outcome: 'allowed', actorType: 'user', actorUserId: requesterId, subjectUserId: subjectId,
        resourceType: 'access_request', resourceId: row.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { scopes: wanted.join(',') },
      }, tx)
      return this.view(row, me?.fullName ?? 'Người dùng PUSO', now)
    })
  }

  async list(userId: string, direction: 'incoming' | 'outgoing', status?: string): Promise<{ items: AccessRequestView[] }> {
    const now = this.clock.now()
    const me = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } })
    if (!me || me.status !== 'active') throw new AppError('UNAUTHENTICATED')
    const stale = { status: 'pending', expiresAt: { lte: now } } as const
    const statusWhere: Prisma.AccessRequestWhereInput =
      status === 'pending' ? { status: 'pending', expiresAt: { gt: now } }
      : status === 'expired' ? { OR: [{ status: 'expired' }, stale] }
      : status ? { status } : {}
    const rows = await this.prisma.accessRequest.findMany({
      where: { ...(direction === 'incoming' ? { subjectUserId: userId, requester: { status: 'active' } } : { requesterUserId: userId }), ...statusWhere },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
      include: { requester: { select: { profile: { select: { fullName: true } } } } },
    })
    return { items: rows.map((r) => this.view(r, r.requester.profile?.fullName ?? 'Người dùng PUSO', now)) }
  }

  private async lock(tx: Tx, id: string, by: { subject?: string; requester?: string }): Promise<ReqRow> {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text FROM access_requests WHERE id = ${id}::uuid
        AND (${by.subject ?? null}::uuid IS NULL OR subject_user_id = ${by.subject ?? null}::uuid)
        AND (${by.requester ?? null}::uuid IS NULL OR requester_user_id = ${by.requester ?? null}::uuid) FOR UPDATE`
    if (!row) throw notFound()
    return tx.accessRequest.findFirstOrThrow({ where: { id } })
  }

  /** Transitions are serialized by the row lock: of two concurrent decisions exactly one wins, the other gets 409. */
  async approve(subjectId: string, id: string, body: AccessRequestApproveBody, ctx: RequestContext): Promise<GrantView> {
    const now = this.clock.now()
    const out = await this.prisma.$transaction(async (tx) => {
      await this.grants.requireActive(tx, subjectId)
      const req = await this.lock(tx, id, { subject: subjectId })
      if (req.status !== 'pending') throw new AppError('CONFLICT', 'Yêu cầu đã được xử lý')
      if (req.expiresAt.getTime() <= now.getTime()) {
        await tx.accessRequest.update({ where: { id }, data: { status: 'expired', decidedAt: now } })
        return null
      }
      const approved = [...new Set(body.scopes ?? req.scopes.filter(isScope))] as Scope[]
      if (!approved.every((s) => req.scopes.includes(s))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'scopes', message: 'Chỉ được chấp nhận trong phạm vi đã được yêu cầu' }] })
      const expiresAt = this.grants.checkExpiry(body.expiresAt, now)
      await this.grants.lockGrants(tx, subjectId)
      const requester = await tx.user.findUnique({ where: { id: req.requesterUserId }, select: { status: true } })
      const rel = await tx.careRelationship.findFirst({ where: { viewerUserId: req.requesterUserId, subjectUserId: subjectId, status: 'active' }, select: { id: true } })
      if (!rel || requester?.status !== 'active') throw new AppError('CONFLICT', 'Yêu cầu không còn hợp lệ')
      await this.grants.requireConsent(tx, subjectId)
      const [current] = await this.policy.effectiveAccess(req.requesterUserId, subjectId, tx)
      const fresh = approved.filter((s) => !current?.scopes.includes(s))
      let setId: string | null = null
      if (fresh.length > 0) {
        // Rows that are still "active" but expired / not yet effective would collide with the unique index.
        await tx.accessGrant.updateMany({ where: { subjectUserId: subjectId, granteeUserId: req.requesterUserId, granteeType: 'user', scope: { in: fresh }, revokedAt: null }, data: { revokedAt: now, revokedBy: subjectId, revokeReason: 'replaced' } })
        setId = await this.grants.insertSet(tx, { subjectId, granteeUserId: req.requesterUserId, scopes: fresh, level: 'read', source: 'access_request', expiresAt })
      }
      await tx.accessRequest.update({ where: { id }, data: { status: 'approved', decidedAt: now, approvedScopes: approved } })
      await this.audit.record({
        action: 'access.request.approved', outcome: 'allowed', actorType: 'user', actorUserId: subjectId, subjectUserId: subjectId,
        resourceType: 'access_request', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { requester: req.requesterUserId, approved: approved.join(','), newScopes: fresh.length, grantSet: setId },
      }, tx)
      if (setId) return this.grants.viewSet(tx, subjectId, setId)
      // Nothing new to grant (already shared since the request was made): report the newest active set.
      const latest = await tx.accessGrant.findFirst({ where: { subjectUserId: subjectId, granteeUserId: req.requesterUserId, revokedAt: null, scope: { in: approved } }, orderBy: { grantedAt: 'desc' }, select: { grantSetId: true } })
      if (!latest) throw new AppError('CONFLICT', 'Yêu cầu không còn hợp lệ')
      return this.grants.viewSet(tx, subjectId, latest.grantSetId)
    })
    if (!out) throw new AppError('REQUEST_EXPIRED')
    return out
  }

  private async closeRequest(userId: string, id: string, by: 'subject' | 'requester', to: 'declined' | 'cancelled', ctx: RequestContext): Promise<void> {
    const now = this.clock.now()
    const expired = await this.prisma.$transaction(async (tx) => {
      await this.grants.requireActive(tx, userId)
      const req = await this.lock(tx, id, by === 'subject' ? { subject: userId } : { requester: userId })
      if (req.status !== 'pending') throw new AppError('CONFLICT', 'Yêu cầu đã được xử lý')
      if (req.expiresAt.getTime() <= now.getTime()) {
        await tx.accessRequest.update({ where: { id }, data: { status: 'expired', decidedAt: now } })
        return true
      }
      await tx.accessRequest.update({ where: { id }, data: { status: to, decidedAt: now } })
      await this.audit.record({
        action: `access.request.${to}`, outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: req.subjectUserId,
        resourceType: 'access_request', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
      }, tx)
      return false
    })
    if (expired) throw new AppError('REQUEST_EXPIRED')
  }

  decline(subjectId: string, id: string, ctx: RequestContext): Promise<void> {
    return this.closeRequest(subjectId, id, 'subject', 'declined', ctx)
  }

  cancel(requesterId: string, id: string, ctx: RequestContext): Promise<void> {
    return this.closeRequest(requesterId, id, 'requester', 'cancelled', ctx)
  }
}
