import { Inject, Injectable } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { REDIS } from '../../infra/redis/redis'
import { Clock } from '../time/clock'

/** How long a positive "session is usable" answer may be served from Redis. */
export const SESSION_OK_CACHE_SECONDS = 30

const okKey = (sid: string) => `auth:sess_ok:${sid}`
const revokedKey = (sid: string) => `auth:sess_revoked:${sid}`

/**
 * Is the session behind an access token still usable? (SECURITY_ARCHITECTURE §1.2, Phase 19.1)
 *
 * PostgreSQL is the durable source of truth: a session is usable only when it is not revoked, not
 * expired and its user's status is `active`. Redis holds two caches in front of it:
 *  - `sess_revoked:<sid>` — written BEFORE the database revocation commits, kept for the access
 *    token lifetime, so revocation is effective immediately on every instance;
 *  - `sess_ok:<sid>` — a positive answer cached for at most 30 s (SET NX: it can never overwrite a
 *    revocation marker).
 * Cache loss (Redis restart, eviction, flush) only causes a database lookup — it can never make a
 * revoked session usable again. If Redis is unreachable the guard fails closed (the request errors).
 */
@Injectable()
export class SessionState {
  /** Database lookups performed (observability / tests). */
  dbLookups = 0
  private readonly revokedTtl: number

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(ENV) env: Env,
  ) {
    this.revokedTtl = env.ACCESS_TOKEN_TTL_SECONDS + 60
  }

  async isUsable(sessionId: string, userId: string): Promise<boolean> {
    const [revoked, ok] = await this.redis.mget(revokedKey(sessionId), okKey(sessionId))
    if (revoked) return false
    if (ok === userId) return true
    this.dbLookups++
    const rows = await this.prisma.$queryRaw<{ usable: boolean }[]>`
      SELECT (s.revoked_at IS NULL AND s.expires_at > ${this.clock.now()} AND u.status = 'active') AS usable
      FROM auth_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ${sessionId}::uuid AND s.user_id = ${userId}::uuid`
    const usable = rows[0]?.usable === true
    if (usable) await this.redis.set(okKey(sessionId), userId, 'EX', SESSION_OK_CACHE_SECONDS, 'NX')
    else await this.redis.set(revokedKey(sessionId), '1', 'EX', this.revokedTtl)
    return usable
  }

  /**
   * Marks sessions unusable in Redis. Called before the database change commits (and again after,
   * for sessions created in between). Throws if Redis does not confirm, so a revocation is never
   * reported as done while access tokens could still pass the cache.
   */
  async markRevoked(...sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return
    const pipe = this.redis.multi()
    for (const sid of sessionIds) {
      pipe.set(revokedKey(sid), '1', 'EX', this.revokedTtl)
      pipe.del(okKey(sid))
    }
    const res = await pipe.exec()
    if (!res || res.some(([err]) => err)) throw new Error('could not record session revocation in Redis')
  }

  /** Withdraws markers written by a revocation whose database transaction failed. */
  async unmark(...sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return
    await this.redis.del(...sessionIds.map(revokedKey))
  }
}
