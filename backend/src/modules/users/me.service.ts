import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { Clock } from '../../common/time/clock'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccountAccessService, type RequestContext } from '../auth'
import { toMe, type Me } from '../../common/identity/me'
import type { MePatchBody } from './schemas'

/** API_DESIGN §6.2: deletion is deferred by 30 days. This service only records the request. */
export const DELETION_GRACE_DAYS = 30

const LOCALES = { vi: 'vi-VN', en: 'en-US', 'vi-VN': 'vi-VN', 'en-US': 'en-US' } as const

export interface DeletionRequestView {
  id: string
  status: 'pending'
  scheduledFor: string
}

@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly access: AccountAccessService,
    private readonly clock: Clock,
  ) {}

  async get(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { profile: true } })
    if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
    return toMe(user, user.profile)
  }

  /** Partial update of the allowlisted fields only; the subject is always the authenticated user. */
  async patch(userId: string, body: MePatchBody, ctx: RequestContext): Promise<Me> {
    const now = this.clock.now()
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: userId }, include: { profile: true } })
        if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
        const userData: Prisma.UserUpdateInput = {}
        if (body.email !== undefined) userData.email = body.email
        if (body.timeZone !== undefined) userData.timeZone = body.timeZone
        if (body.locale !== undefined) userData.locale = LOCALES[body.locale]
        const profileData: Prisma.UserProfileUncheckedUpdateInput = {}
        if (body.fullName !== undefined) profileData.fullName = body.fullName
        if (body.birthDate !== undefined) profileData.birthDate = new Date(`${body.birthDate}T00:00:00Z`)
        if (body.sex !== undefined) profileData.sex = body.sex
        if (body.usageRole !== undefined) profileData.usageRole = body.usageRole
        if (body.onboardingCompleted && !user.profile?.onboardingCompletedAt) profileData.onboardingCompletedAt = now
        if (Object.keys(userData).length > 0) await tx.user.update({ where: { id: userId }, data: userData })
        if (user.profile) {
          if (Object.keys(profileData).length > 0) await tx.userProfile.update({ where: { userId }, data: { ...profileData, updatedAt: now } })
        } else {
          // Registration always creates the profile; this is a defensive path for legacy rows.
          await tx.userProfile.create({ data: { ...(profileData as Prisma.UserProfileUncheckedCreateInput), userId, fullName: body.fullName ?? 'Người dùng PUSO' } })
        }
        await this.audit.record({
          action: 'identity.profile.updated', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
          resourceType: 'user', resourceId: userId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
          details: { fields: Object.keys(body).sort().join(',') },
        }, tx)
        await this.outbox.add(tx, 'identity.user.profile_updated', { userId })
        const fresh = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } })
        return toMe(fresh, fresh.profile)
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError('CONFLICT', 'Email đã được sử dụng')
      }
      throw err
    }
  }

  /**
   * Records a deletion request and ends the account's access in ONE transaction: the request row,
   * `users.status = deletion_pending`, and revocation of every session commit together or not at
   * all. Nothing is erased here — the purge after `scheduledFor` is not implemented (BD-33).
   */
  async requestDeletion(userId: string, currentPassword: string, ctx: RequestContext): Promise<DeletionRequestView> {
    await this.access.confirmPassword(userId, currentPassword, 'account_deletion', ctx)
    const now = this.clock.now()
    const scheduledFor = new Date(now.getTime() + DELETION_GRACE_DAYS * 86_400_000)
    let created: { id: string } | undefined
    try {
      await this.access.setAccountStatus(userId, 'deletion_pending', { type: 'user', userId }, ctx, async (tx, previous) => {
        if (previous === 'deletion_pending') throw new AppError('CONFLICT', 'Đã có yêu cầu xóa tài khoản đang chờ')
        if (previous !== 'active') throw new AppError('INVALID_STATE_TRANSITION')
        created = await tx.deletionRequest.create({ data: { userId, scheduledFor, requestedAt: now, ipHash: ctx.ipHash }, select: { id: true } })
        await tx.user.update({ where: { id: userId }, data: { deletionRequestedAt: now } })
        await this.audit.record({
          action: 'identity.account.deletion_requested', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
          resourceType: 'deletion_request', resourceId: created.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
          details: { scheduledFor: scheduledFor.toISOString(), graceDays: DELETION_GRACE_DAYS },
        }, tx)
        await this.outbox.add(tx, 'identity.user.deletion_requested', { userId, deletionRequestId: created.id })
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new AppError('CONFLICT', 'Đã có yêu cầu xóa tài khoản đang chờ')
      throw err
    }
    if (!created) throw new AppError('INTERNAL')
    return { id: created.id, status: 'pending', scheduledFor: scheduledFor.toISOString() }
  }
}
