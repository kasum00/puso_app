import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound, permissionDenied } from '../../common/errors/app-error'
import { RateLimiter, type RateLimitRule } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { isScope, RESOURCES, type AccessLevel, type PolicyAction, type ResourceType, type Scope } from './scopes'

export type DenyReason =
  | 'actor_inactive'
  | 'no_relationship' // includes: subject unavailable (suspended / deletion pending), relationship ended
  | 'no_grant' // includes: expired, revoked, not yet effective, consent withdrawn
  | 'insufficient_level'
  | 'unknown_resource'
  | 'unknown_action'
  | 'unknown_scope'

/** What the HTTP layer may reveal. `not_found` hides whether the subject exists at all. */
export type Disclosure = 'unauthenticated' | 'not_found' | 'permission_denied'

export type Decision =
  | { effect: 'allow'; basis: 'self'; scope: Scope; level: 'read_write'; grantSetIds: [] }
  | { effect: 'allow'; basis: 'grant'; scope: Scope; level: AccessLevel; grantSetIds: string[]; expiresAt: Date | null }
  | { effect: 'deny'; reason: DenyReason; disclose: Disclosure; scope: Scope | null; hasRelationship: boolean }

export interface PolicyRequest {
  actorId: string
  subjectId: string
  action: PolicyAction | string
  resourceType: ResourceType | string
  resourceId?: string
}

export interface EffectiveAccess {
  subjectId: string
  relationLabel: string
  scopes: Scope[]
  /** `read_write` only when EVERY effective scope is read_write. */
  level: AccessLevel
  /** Soonest expiry among the effective grants (null = none expires). */
  expiresAt: Date | null
  grantSetIds: string[]
}

interface AccessRow {
  subject_id: string
  relation_label: string
  scopes: string[]
  all_rw: boolean | null
  soonest: Date | null
  set_ids: string[]
}

// A denial is written to the audit trail at most once per window per (actor, subject, scope):
// repeated probing cannot grow the log without bound (BD-41).
const DENIAL_AUDIT: RateLimitRule = { name: 'access_denied_audit', limit: 1, windowMs: 5 * 60_000 }

/**
 * Policy Decision Point (AUTHORIZATION_MATRIX §2).
 *
 *  - Default deny: an unknown action, resource or scope is a denial, never an allow.
 *  - A relationship is not a grant, a grant needs an active relationship, and consent can only remove
 *    access (a grant can never override a withdrawn `family_sharing` consent or an inactive account).
 *  - Everything is evaluated from PostgreSQL on every call. There is no decision cache and nothing
 *    about permissions lives in the JWT, so a revocation that has committed is seen by the very next
 *    decision, on every API instance, whether or not Redis is up.
 *  - Provider grantees are stored but not evaluated here: no provider principal exists before Phase 26.
 */
@Injectable()
export class AccessPolicy {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Effective access of `actorId` over the subjects they have an active relationship with, in ONE
   * set-based query (no per-member lookups). Relationships without grants are returned with no scopes.
   */
  async effectiveAccess(actorId: string, subjectId?: string, tx: Tx = this.prisma): Promise<EffectiveAccess[]> {
    const now = this.clock.now()
    const rows = await tx.$queryRaw<AccessRow[]>`
      SELECT r.subject_user_id::text AS subject_id, r.relation_label,
             COALESCE(array_agg(g.scope ORDER BY g.scope) FILTER (WHERE g.id IS NOT NULL), '{}') AS scopes,
             bool_and(g.access_level = 'read_write') FILTER (WHERE g.id IS NOT NULL) AS all_rw,
             min(g.expires_at) FILTER (WHERE g.id IS NOT NULL) AS soonest,
             COALESCE(array_agg(DISTINCT g.grant_set_id::text) FILTER (WHERE g.id IS NOT NULL), '{}') AS set_ids
      FROM care_relationships r
      JOIN users s ON s.id = r.subject_user_id AND s.status = 'active'
      LEFT JOIN access_grants g
             ON g.grantee_type = 'user' AND g.grantee_user_id = r.viewer_user_id AND g.subject_user_id = r.subject_user_id
            AND g.revoked_at IS NULL AND g.granted_at <= ${now} AND (g.expires_at IS NULL OR g.expires_at > ${now})
            AND COALESCE((SELECT c.granted AND (c.expires_at IS NULL OR c.expires_at > ${now})
                          FROM consent_records c
                          WHERE c.user_id = s.id AND c.purpose = 'family_sharing'
                          ORDER BY c.recorded_at DESC, c.id DESC LIMIT 1), false)
      WHERE r.viewer_user_id = ${actorId}::uuid AND r.status = 'active'
        ${subjectId ? Prisma.sql`AND r.subject_user_id = ${subjectId}::uuid` : Prisma.empty}
      GROUP BY r.id
      ORDER BY r.created_at, r.id`
    return rows.map((r) => ({
      subjectId: r.subject_id,
      relationLabel: r.relation_label,
      scopes: r.scopes.filter(isScope),
      level: r.all_rw === true ? 'read_write' : 'read',
      expiresAt: r.soonest,
      grantSetIds: r.set_ids,
    }))
  }

