import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { PRESETS, isScope, type AccessLevel, type PresetId, type Scope } from './scopes'
import { MAX_EXPIRY_YEARS, type GrantUpdateBody, type PresetApplyBody } from './schemas'

export interface GrantView {
  id: string
  granteeType: 'user' | 'provider'
  granteeUserId: string | null
  granteeProviderId: string | null
  granteeName: string
  scopes: Scope[]
  level: AccessLevel
  preset: PresetId | null
  expiresAt: string | null
  createdAt: string
}

export type RevokeReason = 'subject' | 'replaced' | 'relationship_removed' | 'consent_withdrawn'

interface GrantRow {
  grant_set_id: string
  grantee_type: string
  grantee_user_id: string | null
  grantee_provider_id: string | null
  scope: string
  access_level: string
  source: string
  preset_id: string | null
  granted_at: Date
  expires_at: Date | null
  grantee_name: string | null
}

/**
 * ONE lock per subject serializes everything that creates or revokes that subject's grants (PUT, preset,
 * request approval, data-request approval, relationship removal, consent withdrawal). Lock order everywhere:
 * row locks / consent lock first, this lock last — so no two paths can wait on each other.
 */
export const grantsLock = (subjectId: string) => `grants:${subjectId}`

/**
 * Grants are written ONLY by the subject, for their own data (the table enforces granted_by =
 * subject). A grantee cannot grant onward and there is no operation that adds scopes to somebody
 * else's grant. Rows are never edited or deleted: replacing or revoking marks the old rows revoked.
 */
