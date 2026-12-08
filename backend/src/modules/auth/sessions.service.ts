import { Inject, Injectable } from '@nestjs/common'
import type { User } from '@prisma/client'
import { ENV, type Env } from '../../config/env'
import { AuditService } from '../../common/audit/audit.service'
import { AccessTokenService } from '../../common/auth/jwt'
import { SessionState } from '../../common/auth/session-state'
import { randomToken, refreshSuccessor, sha256Hex } from '../../common/crypto/hashing'
import { AppError } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from './request-context'

export type RevokeReason = 'logout' | 'logout_all' | 'reuse_detected' | 'password_changed' | 'password_reset' | 'admin' | 'expired' | 'account_suspended' | 'account_deletion'

/** Revocation reason recorded when a session's account is no longer active. */
export function reasonForStatus(status: string): RevokeReason {
  return status === 'suspended' ? 'account_suspended' : status === 'deletion_pending' || status === 'deleted' ? 'account_deletion' : 'admin'
}

const SYSTEM_ACTOR_REASONS = new Set<RevokeReason>(['reuse_detected', 'admin', 'account_suspended', 'account_deletion', 'expired'])

export interface IssuedTokens {
  accessToken: string
  expiresIn: number
  refreshToken: string
  refreshExpiresAt: Date
}

export interface SessionView {
  id: string
  clientLabel: string | null
  createdAt: string
  lastUsedAt: string
  current: boolean
}

