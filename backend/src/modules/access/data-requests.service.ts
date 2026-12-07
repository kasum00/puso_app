import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { GrantsService } from './grants.service'
import { isScope, type Scope } from './scopes'
import type { DataRequestResponseBody } from './schemas'

export interface DataRequestView {
  id: string
  providerId: string
  providerName: string
  scopes: Scope[]
  purpose: string
  status: 'pending' | 'approved' | 'partially_approved' | 'declined' | 'expired'
  requestedAt: string
  expiresAt: string | null
  windowDays: number
}

export interface ProviderConnectionView { providerId: string; providerName: string; scopes: Scope[]; expiresAt: string | null }
export interface OperatorDataRequestInput {
  providerId: string; subjectId: string; purpose: string; windowDays: number
  items: { code: string; label: string; scope: Scope; metricFilter?: string[] }[]
  /** Hours the subject has to answer; omitted = no expiry. */
  answerWithinHours?: number
}

type Row = Prisma.ProviderDataRequestGetPayload<{ include: { items: true } }>

/**
 * "Provider data requests" (DATABASE_DESIGN §3.2, loại B): a healthcare provider asks the subject to
 * share named scopes for `window_days`. It is NOT an export, a correction or a deletion request.
 *
 * What exists in Phase 21: the request is recorded, listed, and answered. Approving records the
 * decision and creates provider-type grants limited to the approved scopes and window. What does NOT
 * exist: any way for a provider to read data (no provider principal or endpoint until Phase 26) and any
 * way to create a request over the API (only seed/admin tooling inserts them). Nothing is "delivered".
 */