@Injectable()
export class GrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly consent: ConsentService,
  ) {}

  /** Validates a requested expiry: must be in the future and within MAX_EXPIRY_YEARS. */
  checkExpiry(expiresAt: string | null | undefined, now: Date): Date | null {
    if (expiresAt === null || expiresAt === undefined) return null
    const d = new Date(expiresAt)
    const max = new Date(now.getTime() + MAX_EXPIRY_YEARS * 365 * 86_400_000)
    if (d.getTime() <= now.getTime() || d.getTime() > max.getTime()) {
      throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'expiresAt', message: 'Phải ở tương lai và không quá 10 năm' }] })
    }
    return d
  }

  async lockGrants(tx: Tx, subjectId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${grantsLock(subjectId)}, 0))`
  }

  async requireActive(tx: Tx, userId: string): Promise<void> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { status: true } })
    if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED')
  }

  /** A grant can only be created while the subject's `family_sharing` consent is current. */
  async requireConsent(tx: Tx, userId: string): Promise<void> {
    if (!(await this.consent.hasCurrent(userId, 'family_sharing', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'family_sharing' })
  }

  private toViews(rows: GrantRow[]): GrantView[] {
    const sets = new Map<string, GrantRow[]>()
    for (const r of rows) sets.set(r.grant_set_id, [...(sets.get(r.grant_set_id) ?? []), r])
    return [...sets.entries()].map(([id, rs]) => {
      const first = rs[0] as GrantRow
      return {
        id,
        granteeType: first.grantee_type as 'user' | 'provider',
        granteeUserId: first.grantee_user_id,
        granteeProviderId: first.grantee_provider_id,
        granteeName: first.grantee_name ?? (first.grantee_type === 'provider' ? 'Cơ sở y tế' : 'Người dùng PUSO'),
        scopes: rs.map((r) => r.scope).filter(isScope).sort(),
        level: rs.every((r) => r.access_level === 'read_write') ? 'read_write' : 'read',
        preset: first.source === 'preset' ? (first.preset_id as PresetId | null) : null,
        expiresAt: first.expires_at ? first.expires_at.toISOString() : null,
        createdAt: first.granted_at.toISOString(),
      }
    })
  }

  /** Active, effective grants the subject has given (newest first). Bounded: 10 scopes x 50 sets. */
  async list(subjectId: string, tx: Tx = this.prisma): Promise<{ items: GrantView[] }> {
    await this.requireActive(tx, subjectId)
    const now = this.clock.now()
    const rows = await tx.$queryRaw<GrantRow[]>`
      SELECT g.grant_set_id::text, g.grantee_type, g.grantee_user_id::text, g.grantee_provider_id::text, g.scope, g.access_level, g.source, g.preset_id, g.granted_at, g.expires_at,
             COALESCE(p.full_name, (SELECT d.provider_name FROM provider_data_requests d WHERE d.provider_id = g.grantee_provider_id ORDER BY d.received_at DESC LIMIT 1)) AS grantee_name
      FROM access_grants g
      LEFT JOIN user_profiles p ON p.user_id = g.grantee_user_id
      WHERE g.subject_user_id = ${subjectId}::uuid AND g.revoked_at IS NULL AND g.granted_at <= ${now}
        AND (g.expires_at IS NULL OR g.expires_at > ${now})
      ORDER BY g.granted_at DESC, g.grant_set_id, g.scope
      LIMIT 500`
    return { items: this.toViews(rows) }
  }

  async viewSet(tx: Tx, subjectId: string, setId: string): Promise<GrantView> {
    const rows = await tx.$queryRaw<GrantRow[]>`
      SELECT g.grant_set_id::text, g.grantee_type, g.grantee_user_id::text, g.grantee_provider_id::text, g.scope, g.access_level, g.source, g.preset_id, g.granted_at, g.expires_at,
             COALESCE(p.full_name, (SELECT d.provider_name FROM provider_data_requests d WHERE d.provider_id = g.grantee_provider_id ORDER BY d.received_at DESC LIMIT 1)) AS grantee_name
      FROM access_grants g LEFT JOIN user_profiles p ON p.user_id = g.grantee_user_id
      WHERE g.subject_user_id = ${subjectId}::uuid AND g.grant_set_id = ${setId}::uuid ORDER BY g.scope`
    const [v] = this.toViews(rows)
    if (!v) throw new AppError('INTERNAL')
    return v
  }

  /** Revokes every active row matching `where`; returns the number of rows revoked. */
  async revoke(tx: Tx, where: { subjectUserId: string; granteeUserId?: string; grantSetId?: string; granteeType?: 'user' | 'provider' }, reason: RevokeReason, by: string | null): Promise<number> {
    const r = await tx.accessGrant.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: this.clock.now(), revokedBy: by, revokeReason: reason },
    })
    return r.count
  }

  /** Hook target for consent withdrawal and for subject account actions: revoke everything the subject shares. */
  async revokeAllForSubject(tx: Tx, subjectId: string, reason: RevokeReason, granteeType?: 'user' | 'provider'): Promise<number> {
    await this.lockGrants(tx, subjectId)
    return this.revoke(tx, { subjectUserId: subjectId, ...(granteeType ? { granteeType } : {}) }, reason, null)
  }

  /** Inserts one row per scope under a new grant set and returns the set id. */
  async insertSet(tx: Tx, p: { subjectId: string; granteeUserId: string | null; granteeProviderId?: string | null; scopes: Scope[]; level: AccessLevel; source: 'preset' | 'manual' | 'access_request' | 'provider_data_request'; presetId?: PresetId | null; expiresAt: Date | null; metricFilters?: Partial<Record<Scope, string[] | null>> }): Promise<string> {
    const setId = randomUUID()
    const grantedAt = this.clock.now()
    await tx.accessGrant.createMany({
      data: p.scopes.map((scope) => ({
        grantSetId: setId, subjectUserId: p.subjectId, granteeType: p.granteeUserId ? 'user' : 'provider', granteeUserId: p.granteeUserId, granteeProviderId: p.granteeProviderId ?? null,
        scope, metricFilter: p.metricFilters?.[scope] ?? [], accessLevel: p.level, source: p.source, presetId: p.presetId ?? null, grantedBy: p.subjectId, grantedAt, expiresAt: p.expiresAt,
      })),
    })
    return setId
  }

  private async replaceForUser(subjectId: string, granteeId: string, scopes: Scope[], level: AccessLevel, expiresAtIso: string | null | undefined, source: 'preset' | 'manual', presetId: PresetId | null, ctx: RequestContext): Promise<GrantView> {
    if (granteeId === subjectId) throw notFound()
    const now = this.clock.now()
    const expiresAt = this.checkExpiry(expiresAtIso, now)
    return this.prisma.$transaction(async (tx) => {
      await this.requireActive(tx, subjectId)
      await this.lockGrants(tx, subjectId)
      // The grantee must be someone the subject has an ACTIVE relationship with, and must be usable.
      const rel = await tx.careRelationship.findFirst({ where: { viewerUserId: granteeId, subjectUserId: subjectId, status: 'active' }, select: { id: true, viewer: { select: { status: true } } } })
      if (!rel || rel.viewer.status !== 'active') throw notFound()
      await this.requireConsent(tx, subjectId)
      const replaced = await this.revoke(tx, { subjectUserId: subjectId, granteeUserId: granteeId, granteeType: 'user' }, 'replaced', subjectId)
      const setId = await this.insertSet(tx, { subjectId, granteeUserId: granteeId, scopes, level, source, presetId, expiresAt })
      await this.audit.record({
        action: 'access.grant.created', outcome: 'allowed', actorType: 'user', actorUserId: subjectId, subjectUserId: subjectId,
        resourceType: 'access_grant', resourceId: setId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { grantee: granteeId, scopeCount: scopes.length, level, source, preset: presetId, replacedRows: replaced, expires: expiresAt ? expiresAt.toISOString() : null },
      }, tx)
      return this.viewSet(tx, subjectId, setId)
    })
  }

  put(subjectId: string, granteeId: string, body: GrantUpdateBody, ctx: RequestContext): Promise<GrantView> {
    return this.replaceForUser(subjectId, granteeId, [...new Set(body.scopes)], body.level ?? 'read', body.expiresAt, 'manual', null, ctx)
  }

  /** The preset is expanded to explicit scopes NOW; the stored rows never refer to the preset definition. */
  applyPreset(subjectId: string, granteeId: string, body: PresetApplyBody, ctx: RequestContext): Promise<GrantView> {
    return this.replaceForUser(subjectId, granteeId, [...PRESETS[body.preset]], 'read', body.expiresAt, 'preset', body.preset, ctx)
  }

  async revokeSet(subjectId: string, setId: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const n = await this.revoke(tx, { subjectUserId: subjectId, grantSetId: setId }, 'subject', subjectId)
      if (n === 0) throw notFound()
      await this.audit.record({
        action: 'access.grant.revoked', outcome: 'allowed', actorType: 'user', actorUserId: subjectId, subjectUserId: subjectId,
        resourceType: 'access_grant', resourceId: setId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { rows: n, reason: 'subject' },
      }, tx)
    })
  }
}