/**
 * Sessions and refresh-token rotation (SECURITY_ARCHITECTURE §1.2).
 * Refresh tokens are opaque 256-bit values; only their SHA-256 is stored. Each refresh marks
 * the presented token used and issues a successor; presenting a used token again revokes the
 * whole session (reuse detection).
 */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: AccessTokenService,
    private readonly state: SessionState,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    private readonly outbox: OutboxService,
  ) {}

  /** Creates a session + first refresh token inside `tx`; sign the access token after commit with `issueAccess`. */
  async open(tx: Tx, user: Pick<User, 'id'>, ctx: RequestContext): Promise<{ sessionId: string; refreshToken: string; refreshExpiresAt: Date }> {
    const now = this.clock.now()
    const expiresAt = new Date(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000)
    const session = await tx.authSession.create({
      data: { userId: user.id, clientLabel: ctx.clientLabel, ipHash: ctx.ipHash, createdAt: now, lastSeenAt: now, expiresAt },
    })
    const refreshToken = randomToken()
    await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: sha256Hex(refreshToken), issuedAt: now, expiresAt } })
    return { sessionId: session.id, refreshToken, refreshExpiresAt: expiresAt }
  }

  async issueAccess(user: Pick<User, 'id' | 'platformRole'>, sessionId: string): Promise<{ accessToken: string; expiresIn: number }> {
    const { token } = await this.tokens.sign({ userId: user.id, sessionId, role: user.platformRole }, this.clock.now())
    return { accessToken: token, expiresIn: this.tokens.ttlSeconds }
  }

  /** Rotates a refresh token. Throws UNAUTHENTICATED / SESSION_REVOKED; never leaks which check failed beyond that. */
  async refresh(presented: string, ctx: RequestContext): Promise<IssuedTokens> {
    const now = this.clock.now()
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(presented) },
      include: { session: { include: { user: { select: { id: true, status: true, platformRole: true } } } } },
    })
    if (!row) throw new AppError('UNAUTHENTICATED')
    const { session } = row
    await this.limiter.consume(RATE_LIMITS.refreshPerSession, session.id)
    if (session.revokedAt) throw new AppError('SESSION_REVOKED')
    if (row.usedAt) return this.recoverOrRevoke(row.id, presented, ctx)
    if (session.expiresAt <= now || row.expiresAt <= now) throw new AppError('UNAUTHENTICATED')
    if (session.user.status !== 'active') {
      await this.revoke(session.userId, [session.id], reasonForStatus(session.user.status), ctx)
      throw new AppError('SESSION_REVOKED')
    }

    const next = refreshSuccessor(this.env.REFRESH_DERIVATION_KEY ?? this.env.OTP_PEPPER, row.tokenHash)
    const nextExpiry = new Date(Math.min(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000, session.expiresAt.getTime()))
    const rotated = await this.prisma.$transaction(async (tx) => {
      // Re-check the session under a row lock: a revocation (logout, suspension, reuse) that
      // committed after the read above wins, and one that commits later sees this rotation and
      // revokes the session including the new token.
      const live = await tx.authSession.updateMany({ where: { id: session.id, revokedAt: null, expiresAt: { gt: now } }, data: { lastSeenAt: now } })
      if (live.count !== 1) return 'revoked' as const
      // Conditional update: of two concurrent refreshes with the same token only one wins.
      const used = await tx.refreshToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } })
      if (used.count !== 1) return 'lost_race' as const
      const created = await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: sha256Hex(next), issuedAt: now, expiresAt: nextExpiry } })
      await tx.refreshToken.update({ where: { id: row.id }, data: { replacedBy: created.id } })
      return 'rotated' as const
    })
    if (rotated === 'revoked') throw new AppError('SESSION_REVOKED')
    // Lost the race to another request with the same token: that request has committed the rotation, so this one is a recovery candidate, not a thief.
    if (rotated === 'lost_race') return this.recoverOrRevoke(row.id, presented, ctx)
    return { ...(await this.issueAccess(session.user, session.id)), refreshToken: next, refreshExpiresAt: nextExpiry }
  }

  /**
   * BD-85. A used token is accepted again only as a *recovery*: within REFRESH_GRACE_SECONDS of its rotation, for a live session, and only while its
   * successor is still unused (so it is the immediately previous token). The same successor is returned (re-derived, never stored in plaintext) —
   * nothing is rotated, no second branch exists and the window is not extended. Anything else is reuse and revokes the whole session.
   */
  private async recoverOrRevoke(rowId: string, presented: string, ctx: RequestContext): Promise<IssuedTokens> {
    const now = this.clock.now()
    const row = await this.prisma.refreshToken.findUnique({ where: { id: rowId }, include: { session: { include: { user: { select: { id: true, status: true, platformRole: true } } } }, replacement: true } })
    const reuse = async (): Promise<never> => {
      if (row) await this.revoke(row.session.userId, [row.session.id], 'reuse_detected', ctx, 'auth.refresh_token.reuse_detected')
      throw new AppError('SESSION_REVOKED')
    }
    if (!row) throw new AppError('UNAUTHENTICATED')
    const { session, replacement } = row
    if (session.revokedAt) throw new AppError('SESSION_REVOKED')
    const graceMs = this.env.REFRESH_GRACE_SECONDS * 1000
    if (graceMs <= 0 || !row.usedAt || now.getTime() - row.usedAt.getTime() > graceMs) return reuse()
    const expected = refreshSuccessor(this.env.REFRESH_DERIVATION_KEY ?? this.env.OTP_PEPPER, sha256Hex(presented))
    if (!replacement || replacement.sessionId !== session.id || replacement.usedAt || replacement.tokenHash !== sha256Hex(expected)) return reuse()
    if (session.expiresAt <= now || replacement.expiresAt <= now) throw new AppError('UNAUTHENTICATED')
    if (session.user.status !== 'active') {
      await this.revoke(session.userId, [session.id], reasonForStatus(session.user.status), ctx)
      throw new AppError('SESSION_REVOKED')
    }
    const live = await this.prisma.authSession.updateMany({ where: { id: session.id, revokedAt: null, expiresAt: { gt: now } }, data: { lastSeenAt: now } })
    if (live.count !== 1) throw new AppError('SESSION_REVOKED')
    await this.audit.record({
      action: 'auth.refresh_token.recovered', outcome: 'allowed', actorType: 'user', actorUserId: session.userId, subjectUserId: session.userId, resourceType: 'auth_session', resourceId: session.id,
      requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { elapsedMs: now.getTime() - row.usedAt.getTime() },
    })
    return { ...(await this.issueAccess(session.user, session.id)), refreshToken: expected, refreshExpiresAt: replacement.expiresAt }
  }

  async list(userId: string, currentSessionId: string): Promise<SessionView[]> {
    const rows = await this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: this.clock.now() } },
      orderBy: { lastSeenAt: 'desc' },
      take: 100,
    })
    return rows.map((s) => ({ id: s.id, clientLabel: s.clientLabel, createdAt: s.createdAt.toISOString(), lastUsedAt: s.lastSeenAt.toISOString(), current: s.id === currentSessionId }))
  }

  /**
   * Revokes sessions in PostgreSQL (the source of truth) and marks them in Redis so outstanding
   * access tokens stop working at once (SessionState). Order:
   *   1. mark the current targets revoked in Redis (fails closed: if Redis is down nothing changes
   *      and the caller gets an error rather than a revocation that silently did not apply);
   *   2. revoke in the database + audit, in one transaction;
   *   3. mark again whatever the transaction actually revoked (covers sessions created meanwhile).
   * If step 2 fails the Redis marks from step 1 are withdrawn, so a failed revocation does not
   * leave a session half-dead. Returns the ids actually revoked.
   */
  async revoke(userId: string, sessionIds: string[] | 'all' | { allExcept: string }, reason: RevokeReason, ctx: RequestContext, action = 'auth.session.revoked'): Promise<string[]> {
    const now = this.clock.now()
    const idFilter = sessionIds === 'all' ? {} : Array.isArray(sessionIds) ? { id: { in: sessionIds } } : { id: { not: sessionIds.allExcept } }
    const pre = (await this.prisma.authSession.findMany({ where: { userId, revokedAt: null, ...idFilter }, select: { id: true } })).map((t) => t.id)
    await this.state.markRevoked(...pre)
    const system = SYSTEM_ACTOR_REASONS.has(reason)
    let ids: string[]
    try {
      ids = await this.prisma.$transaction(async (tx) => {
        const targets = await tx.authSession.findMany({ where: { userId, revokedAt: null, ...idFilter }, select: { id: true } })
        if (targets.length === 0) return []
        const list = targets.map((t) => t.id)
        await tx.authSession.updateMany({ where: { id: { in: list }, revokedAt: null }, data: { revokedAt: now, revokeReason: reason } })
        await this.audit.record({
          action,
          outcome: reason === 'reuse_detected' ? 'denied' : 'allowed',
          actorType: system ? 'system' : 'user',
          actorUserId: system ? null : userId,
          subjectUserId: userId,
          resourceType: 'auth_session',
          resourceId: list.length === 1 ? list[0] : undefined,
          requestId: ctx.requestId,
          ipHash: ctx.ipHash,
          clientLabel: ctx.clientLabel,
          details: { reason, count: list.length },
        }, tx)
        // Refresh-token reuse is the one revocation the user did not cause: tell them (M-4). Ids only; the worker renders the text.
        if (reason === 'reuse_detected') await this.outbox.add(tx, 'security.session.reuse_detected', { userId, sessionId: list[0] as string })
        return list
      })
    } catch (err) {
      await this.state.unmark(...pre).catch(() => undefined)
      throw err
    }
    const extra = ids.filter((id) => !pre.includes(id))
    if (extra.length > 0) await this.state.markRevoked(...extra)
    return ids
  }
}
