import { Inject, Injectable } from '@nestjs/common'
import type { Redis } from 'ioredis'
import type { User, UserProfile } from '@prisma/client'
import { ENV, type Env } from '../../config/env'
import { AuditService } from '../../common/audit/audit.service'
import { keyedHash } from '../../common/crypto/hashing'
import { AppError } from '../../common/errors/app-error'
import { ACCOUNT_THROTTLE_STEPS_MIN, LOGIN_LOCK_MS, RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { REDIS } from '../../infra/redis/redis'
import { SmsDispatcher } from '../../infra/sms/sms-queue'
import { toMe, type Me } from '../../common/identity/me'
import { normalizePhone, parseLogin } from './identifiers'
import { OtpService, type OtpChallengeView } from './otp.service'
import type { OtpChallenge } from '@prisma/client'
import { PasswordHasher } from './password'
import type { RequestContext } from './request-context'
import type { ChangePasswordBody, LoginBody, OtpLoginStartBody, OtpResendBody, OtpVerifyBody, RecoveryCompleteBody, RecoveryStartBody, RegisterBody } from './schemas'
import { SessionsService } from './sessions.service'

const lockKey = (subject: string) => `auth:login_lock:${subject}`
const pairLockKey = (subject: string, ipHash: string) => `auth:login_lock:${subject}:ip:${ipHash}`
const throttleLevelKey = (subject: string) => `auth:login_throttle_level:${subject}`
const lockNoticeKey = (userId: string) => `auth:lock_notice:${userId}`
/** At most one "your account was locked" SMS per account per hour, however many IPs trigger it. */
const LOCK_NOTICE_SECONDS = 3600

/** Accounts that may prove their identity. A suspended owner gets a 403 only AFTER proof. */
const CAN_AUTHENTICATE = new Set(['active', 'suspended'])
const NIL_UUID = '00000000-0000-0000-0000-000000000000'
const SUSPENDED_DETAIL = 'Tài khoản đang bị tạm ngưng. Vui lòng liên hệ hỗ trợ.'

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
    private readonly sms: SmsDispatcher,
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
    const { challenge, job } = await this.prisma.$transaction(async (tx) => {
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
    await this.otp.enqueue(job)
    return this.otp.view(challenge)
  }

  async resend(body: OtpResendBody, ctx: RequestContext): Promise<OtpChallengeView> {
    const old = await this.otp.findForResend(body.challengeId)
    await this.otp.enforceSendLimits(old.phoneE164, ctx.ipHash)
    const purpose = old.purpose as 'register' | 'login' | 'recovery'
    const { challenge, job } = await this.prisma.$transaction(async (tx) => {
      await this.otp.retire({ id: old.id, purpose }, tx)
      const user = await tx.user.findUnique({ where: { phoneE164: old.phoneE164 } })
      if (purpose === 'register') {
        if (user?.status === 'pending_verification') return this.otp.create({ phone: old.phoneE164, userId: user.id, purpose, delivery: 'code', ipHash: ctx.ipHash }, tx)
        return this.otp.create({ phone: old.phoneE164, userId: null, purpose, delivery: user ? 'account_exists' : 'suppressed', ipHash: ctx.ipHash }, tx)
      }
      const eligible = purpose === 'login' ? user !== null && CAN_AUTHENTICATE.has(user.status) : user?.status === 'active'
      if (eligible && user) return this.otp.create({ phone: old.phoneE164, userId: user.id, purpose, delivery: 'code', ipHash: ctx.ipHash }, tx)
      return this.otp.create({ phone: old.phoneE164, userId: null, purpose, delivery: 'suppressed', ipHash: ctx.ipHash }, tx)
    })
    await this.otp.enqueue(job)
    return this.otp.view(challenge)
  }

  /** POST /auth/otp/verify: completes registration or passwordless login, by the challenge's purpose. */
  async verifyOtp(body: OtpVerifyBody, ctx: RequestContext): Promise<LoginResult> {
    const c = await this.verifyOrAudit(body.challengeId, body.code, ['register', 'login'], ctx)
    if (!c.userId) throw new AppError('OTP_INVALID')
    return c.purpose === 'login' ? this.completeOtpLogin(c, ctx) : this.verifyRegistration(c, ctx)
  }

  /** Activates the account and opens a session. */
  private async verifyRegistration(c: OtpChallenge, ctx: RequestContext): Promise<LoginResult> {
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
  // Passwordless login ("Đăng nhập bằng OTP") — always 202, code only to an account that can log in.
  // -------------------------------------------------------------------------
  async startOtpLogin(body: OtpLoginStartBody, ctx: RequestContext): Promise<OtpChallengeView> {
    const phone = normalizePhone(body.phone)
    if (!phone) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'phone', message: 'Số điện thoại không hợp lệ' }] })
    await this.otp.enforceSendLimits(phone, ctx.ipHash)
    const { challenge, job } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { phoneE164: phone }, select: { id: true, status: true } })
      const eligible = user !== null && CAN_AUTHENTICATE.has(user.status)
      // A new login code replaces any earlier one for the same account. The statement also runs for
      // unknown numbers (matching nothing) so both paths do the same database work.
      await this.otp.retire({ userId: eligible ? user.id : NIL_UUID, purpose: 'login' }, tx)
      return this.otp.create({ phone, userId: eligible ? user.id : null, purpose: 'login', delivery: eligible ? 'code' : 'suppressed', ipHash: ctx.ipHash }, tx)
    })
    await this.otp.enqueue(job)
    return this.otp.view(challenge)
  }

  /**
   * The code is consumed first (single use), then the account is checked: a suspended owner gets
   * 403 and no session. OTP login deliberately ignores the password-login throttle so that an
   * attacker guessing passwords cannot lock the owner out (M-10); its own limits are the OTP
   * send limits and the 5 attempts per challenge.
   */
  private async completeOtpLogin(c: OtpChallenge, ctx: RequestContext): Promise<LoginResult> {
    const userId = c.userId as string
    const r = await this.prisma.$transaction(async (tx) => {
      await this.otp.consume(c.id, tx)
      const user = await tx.user.findUnique({ where: { id: userId }, include: { profile: true } })
      if (!user || user.status !== 'active') return { denied: user?.status ?? 'missing' } as const
      const opened = await this.sessions.open(tx, user, ctx)
      await this.audit.record({ action: 'auth.login.succeeded', outcome: 'allowed', actorType: 'user', actorUserId: user.id, subjectUserId: user.id, resourceType: 'auth_session', resourceId: opened.sessionId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { method: 'otp' } }, tx)
      return { user, opened } as const
    })
    if ('denied' in r) {
      if (r.denied === 'suspended') await this.denySuspended(userId, 'otp', ctx)
      throw new AppError('OTP_INVALID')
    }
    return this.loginResult(r.user, r.user.profile, r.opened)
  }

  // -------------------------------------------------------------------------
  // Password login — one generic error, constant work, layered throttling (M-10):
  //  * (account, IP) pair: 5 failures / 15 min → that pair locked for 15 min;
  //  * account, all IPs:   20 failures / 60 min → account-wide throttle, progressive 5→15→30→60 min;
  //  * IP:                 30 attempts / 15 min (loginPerIp).
  // Unknown identifiers are throttled exactly like real accounts. OTP login and recovery are not
  // affected, so throttling can delay but never lock the owner out.
  // -------------------------------------------------------------------------
  async login(body: LoginBody, ctx: RequestContext): Promise<LoginResult> {
    await this.limiter.consume(RATE_LIMITS.loginPerIp, ctx.ipHash)
    const id = parseLogin(body.login)
    const user = id
      ? await this.prisma.user.findUnique({ where: id.kind === 'phone' ? { phoneE164: id.phone } : { email: id.email }, include: { profile: true } })
      : null
    const subject = user ? `u:${user.id}` : `l:${keyedHash(this.env.LOG_HASH_PEPPER, 'login', id ? (id.kind === 'phone' ? id.phone : id.email) : body.login)}`
    const [pairTtl, accountTtl] = await Promise.all([this.redis.pttl(pairLockKey(subject, ctx.ipHash)), this.redis.pttl(lockKey(subject))])
    const wait = Math.max(pairTtl, accountTtl)
    if (wait > 0) {
      await this.passwords.verify(null, body.password) // keep timing uniform
      throw new AppError('ACCOUNT_LOCKED', undefined, { retryAfter: Math.ceil(wait / 1000) })
    }
    const candidate = user && CAN_AUTHENTICATE.has(user.status) ? user : null
    const ok = await this.passwords.verify(candidate?.passwordHash, body.password)
    if (!ok || !candidate) {
      await this.recordLoginFailure(subject, user, ctx)
      throw new AppError('INVALID_CREDENTIALS')
    }
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccountIp, `${subject}:${ctx.ipHash}`)
    if (candidate.status === 'suspended') await this.denySuspended(candidate.id, 'password', ctx)
    const rehash = candidate.passwordHash && this.passwords.needsRehash(candidate.passwordHash) ? await this.passwords.hash(body.password) : null
    const opened = await this.prisma.$transaction(async (tx) => {
      if (rehash) await tx.user.update({ where: { id: candidate.id }, data: { passwordHash: rehash } })
      const opened = await this.sessions.open(tx, candidate, ctx)
      await this.audit.record({ action: 'auth.login.succeeded', outcome: 'allowed', actorType: 'user', actorUserId: candidate.id, subjectUserId: candidate.id, resourceType: 'auth_session', resourceId: opened.sessionId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { method: 'password' } }, tx)
      return opened
    })
    return this.loginResult(candidate, candidate.profile, opened)
  }

  private async denySuspended(userId: string, method: 'password' | 'otp', ctx: RequestContext): Promise<never> {
    await this.audit.record({ action: 'auth.login.denied', outcome: 'denied', actorType: 'user', actorUserId: userId, subjectUserId: userId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { reason: 'account_suspended', method } })
    throw new AppError('FORBIDDEN', SUSPENDED_DETAIL)
  }

  private async recordLoginFailure(subject: string, user: (User & { profile: UserProfile | null }) | null, ctx: RequestContext): Promise<void> {
    const pairSubject = `${subject}:${ctx.ipHash}`
    const pairRule = RATE_LIMITS.loginFailuresPerAccountIp
    const accountRule = RATE_LIMITS.loginFailuresPerAccount
    const pairHit = await this.limiter.hit(pairRule, pairSubject)
    const accountHit = await this.limiter.hit(accountRule, subject)
    let pairLocked = false
    let throttleMinutes = 0
    if (!pairHit.allowed || (await this.limiter.count(pairRule, pairSubject)) >= pairRule.limit) {
      pairLocked = (await this.redis.set(pairLockKey(subject, ctx.ipHash), '1', 'PX', LOGIN_LOCK_MS, 'NX')) === 'OK'
      if (pairLocked) await this.limiter.reset(pairRule, pairSubject)
    }
    if (!accountHit.allowed || (await this.limiter.count(accountRule, subject)) >= accountRule.limit) {
      if ((await this.redis.exists(lockKey(subject))) === 0) {
        const level = await this.redis.incr(throttleLevelKey(subject))
        await this.redis.expire(throttleLevelKey(subject), 86_400)
        const minutes = ACCOUNT_THROTTLE_STEPS_MIN[Math.min(level, ACCOUNT_THROTTLE_STEPS_MIN.length) - 1] as number
        if ((await this.redis.set(lockKey(subject), '1', 'PX', minutes * 60_000, 'NX')) === 'OK') {
          throttleMinutes = minutes
          await this.limiter.reset(accountRule, subject)
        }
      }
    }
    await this.audit.record({
      action: throttleMinutes > 0 ? 'auth.login.throttled' : pairLocked ? 'auth.login.locked' : 'auth.login.failed',
      outcome: 'denied',
      actorType: 'anonymous',
      subjectUserId: user?.id ?? null,
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
      clientLabel: ctx.clientLabel,
      details: { knownAccount: user !== null, ...(throttleMinutes > 0 ? { scope: 'account', minutes: throttleMinutes } : pairLocked ? { scope: 'account_ip', minutes: LOGIN_LOCK_MS / 60_000 } : {}) },
    })
    // Tell the real owner (SECURITY_ARCHITECTURE §2), at most once an hour. Queued; never blocks the response.
    if ((pairLocked || throttleMinutes > 0) && user?.status === 'active') {
      if ((await this.redis.set(lockNoticeKey(user.id), '1', 'EX', LOCK_NOTICE_SECONDS, 'NX')) === 'OK') {
        const minutes = throttleMinutes > 0 ? throttleMinutes : LOGIN_LOCK_MS / 60_000
        await this.sms.dispatch({ type: 'account_locked', userId: user.id, minutes }, `locked-${user.id}-${this.clock.now().getTime()}`)
      }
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
    const { challenge, job } = await this.otp.create({ phone, userId: active ? user.id : null, purpose: 'recovery', delivery: active ? 'code' : 'suppressed', ipHash: ctx.ipHash })
    await this.otp.enqueue(job)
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
    await this.clearLoginLock(user, ctx)
  }

  /**
   * Wrong current passwords are limited per user (5 / 15 min → 429) and audited as
   * `auth.password.change_failed` by the authenticated user — they are not login failures and never
   * lock password login.
   */
  async changePassword(principal: { userId: string; sessionId: string }, body: ChangePasswordBody, ctx: RequestContext): Promise<void> {
    const rule = RATE_LIMITS.passwordChangeFailures
    const allowed = await this.limiter.peek(rule, principal.userId)
    if (!allowed.allowed) throw new AppError('RATE_LIMITED', undefined, { retryAfter: allowed.retryAfter })
    const user = await this.prisma.user.findUnique({ where: { id: principal.userId } })
    if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
    if (!(await this.passwords.verify(user.passwordHash, body.currentPassword))) {
      await this.limiter.hit(rule, principal.userId)
      await this.audit.record({ action: 'auth.password.change_failed', outcome: 'denied', actorType: 'user', actorUserId: user.id, subjectUserId: user.id, resourceType: 'auth_session', resourceId: principal.sessionId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { reason: 'wrong_current_password' } })
      throw new AppError('INVALID_CREDENTIALS')
    }
    const passwordHash = await this.passwords.hash(body.newPassword)
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } })
      await this.audit.record({ action: 'auth.password.changed', outcome: 'allowed', actorType: 'user', actorUserId: user.id, subjectUserId: user.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
    })
    await this.sessions.revoke(user.id, { allExcept: principal.sessionId }, 'password_changed', ctx)
    await this.limiter.reset(rule, principal.userId)
  }

  // -------------------------------------------------------------------------

  private async verifyOrAudit(challengeId: string, code: string, purposes: ('register' | 'login' | 'recovery')[], ctx: RequestContext) {
    try {
      return await this.otp.checkCode(challengeId, code, purposes)
    } catch (err) {
      if (err instanceof AppError && err.code === 'OTP_ATTEMPTS_EXCEEDED') {
        await this.audit.record({ action: 'auth.otp.attempts_exceeded', outcome: 'denied', actorType: 'anonymous', resourceType: 'otp_challenge', resourceId: challengeId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel })
      }
      throw err
    }
  }

  /** After a successful recovery the owner has proved control of the phone: lift password throttles. */
  private async clearLoginLock(user: { id: string }, ctx: RequestContext): Promise<void> {
    const subject = `u:${user.id}`
    await this.redis.del(lockKey(subject), pairLockKey(subject, ctx.ipHash), throttleLevelKey(subject))
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccount, subject)
    await this.limiter.reset(RATE_LIMITS.loginFailuresPerAccountIp, `${subject}:${ctx.ipHash}`)
  }

  private async loginResult(user: User, profile: UserProfile | null, opened: { sessionId: string; refreshToken: string; refreshExpiresAt: Date }): Promise<LoginResult> {
    return {
      ...(await this.sessions.issueAccess(user, opened.sessionId)),
      tokenType: 'Bearer',
      user: toMe(user, profile),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.refreshExpiresAt,
    }
  }
}
