import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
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
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly clock: Clock, private readonly grants: GrantsService, private readonly consent: ConsentService) {}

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
}
