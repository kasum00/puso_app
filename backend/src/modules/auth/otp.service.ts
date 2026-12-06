import { randomInt, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { OtpChallenge } from '@prisma/client'
import { ENV, type Env } from '../../config/env'
import { hexEquals, keyedHash, randomToken, seal } from '../../common/crypto/hashing'
import { AppError } from '../../common/errors/app-error'
import { RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { SmsDispatcher, type SmsJob } from '../../infra/sms/sms-queue'

export const OTP_TTL_MS = 5 * 60_000
export const OTP_RESEND_AFTER_MS = 60_000
export const OTP_MAX_ATTEMPTS = 5

export type OtpPurpose = 'register' | 'login' | 'recovery' | 'phone_change'

/**
 * What to send for a new challenge:
 *  - `code`           a real OTP is generated and sent;
 *  - `account_exists` a notice instead of a code (number already registered) — decoy challenge;
 *  - `suppressed`     nothing is sent (unknown number on recovery) — decoy challenge.
 * Decoy challenges look identical to the caller and can never be verified.
 */
export type OtpDelivery = 'code' | 'account_exists' | 'suppressed'

export interface OtpChallengeView {
  challengeId: string
  expiresAt: string
  resendAfter: string
}

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sms: SmsDispatcher,
    private readonly limiter: RateLimiter,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private hashCode(challengeId: string, code: string): string {
    return keyedHash(this.env.OTP_PEPPER, 'otp', challengeId, code)
  }

  /** Per-phone and per-IP send limits. Applied identically whether or not the number has an account. */
  async enforceSendLimits(phone: string, ipHash: string): Promise<void> {
    const phoneKey = keyedHash(this.env.LOG_HASH_PEPPER, 'phone', phone)
    await this.limiter.consume(RATE_LIMITS.otpSendPerIpHour, ipHash)
    await this.limiter.consume(RATE_LIMITS.otpSendPerPhone15m, phoneKey)
    await this.limiter.consume(RATE_LIMITS.otpSendPerPhoneDay, phoneKey)
  }

  /**
   * Inserts the challenge (inside `tx` when given) and returns the delivery job to pass to
   * `enqueue()` AFTER the transaction commits. The plaintext code exists only in memory here and,
   * sealed, in the short-lived queue job — never in the database, outbox or audit log.
   */
  async create(
    args: { phone: string; userId: string | null; purpose: OtpPurpose; delivery: OtpDelivery; ipHash: string },
    tx: Tx = this.prisma,
  ): Promise<{ challenge: OtpChallenge; job: SmsJob }> {
    const id = randomUUID()
    const now = this.clock.now()
    const code = args.delivery === 'code' ? String(randomInt(0, 1_000_000)).padStart(6, '0') : null
    // Decoys store the hash of a random secret nobody knows, so they can never verify.
    const codeHash = this.hashCode(id, code ?? randomToken())
    const challenge = await tx.otpChallenge.create({
      data: {
        id,
        phoneE164: args.phone,
        userId: args.delivery === 'code' ? args.userId : null,
        purpose: args.purpose,
        codeHash,
        deliveryStatus: args.delivery === 'suppressed' ? 'suppressed' : 'queued',
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        createdIpHash: args.ipHash,
        createdAt: now,
      },
    })
    const job: SmsJob =
      code !== null
        ? { type: 'otp_challenge', challengeId: id, message: 'code', sealedCode: seal(this.env.OTP_PEPPER, id, code) }
        : { type: 'otp_challenge', challengeId: id, message: args.delivery === 'account_exists' ? 'account_exists' : 'none' }
    return { challenge, job }
  }

  /**
   * Hands the SMS to the delivery queue. Every challenge — decoys included — enqueues exactly one
   * job, so the request does the same work whether or not the number has an account, and the
   * response never waits for (or reveals) the provider. The real outcome is written to
   * `otp_challenges.delivery_status` by the worker; the user can resend after `resendAfter`.
   */
  async enqueue(job: SmsJob): Promise<void> {
    if (job.type !== 'otp_challenge') throw new Error('enqueue() is for OTP challenge jobs')
    await this.sms.dispatch(job, `otp-${job.challengeId}`)
  }

  view(c: OtpChallenge): OtpChallengeView {
    return {
      challengeId: c.id,
      expiresAt: c.expiresAt.toISOString(),
      resendAfter: new Date(c.createdAt.getTime() + OTP_RESEND_AFTER_MS).toISOString(),
    }
  }

  async findForResend(challengeId: string): Promise<OtpChallenge> {
    const c = await this.prisma.otpChallenge.findUnique({ where: { id: challengeId } })
    if (!c || c.consumedAt) throw new AppError('OTP_INVALID')
    const wait = c.createdAt.getTime() + OTP_RESEND_AFTER_MS - this.clock.now().getTime()
    if (wait > 0) throw new AppError('OTP_RESEND_TOO_SOON', undefined, { retryAfter: Math.ceil(wait / 1000) })
    return c
  }

  /** Invalidates a challenge that is being replaced (resend) or superseded. */
  async retire(where: { id?: string; userId?: string; purpose: OtpPurpose }, tx: Tx = this.prisma): Promise<void> {
    await tx.otpChallenge.updateMany({ where: { ...where, consumedAt: null }, data: { consumedAt: this.clock.now() } })
  }

  /**
   * Step 1 of verification: checks state and counts the attempt in its own committed statement,
   * so a failed guess is never rolled back. Returns the challenge if the code matches.
   */
  async checkCode(challengeId: string, code: string, purposes: OtpPurpose[]): Promise<OtpChallenge> {
    const c = await this.prisma.otpChallenge.findUnique({ where: { id: challengeId } })
    if (!c || c.consumedAt || !purposes.includes(c.purpose as OtpPurpose)) throw new AppError('OTP_INVALID')
    if (c.expiresAt.getTime() <= this.clock.now().getTime()) throw new AppError('OTP_EXPIRED')
    if (c.attempts >= OTP_MAX_ATTEMPTS) throw new AppError('OTP_ATTEMPTS_EXCEEDED')
    const counted = await this.prisma.otpChallenge.updateMany({
      where: { id: c.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    })
    if (counted.count === 0) throw new AppError('OTP_ATTEMPTS_EXCEEDED')
    if (!hexEquals(this.hashCode(c.id, code), c.codeHash)) {
      throw new AppError(c.attempts + 1 >= OTP_MAX_ATTEMPTS ? 'OTP_ATTEMPTS_EXCEEDED' : 'OTP_INVALID')
    }
    return c
  }

  /** Step 2: marks the challenge consumed inside the caller's transaction (single use). */
  async consume(challengeId: string, tx: Tx): Promise<void> {
    const r = await tx.otpChallenge.updateMany({ where: { id: challengeId, consumedAt: null }, data: { consumedAt: this.clock.now() } })
    if (r.count !== 1) throw new AppError('OTP_INVALID')
  }
}