@Injectable()
export class DataRequestsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly clock: Clock, private readonly grants: GrantsService, private readonly consent: ConsentService, @Inject(ENV) private readonly env: Env) {}

  private view(r: Row, now: Date): DataRequestView {
    const stale = r.status === 'pending' && r.expiresAt !== null && r.expiresAt.getTime() <= now.getTime()
    return {
      id: r.id, providerId: r.providerId, providerName: r.providerName,
      scopes: [...new Set(r.items.map((i) => i.scope))].filter(isScope).sort(),
      purpose: r.purposeText, status: stale ? 'expired' : (r.status as DataRequestView['status']),
      requestedAt: r.receivedAt.toISOString(), expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null, windowDays: r.windowDays,
    }
  }

  async list(subjectId: string, status?: string): Promise<{ items: DataRequestView[] }> {
    const now = this.clock.now()
    const me = await this.prisma.user.findUnique({ where: { id: subjectId }, select: { status: true } })
    if (!me || me.status !== 'active') throw new AppError('UNAUTHENTICATED')
    const stale = { status: 'pending', expiresAt: { lte: now } } as const
    const where: Prisma.ProviderDataRequestWhereInput =
      status === 'pending' ? { status: 'pending', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
      : status === 'expired' ? { OR: [{ status: 'expired' }, stale] }
      : status ? { status } : {}
    const rows = await this.prisma.providerDataRequest.findMany({ where: { subjectUserId: subjectId, ...where }, include: { items: true }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], take: 100 })
    return { items: rows.map((r) => this.view(r, now)) }
  }

  private async lock(tx: Tx, id: string, subjectId: string): Promise<Row> {
    const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM provider_data_requests WHERE id = ${id}::uuid AND subject_user_id = ${subjectId}::uuid FOR UPDATE`
    if (!hit) throw notFound()
    return tx.providerDataRequest.findFirstOrThrow({ where: { id }, include: { items: true } })
  }

  async respond(subjectId: string, id: string, body: DataRequestResponseBody, ctx: RequestContext): Promise<DataRequestView> {
    const now = this.clock.now()
    const out = await this.prisma.$transaction(async (tx) => {
      await this.grants.requireActive(tx, subjectId)
      const req = await this.lock(tx, id, subjectId)
      if (req.status !== 'pending') throw new AppError('CONFLICT', 'Yêu cầu đã được xử lý')
      if (req.expiresAt && req.expiresAt.getTime() <= now.getTime()) {
        await tx.providerDataRequest.update({ where: { id }, data: { status: 'expired' } })
        return null
      }
      const offered = new Set(req.items.map((i) => i.scope))
      let status: 'approved' | 'partially_approved' | 'declined'
      let approvedScopes: Scope[] = []
      let grantSet: string | null = null
      if (body.decision === 'decline') {
        status = 'declined'
      } else {
        approvedScopes = [...new Set(body.scopes ?? [...offered].filter(isScope))]
        if (approvedScopes.length === 0 || !approvedScopes.every((s) => offered.has(s))) {
          throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'scopes', message: 'Chỉ được chấp nhận trong phạm vi cơ sở y tế đã yêu cầu' }] })
        }
        const windowEnd = new Date(now.getTime() + req.windowDays * 86_400_000)
        const expiresAt = body.expiresAt ? this.grants.checkExpiry(body.expiresAt, now) : windowEnd
        if (expiresAt && expiresAt.getTime() > windowEnd.getTime()) {
          throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'expiresAt', message: 'Không được vượt quá thời hạn cơ sở y tế đề xuất' }] })
        }
        if (!(await this.consent.hasCurrent(subjectId, 'provider_sharing', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'provider_sharing' })
        await this.grants.lockGrants(tx, subjectId)
        // Per scope: a metric filter in every approved item stays; one unrestricted item makes the scope unrestricted.
        const filters: Partial<Record<Scope, string[] | null>> = {}
        for (const s of approvedScopes) {
          const items = req.items.filter((i) => i.scope === s)
          filters[s] = items.some((i) => i.metricFilter.length === 0) ? null : [...new Set(items.flatMap((i) => i.metricFilter))].sort()
        }
        await tx.accessGrant.updateMany({ where: { subjectUserId: subjectId, granteeProviderId: req.providerId, granteeType: 'provider', scope: { in: approvedScopes }, revokedAt: null }, data: { revokedAt: now, revokedBy: subjectId, revokeReason: 'replaced' } })
        grantSet = await this.grants.insertSet(tx, { subjectId, granteeUserId: null, granteeProviderId: req.providerId, scopes: approvedScopes, level: 'read', source: 'provider_data_request', expiresAt, metricFilters: filters })
        for (const item of req.items) await tx.providerDataRequestItem.update({ where: { requestId_itemCode: { requestId: id, itemCode: item.itemCode } }, data: { granted: approvedScopes.includes(item.scope as Scope) } })
        status = req.items.every((i) => approvedScopes.includes(i.scope as Scope)) ? 'approved' : 'partially_approved'
      }
      if (status === 'declined') await tx.providerDataRequestItem.updateMany({ where: { requestId: id }, data: { granted: false } })
      await tx.providerDataRequest.update({ where: { id }, data: { status, respondedAt: now, respondedBy: subjectId } })
      await this.audit.record({
        action: `access.data_request.${status}`, outcome: 'allowed', actorType: 'user', actorUserId: subjectId, subjectUserId: subjectId,
        resourceType: 'provider_data_request', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { provider: req.providerId, approved: approvedScopes.join(','), grantSet },
      }, tx)
      return tx.providerDataRequest.findFirstOrThrow({ where: { id }, include: { items: true } })
    })
    if (!out) throw new AppError('REQUEST_EXPIRED')
    return this.view(out, now)
  }

  /**
   * Providers the subject currently shares with: active (not revoked, not expired) provider grants while provider_sharing consent is
   * current, one row per provider with the scopes and the soonest expiry. Names come from the request the subject answered, because that
   * is what they were shown; nothing here lets a provider read anything.
   */
  async connections(subjectId: string): Promise<{ items: ProviderConnectionView[] }> {
    const now = this.clock.now()
    const me = await this.prisma.user.findUnique({ where: { id: subjectId }, select: { status: true } })
    if (!me || me.status !== 'active') throw new AppError('UNAUTHENTICATED')
    if (!(await this.consent.hasCurrent(subjectId, 'provider_sharing'))) return { items: [] }
    const rows = await this.prisma.$queryRaw<{ provider: string; name: string | null; scopes: string[]; soonest: Date | null; all_limited: boolean }[]>`
      SELECT g.grantee_provider_id::text AS provider,
             COALESCE((SELECT r.provider_name FROM provider_data_requests r WHERE r.provider_id = g.grantee_provider_id AND r.subject_user_id = g.subject_user_id ORDER BY r.received_at DESC LIMIT 1),
                      (SELECT p.name FROM healthcare_providers p WHERE p.id = g.grantee_provider_id)) AS name,
             array_agg(DISTINCT g.scope ORDER BY g.scope) AS scopes, min(g.expires_at) AS soonest, bool_and(g.expires_at IS NOT NULL) AS all_limited
      FROM access_grants g
      WHERE g.subject_user_id = ${subjectId}::uuid AND g.grantee_type = 'provider' AND g.revoked_at IS NULL AND g.granted_at <= ${now} AND (g.expires_at IS NULL OR g.expires_at > ${now})
      GROUP BY g.grantee_provider_id, g.subject_user_id ORDER BY name, g.grantee_provider_id`
    return { items: rows.filter((r) => r.provider && r.name).map((r) => ({ providerId: r.provider, providerName: r.name as string, scopes: r.scopes.filter(isScope), expiresAt: r.all_limited && r.soonest ? r.soonest.toISOString() : null })) }
  }

  /**
   * PUSO-managed intake (BD-69): the ONLY way a request comes into being, because no provider can call PUSO (no hospital integration, no
   * provider principal, no operator login). It is a service method for staff tooling and seeds, deliberately NOT an HTTP endpoint: exposing
   * one would need an operator identity model the product has not decided. It checks what the database cannot: the provider is a real,
   * visible directory entry, the subject is an active account, and every item maps to a real scope. It writes an audit entry by `system`.
   */
  async createByOperator(input: OperatorDataRequestInput): Promise<DataRequestView> {
    const now = this.clock.now()
    if (!Number.isInteger(input.windowDays) || input.windowDays < 1 || input.windowDays > 365) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'windowDays', message: '1 to 365' }] })
    if (input.purpose.length < 1 || input.purpose.length > 500) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'purpose', message: '1 to 500 characters' }] })
    if (input.items.length < 1 || input.items.length > 10 || new Set(input.items.map((i) => i.code)).size !== input.items.length || !input.items.every((i) => isScope(i.scope) && i.label.length >= 1 && i.label.length <= 120)) {
      throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'items', message: 'One to ten distinct items with a valid scope' }] })
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const [p] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM healthcare_providers WHERE id = ${input.providerId}::uuid AND active AND (source = 'puso_entered' OR ${this.env.CATALOG_FIXTURE_MODE})`
      if (!p) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'providerId', message: 'Not a directory provider' }] })
      const u = await tx.user.findUnique({ where: { id: input.subjectId }, select: { status: true } })
      if (!u || u.status !== 'active') throw notFound()
      const created = await tx.providerDataRequest.create({
        data: {
          providerId: input.providerId, providerName: p.name, subjectUserId: input.subjectId, purposeText: input.purpose, windowDays: input.windowDays, receivedAt: now,
          expiresAt: input.answerWithinHours ? new Date(now.getTime() + input.answerWithinHours * 3_600_000) : null,
          items: { create: input.items.map((i) => ({ itemCode: i.code, label: i.label, scope: i.scope, metricFilter: i.metricFilter ?? [] })) },
        },
      })
      await this.audit.record({ action: 'access.data_request.created', outcome: 'allowed', actorType: 'system', subjectUserId: input.subjectId, resourceType: 'provider_data_request', resourceId: created.id, details: { provider: input.providerId, items: input.items.length } }, tx)
      return created.id
    })
    const row = await this.prisma.providerDataRequest.findFirstOrThrow({ where: { id }, include: { items: true } })
    return this.view(row, now)
  }
}
