import { Inject, Injectable } from '@nestjs/common'
import type { Redis } from 'ioredis'
import type { User, UserProfile } from '@prisma/client'
import { ENV, type Env } from '../../config/env'
import { AuditService } from '../../common/audit/audit.service'
import { keyedHash } from '../../common/crypto/hashing'
import { AppError } from '../../common/errors/app-error'
import { LOGIN_LOCK_MS, RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { REDIS } from '../../infra/redis/redis'
import { SmsSender } from '../../infra/sms/sms-sender'
import { toMe, type Me } from '../users'
import { normalizePhone, parseLogin } from './identifiers'
import { OtpService, type OtpChallengeView } from './otp.service'
import { PasswordHasher } from './password'
import type { RequestContext } from './request-context'
import type { ChangePasswordBody, LoginBody, OtpResendBody, OtpVerifyBody, RecoveryCompleteBody, RecoveryStartBody, RegisterBody } from './schemas'
import { SessionsService } from './sessions.service'

export interface LoginResult {
  accessToken: string
  tokenType: 'Bearer'
  expiresIn: number
  user: Me
  refreshToken: string
  refreshExpiresAt: Date
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly sessions: SessionsService,
    private readonly passwords: PasswordHasher,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly sms: SmsSender,
    private readonly clock: Clock,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Per-IP limit for every public auth endpoint (SECURITY_ARCHITECTURE §2). */
  async enforcePublicLimit(ctx: RequestContext): Promise<void> {
    await this.limiter.consume(RATE_LIMITS.publicPerIp, ctx.ipHash)
  }

  // -------------------------------------------------------------------------
  // Registration — always 202 with the same body shape (no account enumeration).
  // -------------------------------------------------------------------------
  async register(body: RegisterBody, ctx: RequestContext): Promise<OtpChallengeView> {
    await this.otp.enforceSendLimits(body.phone, ctx.ipHash)
    // Hash on every path so new and existing numbers take the same time.
    const passwordHash = await this.passwords.hash(body.password)
    const { challenge, send } = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { phoneE164: body.phone } })
      if (existing && existing.status !== 'pending_verification') {
        return this.otp.create({ phone: body.phone, userId: null, purpose: 'register', delivery: 'account_exists', ipHash: ctx.ipHash }, tx)
      }
      // An email that belongs to someone else is silently not attached (revealing it would enumerate accounts).
      const emailTaken = body.email ? await tx.user.findFirst({ where: { email: body.email, NOT: { phoneE164: body.phone } }, select: { id: true } }) : null
      const email = body.email && !emailTaken ? body.email : null
      let userId: string
      if (existing) {
        // Re-registration of an unverified number: the latest attempt wins and every earlier
        // challenge is retired, so only someone who receives the newest SMS can activate it.
        await tx.user.update({ where: { id: existing.id }, data: { passwordHash, email } })
        await tx.userProfile.upsert({ where: { userId: existing.id }, create: { userId: existing.id, fullName: body.fullName }, update: { fullName: body.fullName } })
        await this.otp.retire({ userId: existing.id, purpose: 'register' }, tx)
        userId = existing.id
      } else {
        const user = await tx.user.create({ data: { phoneE164: body.phone, email, passwordHash, createdAt: this.clock.now(), profile: { create: { fullName: body.fullName } } } })
        userId = user.id
      }
      return this.otp.create({ phone: body.phone, userId, purpose: 'register', delivery: 'code', ipHash: ctx.ipHash }, tx)
    })
    await this.otp.deliver(challenge, send)
    return this.otp.view(challenge)
  }

  async resend(body: OtpResendBody, ctx: RequestContext): Promise<OtpChallengeView> {
    const old = await this.otp.findForResend(body.challengeId)
    await this.otp.enforceSendLimits(old.phoneE164, ctx.ipHash)
    const purpose = old.purpose as 'register' | 'recovery'
    const { challenge, send } = await this.prisma.$transaction(async (tx) => {
      await this.otp.retire({ id: old.id, purpose }, tx)
      const user = await tx.user.findUnique({ where: { phoneE164: old.phoneE164 } })
      if (purpose === 'register') {
        if (user?.status === 'pending_verification') return this.otp.create({ phone: old.phoneE164, userId: user.id, purpose, delivery: 'code', ipHash: ctx.ipHash }, tx)
        return this.otp.create({ phone: old.phoneE164, userId: null, purpose, delivery: user ? 'account_exists' : 'suppressed', ipHash: ctx.ipHash }, tx)
      }
      if (purpose === 'recovery' && user?.status === 'active') return this.otp.create({ phone: old.phoneE164, userId: user.id, purpose, delivery: 'code', ipHash: ctx.ipHash }, tx)
      return this.otp.create({ phone: old.phoneE164, userId: null, purpose, delivery: 'suppressed', ipHash: ctx.ipHash }, tx)
    })
    await this.otp.deliver(challenge, send)
    return this.otp.view(challenge)
  }

  /** Verifies a registration OTP: activates the account and opens a session. */
  async verifyRegistration(body: OtpVerifyBody, ctx: RequestContext): Promise<LoginResult> {
    const c = await this.verifyOrAudit(body.challengeId, body.code, ['register'], ctx)
    if (!c.userId) throw new AppError('OTP_INVALID')
    const userId = c.userId
    const now = this.clock.now()
    const { user, profile, opened } = await this.prisma.$transaction(async (tx) => {
      await this.otp.consume(c.id, tx)
      const activated = await tx.user.updateMany({ where: { id: userId, status: 'pending_verification' }, data: { status: 'active', phoneVerifiedAt: now } })
      if (activated.count !== 1) throw new AppError('OTP_INVALID')
      await this.otp.retire({ userId, purpose: 'register' }, tx)
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } })
      const opened = await this.sessions.open(tx, user, ctx)
      await this.audit.record({ action: 'auth.user.registered', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId, resourceType: 'auth_session', resourceId: opened.sessionId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return { user, profile: user.profile, opened }
    })
    return this.loginResult(user, profile, opened)
  }

  // -------------------------------------------------------------------------
  // Password login — one generic error, constant work, lockout per account.
  // -------------------------------------------------------------------------
  async login(body: LoginBody, ctx: RequestContext): Promise<LoginResult> {
    await this.limiter.consume(RATE_LIMITS.loginPerIp, ctx.ipHash)
    const id = parseLogin(body.login)
    const user = id
      ? await this.prisma.user.findUnique({ where: id.kind === 'phone' ? { phoneE164: id.phone } : { email: id.email }, include: { profile: true } })
      : null
    // Lockout bucket: the account if it exists, otherwise the normalized identifier, so unknown
    // identifiers lock exactly like real ones.
    const subject = user ? `u:${user.id}` : `l:${keyedHash(this.env.LOG_HASH_PEPPER, 'login', id ? (id.kind === 'phone' ? id.phone : id.email) : body.login)}`
    const lockTtl = await this.redis.pttl(`auth:login_lock:${subject}`)
    if (lockTtl > 0) {
      await this.passwords.verify(null, body.password) // keep timing uniform
      throw new AppError('ACCOUNT_LOCKED', undefined, { retryAfter: Math.ceil(lockTtl / 1000) })
    }
    const eligible = user && user.status === 'active' ? user : null
    const ok = await this.passwords.verify(eligible?.passwordHash, body.password)
    if (!ok || !eligible) {
      await this.recordLoginFailure(subject, user, ctx)
      throw new AppError('INVALID_CREDENTIALS')
    }
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccount, subject)
    const rehash = eligible.passwordHash && this.passwords.needsRehash(eligible.passwordHash) ? await this.passwords.hash(body.password) : null
    const opened = await this.prisma.$transaction(async (tx) => {
      if (rehash) await tx.user.update({ where: { id: eligible.id }, data: { passwordHash: rehash } })
      const opened = await this.sessions.open(tx, eligible, ctx)
      await this.audit.record({ action: 'auth.login.succeeded', outcome: 'allowed', actorType: 'user', actorUserId: eligible.id, subjectUserId: eligible.id, resourceType: 'auth_session', resourceId: opened.sessionId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return opened
    })
    return this.loginResult(eligible, eligible.profile, opened)
  }

  private async recordLoginFailure(subject: string, user: (User & { profile: UserProfile | null }) | null, ctx: RequestContext): Promise<void> {
    const hit = await this.limiter.hit(RATE_LIMITS.loginFailuresPerAccount, subject)
    const failures = await this.limiter.count(RATE_LIMITS.loginFailuresPerAccount, subject)
    let locked = false
    if (!hit.allowed || failures >= RATE_LIMITS.loginFailuresPerAccount.limit) {
      locked = (await this.redis.set(`auth:login_lock:${subject}`, '1', 'PX', LOGIN_LOCK_MS, 'NX')) === 'OK'
      if (locked) await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccount, subject)
    }
    await this.audit.record({
      action: locked ? 'auth.login.locked' : 'auth.login.failed',
      outcome: 'denied',
      actorType: 'anonymous',
      subjectUserId: user?.id ?? null,
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
      clientLabel: ctx.clientLabel,
      details: { knownAccount: user !== null },
    })
    // Tell the real owner their account was locked (SECURITY_ARCHITECTURE §2). Failures are logged, not fatal.
    if (locked && user?.status === 'active') {
      await this.sms.send(user.phoneE164, { kind: 'account_locked', minutes: LOGIN_LOCK_MS / 60_000 }).catch(() => undefined)
    }
  }

  // -------------------------------------------------------------------------
  // Recovery — always 202; OTP only to active accounts.
  // -------------------------------------------------------------------------
  async startRecovery(body: RecoveryStartBody, ctx: RequestContext): Promise<OtpChallengeView> {
    const phone = normalizePhone(body.phone)
    if (!phone) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'phone', message: 'Số điện thoại không hợp lệ' }] })
    await this.otp.enforceSendLimits(phone, ctx.ipHash)
    const user = await this.prisma.user.findUnique({ where: { phoneE164: phone }, select: { id: true, status: true } })
    const active = user?.status === 'active'
    const { challenge, send } = await this.otp.create({ phone, userId: active ? user.id : null, purpose: 'recovery', delivery: active ? 'code' : 'suppressed', ipHash: ctx.ipHash })
    await this.otp.deliver(challenge, send)
    return this.otp.view(challenge)
  }

  async completeRecovery(body: RecoveryCompleteBody, ctx: RequestContext): Promise<void> {
    const c = await this.verifyOrAudit(body.challengeId, body.code, ['recovery'], ctx)
    if (!c.userId) throw new AppError('OTP_INVALID')
    const userId = c.userId
    const passwordHash = await this.passwords.hash(body.newPassword)
    const user = await this.prisma.$transaction(async (tx) => {
      await this.otp.consume(c.id, tx)
      const updated = await tx.user.updateMany({ where: { id: userId, status: 'active' }, data: { passwordHash } })
      if (updated.count !== 1) throw new AppError('OTP_INVALID')
      await this.otp.retire({ userId, purpose: 'recovery' }, tx)
      await this.audit.record({ action: 'auth.password.reset', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return tx.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, phoneE164: true, email: true } })
    })
    await this.sessions.revoke(userId, 'all', 'password_reset', ctx)
    await this.clearLoginLock(user)
  }

  async changePassword(principal: { userId: string; sessionId: string }, body: ChangePasswordBody, ctx: RequestContext): Promise<void> {
    const subject = `u:${principal.userId}`
    const lockTtl = await this.redis.pttl(`auth:login_lock:${subject}`)
    if (lockTtl > 0) throw new AppError('ACCOUNT_LOCKED', undefined, { retryAfter: Math.ceil(lockTtl / 1000) })
    const user = await this.prisma.user.findUnique({ where: { id: principal.userId }, include: { profile: true } })
    if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
    if (!(await this.passwords.verify(user.passwordHash, body.currentPassword))) {
      await this.recordLoginFailure(subject, user, ctx)
      throw new AppError('INVALID_CREDENTIALS')
    }
    const passwordHash = await this.passwords.hash(body.newPassword)
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } })
      await this.audit.record({ action: 'auth.password.changed', outcome: 'allowed', actorType: 'user', actorUserId: user.id, subjectUserId: user.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
    })
    await this.sessions.revoke(user.id, { allExcept: principal.sessionId }, 'password_changed', ctx)
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccount, subject)
  }

  // -------------------------------------------------------------------------

  private async verifyOrAudit(challengeId: string, code: string, purposes: ('register' | 'recovery')[], ctx: RequestContext) {
    try {
      return await this.otp.checkCode(challengeId, code, purposes)
    } catch (err) {
      if (err instanceof AppError && err.code === 'OTP_ATTEMPTS_EXCEEDED') {
        await this.audit.record({ action: 'auth.otp.attempts_exceeded', outcome: 'denied', actorType: 'anonymous', resourceType: 'otp_challenge', resourceId: challengeId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel })
      }
      throw err
    }
  }

  private async clearLoginLock(user: { id: string }): Promise<void> {
    await this.redis.del(`auth:login_lock:u:${user.id}`)
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccount, `u:${user.id}`)
  }

  private loginResult(user: User, profile: UserProfile | null, opened: { sessionId: string; refreshToken: string; refreshExpiresAt: Date }): LoginResult {
    return {
      ...this.sessions.issueAccess(user, opened.sessionId),
      tokenType: 'Bearer',
      user: toMe(user, profile),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.refreshExpiresAt,
    }
  }
}
