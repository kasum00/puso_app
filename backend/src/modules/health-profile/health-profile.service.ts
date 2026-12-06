import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { AccessPolicy } from '../access'
import type { HealthProfileUpdateBody, MedicalHistoryUpdateBody } from './schemas'

export interface HealthProfileView {
  memberId: string
  heightCm: number | null
  bloodType: string | null
  smoking: string | null
  alcohol: string | null
  activityLevel: string | null
  goals: string[]
  preferredProviderId: string | null
  updatedAt: string | null
  redacted: never[]
}

export interface MedicalHistoryView {
  memberId: string
  items: { id: string; category: string; label: string; note: string | null; source: string; since: string | null }[]
  /** `not_provided` (never answered) ≠ `none_known` (explicit "nothing") ≠ `provided`. */
  declaration: 'not_provided' | 'none_known' | 'provided'
  redacted: never[]
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

/** Everything here is scoped to the authenticated user: there is no member id parameter (Phase 21). */
@Injectable()
export class HealthProfileService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly clock: Clock, private readonly policy: AccessPolicy) {}

  private async requireActive(tx: Tx, userId: string): Promise<void> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { status: true } })
    if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED')
  }

  async getProfile(userId: string, tx: Tx = this.prisma): Promise<HealthProfileView> {
    const row = await tx.healthProfile.findUnique({ where: { userId } })
    return {
      memberId: userId,
      heightCm: row?.heightCm ? Number(row.heightCm) : null,
      bloodType: row?.bloodType ?? null,
      smoking: row?.smoking ?? null,
      alcohol: row?.alcohol ?? null,
      activityLevel: row?.activityLevel ?? null,
      goals: row?.goals ?? [],
      preferredProviderId: row?.preferredProviderId ?? null,
      updatedAt: row ? row.updatedAt.toISOString() : null,
      redacted: [],
    }
  }

  async putProfile(userId: string, body: HealthProfileUpdateBody, ctx: RequestContext): Promise<HealthProfileView> {
    const now = this.clock.now()
    return this.prisma.$transaction(async (tx) => {
      await this.requireActive(tx, userId)
      const data = {
        heightCm: body.heightCm ?? null,
        bloodType: body.bloodType ?? null,
        smoking: body.smoking ?? null,
        alcohol: body.alcohol ?? null,
        activityLevel: body.activityLevel ?? null,
        goals: body.goals ?? [],
        preferredProviderId: null,
        updatedAt: now,
      }
      // medicalHistoryStatus belongs to the medical-history operation and is left untouched here.
      await tx.healthProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data })
      await this.audit.record({
        action: 'health_profile.profile.updated', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
        resourceType: 'health_profile', resourceId: userId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { fields: Object.keys(body).sort().join(',') },
      }, tx)
      return this.getProfile(userId, tx)
    })
  }

  async getHistory(userId: string, tx: Tx = this.prisma): Promise<MedicalHistoryView> {
    const [items, profile] = await Promise.all([
      tx.medicalHistoryItem.findMany({ where: { userId, deletedAt: null }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }] }),
      tx.healthProfile.findUnique({ where: { userId }, select: { medicalHistoryStatus: true } }),
    ])
    const status = profile?.medicalHistoryStatus
    return {
      memberId: userId,
      items: items.map((i) => ({ id: i.id, category: i.category, label: i.label, note: i.note, source: i.source, since: day(i.since) })),
      declaration: status === 'none_known' ? 'none_known' : items.length > 0 || status === 'provided' ? 'provided' : 'not_provided',
      redacted: [],
    }
  }

  /**
   * Replaces the self-reported list. Items that match an existing one (same category + label) are
   * updated in place so ids and `recorded_at` stay stable; the rest are soft-deleted or created.
   * Provider-verified items are never touched by this operation.
   */
  async putHistory(userId: string, body: MedicalHistoryUpdateBody, ctx: RequestContext): Promise<MedicalHistoryView> {
    const now = this.clock.now()
    const keyOf = (category: string, label: string) => `${category}\u0000${label.normalize('NFC').toLocaleLowerCase('vi')}`
    return this.prisma.$transaction(async (tx) => {
      await this.requireActive(tx, userId)
      // Serialize concurrent replaces for one user.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`medical_history:${userId}`}, 0))`
      const existing = await tx.medicalHistoryItem.findMany({ where: { userId, deletedAt: null, source: 'self_reported' } })
      const byKey = new Map(existing.map((e) => [keyOf(e.category, e.label), e]))
      let added = 0
      let updated = 0
      for (const it of body.items) {
        const fields: Prisma.MedicalHistoryItemUncheckedUpdateInput = { label: it.label, note: it.note ?? null, since: it.since ? new Date(`${it.since}T00:00:00Z`) : null }
        const match = byKey.get(keyOf(it.category, it.label))
        if (match) {
          byKey.delete(keyOf(it.category, it.label))
          await tx.medicalHistoryItem.update({ where: { id: match.id }, data: fields })
          updated++
        } else {
          await tx.medicalHistoryItem.create({ data: { userId, category: it.category, label: it.label, note: it.note ?? null, since: it.since ? new Date(`${it.since}T00:00:00Z`) : null, source: 'self_reported', recordedAt: now } })
          added++
        }
      }
      const removed = [...byKey.values()].map((e) => e.id)
      if (removed.length > 0) await tx.medicalHistoryItem.updateMany({ where: { id: { in: removed }, userId }, data: { deletedAt: now } })
      const status = body.noKnownConditions ? 'none_known' : body.items.length > 0 ? 'provided' : null
      await tx.healthProfile.upsert({
        where: { userId },
        create: { userId, medicalHistoryStatus: status, updatedAt: now },
        update: { medicalHistoryStatus: status, updatedAt: now },
      })
      await this.audit.record({
        action: 'health_profile.history.replaced', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
        resourceType: 'medical_history', resourceId: userId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
        details: { added, updated, removed: removed.length, declaration: status ?? 'not_provided' },
      }, tx)
      return this.getHistory(userId, tx)
    })
  }

  /**
   * `GET /members/{id}/health-profile` and `/medical-history`: authorize FIRST (self, or a live grant of
   * `vitals` / `records` + active relationship + `family_sharing` consent), then read the subject's
   * rows. The decision, the read and the audit row share one transaction. Unauthorized callers never
   * reach the query, so nothing can be learned from timing of a data fetch or from field presence.
   */
  async readMember<T extends 'health_profile' | 'medical_history'>(actorId: string, subjectId: string, resource: T, ctx: RequestContext): Promise<T extends 'health_profile' ? HealthProfileView : MedicalHistoryView> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: resource, resourceId: subjectId } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const body = resource === 'health_profile' ? await this.getProfile(subjectId, tx) : await this.getHistory(subjectId, tx)
      await this.policy.auditRead(req, decision, ctx, tx)
      return body as never
    })
  }
}
