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
  loginFailuresPerAccount: { name: 'login_fail', limit: 5, windowMs: 15 * MIN },
  refreshPerSession: { name: 'refresh_sid', limit: 30, windowMs: MIN },
  publicPerIp: { name: 'public_ip', limit: 60, windowMs: MIN },
  userPerMinute: { name: 'user', limit: 300, windowMs: MIN },
} satisfies Record<string, RateLimitRule>

/** How long an account stays locked after too many failed logins. */
export const LOGIN_LOCK_MS = 15 * MIN