  /**
   * Everyone (other than the subject) who may READ `resourceType` of `subjectId` right now, decided one by one by `decide`, so the
   * answer is exactly what that person would get from the PEP. Used to resolve notification recipients; never to grant anything.
   */
  async granteesFor(subjectId: string, resourceType: ResourceType, tx: Tx = this.prisma): Promise<string[]> {
    const viewers = await tx.careRelationship.findMany({ where: { subjectUserId: subjectId, status: 'active' }, select: { viewerUserId: true } })
    const out: string[] = []
    for (const v of new Set(viewers.map((r) => r.viewerUserId))) {
      if ((await this.decide({ actorId: v, subjectId, action: 'read', resourceType }, tx)).effect === 'allow') out.push(v)
    }
    return out
  }

  private async actorActive(actorId: string, tx: Tx): Promise<boolean> {
    const u = await tx.user.findUnique({ where: { id: actorId }, select: { status: true } })
    return u?.status === 'active'
  }

  /** Pure decision. Never throws for a denial; never writes. */
  async decide(req: PolicyRequest, tx: Tx = this.prisma): Promise<Decision> {
    const deny = (reason: DenyReason, disclose: Disclosure, scope: Scope | null = null, hasRelationship = false): Decision => ({ effect: 'deny', reason, disclose, scope, hasRelationship })
    if (req.action !== 'read' && req.action !== 'write') return deny('unknown_action', 'not_found')
    const res = (RESOURCES as Record<string, { scope: Scope; granteeWrite: boolean } | undefined>)[req.resourceType]
    if (!res) return deny('unknown_resource', 'not_found')
    const scope = res.scope
    if (!isScope(scope)) return deny('unknown_scope', 'not_found')

    if (!(await this.actorActive(req.actorId, tx))) return deny('actor_inactive', 'unauthenticated', scope)
    if (req.actorId === req.subjectId) return { effect: 'allow', basis: 'self', scope, level: 'read_write', grantSetIds: [] }

    const [access] = await this.effectiveAccess(req.actorId, req.subjectId, tx)
    if (!access) return deny('no_relationship', 'not_found', scope)
    if (!access.scopes.includes(scope)) return deny('no_grant', 'permission_denied', scope, true)
    // A read_write grant never authorizes a write the resource does not explicitly support (BD-46).
    if (req.action === 'write' && !res.granteeWrite) return deny('insufficient_level', 'permission_denied', scope, true)
    if (req.action === 'write' && access.level !== 'read_write') {
      // The level is per grant row; re-check this scope's own level before refusing.
      const rows = await tx.accessGrant.findMany({
        where: { subjectUserId: req.subjectId, granteeUserId: req.actorId, granteeType: 'user', scope, revokedAt: null },
        select: { accessLevel: true, expiresAt: true, grantedAt: true },
      })
      const now = this.clock.now()
      const eff = rows.filter((g) => g.grantedAt <= now && (g.expiresAt === null || g.expiresAt > now))
      if (!eff.some((g) => g.accessLevel === 'read_write')) return deny('insufficient_level', 'permission_denied', scope, true)
    }
    return { effect: 'allow', basis: 'grant', scope, level: access.level, grantSetIds: access.grantSetIds, expiresAt: access.expiresAt }
  }

  /**
   * Policy Enforcement Point helper: decide, audit, and throw the safe error. Call it BEFORE reading
   * the subject's data, in the same transaction as the read.
   */
  async authorize(req: PolicyRequest, ctx: { requestId?: string; ipHash?: string | null; clientLabel?: string | null }, tx: Tx = this.prisma): Promise<Extract<Decision, { effect: 'allow' }>> {
    const d = await this.decide(req, tx)
    if (d.effect === 'allow') return d
    // Only a denial that touches a real relationship is shown to the subject; unrelated probing is
    // not written to their access log (and is bounded for the rest, see DENIAL_AUDIT).
    if (d.hasRelationship && d.scope) await this.auditDenied(req, d.scope, d.reason, ctx)
    if (d.disclose === 'unauthenticated') throw new AppError('UNAUTHENTICATED')
    if (d.disclose === 'permission_denied' && d.scope) throw permissionDenied(req.subjectId, d.scope)
    throw notFound()
  }

  private async auditDenied(req: PolicyRequest, scope: Scope, reason: DenyReason, ctx: { requestId?: string; ipHash?: string | null; clientLabel?: string | null }): Promise<void> {
    try {
      const r = await this.limiter.hit(DENIAL_AUDIT, `${req.actorId}:${req.subjectId}:${scope}`)
      if (!r.allowed) return
    } catch {
      // Redis unavailable: still write (bounded by the user rate limit); never skip the audit silently.
    }
    // Written outside the caller's transaction: the denial is thrown right after and would roll it back.
    await this.audit.record({
      action: `data.${req.resourceType}.denied`, outcome: 'denied', actorType: 'user', actorUserId: req.actorId, subjectUserId: req.subjectId,
      resourceType: String(req.resourceType), scope, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
      details: { reason },
    })
  }

  /** Records an allowed read of someone ELSE's data (self reads are not "access by another"). */
  async auditRead(req: PolicyRequest, d: Extract<Decision, { effect: 'allow' }>, ctx: { requestId?: string; ipHash?: string | null; clientLabel?: string | null }, tx: Tx): Promise<void> {
    if (d.basis === 'self') return
    await this.audit.record({
      action: `data.${req.resourceType}.read`, outcome: 'allowed', actorType: 'user', actorUserId: req.actorId, subjectUserId: req.subjectId,
      resourceType: String(req.resourceType), resourceId: req.resourceId, scope: d.scope, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
      details: { basis: d.basis, grantSets: d.grantSetIds.join(',') },
    }, tx)
  }
}
