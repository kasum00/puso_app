import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { REDIS } from '../../infra/redis/redis'
import { AppError } from '../errors/app-error'

export interface RateLimitRule {
  /** Logical bucket name, e.g. `otp_send_phone`. */
  name: string
  limit: number
  windowMs: number
}

export interface RateLimitResult {
  allowed: boolean
  /** Seconds until one more request would be allowed (0 when allowed). */
  retryAfter: number
}

// Sliding window log in a sorted set (SECURITY_ARCHITECTURE §2). Atomic in one script:
// drop entries older than the window, count, then either record this hit or report when the
// oldest entry leaves the window.
const SLIDING_WINDOW = `
local key, now, window, limit, member = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local wait = window
  if oldest[2] then wait = tonumber(oldest[2]) + window - now end
  return {0, wait}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0}
`
// Same window check without recording a hit.
const PEEK = `
local key, now, window, limit = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
if redis.call('ZCARD', key) >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local wait = window
  if oldest[2] then wait = tonumber(oldest[2]) + window - now end
  return {0, wait}
end
return {1, 0}
`
const COUNT = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', tonumber(ARGV[1]) - tonumber(ARGV[2]))
return redis.call('ZCARD', KEYS[1])
`

/**
 * Redis-backed limiter shared by every API instance. Keys hold pseudonymous ids only (HMACs of
 * phone/IP/login, or opaque user/session ids) — never raw phone numbers or IPs.
 * Fails closed: if Redis is unavailable the request errors instead of skipping the limit.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(rule: RateLimitRule, subject: string): string {
    return `rl:${rule.name}:${subject}`
  }

  async hit(rule: RateLimitRule, subject: string, now = Date.now()): Promise<RateLimitResult> {
    const res = (await this.redis.eval(SLIDING_WINDOW, 1, this.key(rule, subject), now, rule.windowMs, rule.limit, `${now}-${randomUUID()}`)) as [number, number]
    return { allowed: res[0] === 1, retryAfter: res[0] === 1 ? 0 : Math.max(1, Math.ceil(res[1] / 1000)) }
  }

  /** Records a hit and throws RATE_LIMITED (with Retry-After) when over the limit. */
  async consume(rule: RateLimitRule, subject: string, now = Date.now()): Promise<void> {
    const r = await this.hit(rule, subject, now)
    if (!r.allowed) throw new AppError('RATE_LIMITED', undefined, { retryAfter: r.retryAfter })
  }

  /** Would one more hit be allowed? Records nothing. */
  async peek(rule: RateLimitRule, subject: string, now = Date.now()): Promise<RateLimitResult> {
    const res = (await this.redis.eval(PEEK, 1, this.key(rule, subject), now, rule.windowMs, rule.limit)) as [number, number]
    return { allowed: res[0] === 1, retryAfter: res[0] === 1 ? 0 : Math.max(1, Math.ceil(res[1] / 1000)) }
  }

  async count(rule: RateLimitRule, subject: string, now = Date.now()): Promise<number> {
    return Number(await this.redis.eval(COUNT, 1, this.key(rule, subject), now, rule.windowMs))
  }

  async reset(rule: RateLimitRule, subject: string): Promise<void> {
    await this.redis.del(this.key(rule, subject))
  }
}

const MIN = 60_000
/** Limits from SECURITY_ARCHITECTURE §2. */
export const RATE_LIMITS = {
  otpSendPerPhone15m: { name: 'otp_send_phone_15m', limit: 3, windowMs: 15 * MIN },
  otpSendPerPhoneDay: { name: 'otp_send_phone_day', limit: 10, windowMs: 24 * 60 * MIN },
  otpSendPerIpHour: { name: 'otp_send_ip_hour', limit: 20, windowMs: 60 * MIN },
  loginPerIp: { name: 'login_ip', limit: 30, windowMs: 15 * MIN },
  /** Failed logins for one account (or unknown identifier) from one IP → that pair is locked (LOGIN_LOCK_MS). */
  loginFailuresPerAccountIp: { name: 'login_fail_acct_ip', limit: 5, windowMs: 15 * MIN },
  /** Failed logins for one account from all IPs → account-wide progressive throttle (ACCOUNT_THROTTLE_STEPS_MIN). */
  loginFailuresPerAccount: { name: 'login_fail_acct', limit: 20, windowMs: 60 * MIN },
  /** Wrong current password on PUT /me/password, per user. Separate from login: never locks login. */
  passwordChangeFailures: { name: 'pw_change_fail', limit: 5, windowMs: 15 * MIN },
  /** Wrong password when confirming a destructive action (account deletion). Separate bucket from password change. */
  reauthFailures: { name: 'reauth_fail', limit: 5, windowMs: 15 * MIN },
  refreshPerSession: { name: 'refresh_sid', limit: 30, windowMs: MIN },
  publicPerIp: { name: 'public_ip', limit: 60, windowMs: MIN },
  /** Phase 26: reading a shared report by token. A guessed token must not be brute-forceable from one address. */
  reportShareViewPerIp: { name: 'report_share_view_ip', limit: 30, windowMs: MIN },
  /** Phase 27: 30 assistant messages per hour per user (cost control, AI_INTEGRATION_ARCHITECTURE §5). */
  aiMessagesPerUser: { name: 'ai_messages_user', limit: 30, windowMs: 60 * MIN },
  userPerMinute: { name: 'user', limit: 300, windowMs: MIN },
} satisfies Record<string, RateLimitRule>

/** How long an (account, IP) pair stays locked after too many failed logins from that IP. */
export const LOGIN_LOCK_MS = 15 * MIN
/**
 * Account-wide throttle durations (minutes) for successive throttles within 24 h. An attacker
 * spread over many IPs can delay password login for the owner by at most these amounts; OTP login
 * and recovery keep working, so the owner is never locked out of the account (M-10).
 */
export const ACCOUNT_THROTTLE_STEPS_MIN = [5, 15, 30, 60] as const
