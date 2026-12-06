import { Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { SessionState } from '../../common/auth/session-state'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService } from '../../infra/prisma/prisma.service'
import type { RequestContext } from './request-context'
import { reasonForStatus, SessionsService } from './sessions.service'

/**
 * Account states that other modules may set. `pending_verification` is owned by registration.
 *  - `active`            normal access;
 *  - `suspended`         administrative suspension (durable, in PostgreSQL). Distinct from the
 *                        temporary login throttle (`ACCOUNT_LOCKED`, Redis-only, expires by itself);
 *  - `deletion_pending`  deletion requested (the deletion workflow itself is Phase 20);
 *  - `deleted`           account closed.
 * Every state except `active` ends all sessions and blocks every existing access token.
 */
export type ManagedAccountStatus = 'active' | 'suspended' | 'deletion_pending' | 'deleted'

export interface AccountActor {
  type: 'system' | 'admin' | 'user'
  /** Required for `admin` and `user`. */
  userId?: string
}

export type RevokeAllReason = 'admin' | 'account_suspended' | 'account_deletion'

const SYSTEM_CONTEXT: RequestContext = { ipHash: 'system', clientLabel: null }

/**
 * Public interface of the auth module for account access (Phase 19.1, M-7). Other modules — the
 * identity/profile module in Phase 20, admin tooling later — use this instead of touching
 * sessions, tokens or Redis directly.
 */
@Injectable()
export class AccountAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly state: SessionState,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Ends every session of the user; their access tokens stop working immediately. */
  async revokeAllSessions(userId: string, reason: RevokeAllReason, ctx: RequestContext = SYSTEM_CONTEXT): Promise<number> {
    return (await this.sessions.revoke(userId, 'all', reason, ctx)).length
  }

  /**
   * Changes the account status. Leaving `active` revokes every session in the same database
   * transaction as the status change (and marks them in Redis first), so no existing access or
   * refresh token survives it. Returns the previous status.
   */
  async setAccountStatus(userId: string, status: ManagedAccountStatus, actor: AccountActor, ctx: RequestContext = SYSTEM_CONTEXT): Promise<string> {
    if (actor.type !== 'system' && !actor.userId) throw new Error('actor.userId is required for admin and user actors')
    const now = this.clock.now()
    const pre = status === 'active' ? [] : (await this.prisma.authSession.findMany({ where: { userId, revokedAt: null }, select: { id: true } })).map((s) => s.id)
    await this.state.markRevoked(...pre)
    let result: { previous: string; revoked: string[] }
    try {
      result = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM users WHERE id = ${userId}::uuid FOR UPDATE`
        const previous = rows[0]?.status
        if (previous === undefined) throw new AppError('NOT_FOUND')
        if (previous === 'pending_verification' || previous === 'deleted') {
          if (previous !== status) throw new AppError('INVALID_STATE_TRANSITION')
        }
        await tx.user.update({ where: { id: userId }, data: { status } })
        let revoked: string[] = []
        if (status !== 'active') {
          const targets = await tx.authSession.findMany({ where: { userId, revokedAt: null }, select: { id: true } })
          revoked = targets.map((t) => t.id)
          if (revoked.length > 0) {
            await tx.authSession.updateMany({ where: { id: { in: revoked }, revokedAt: null }, data: { revokedAt: now, revokeReason: reasonForStatus(status) } })
          }
        }
        await this.audit.record({
          action: 'auth.account.status_changed',
          outcome: 'allowed',
          actorType: actor.type,
          actorUserId: actor.userId ?? null,
          subjectUserId: userId,
          resourceType: 'user',
          resourceId: userId,
          requestId: ctx.requestId,
          ipHash: ctx.ipHash,
          clientLabel: ctx.clientLabel,
          details: { from: previous, to: status, sessionsRevoked: revoked.length },
        }, tx)
        return { previous, revoked }
      })
    } catch (err) {
      await this.state.unmark(...pre).catch(() => undefined)
      throw err
    }
    const extra = result.revoked.filter((id) => !pre.includes(id))
    if (extra.length > 0) await this.state.markRevoked(...extra)
    return result.previous
  }
}
