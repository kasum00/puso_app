import { Inject, Injectable } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { ENV, type Env } from '../../config/env'
import { REDIS } from '../../infra/redis/redis'

/**
 * Revoked session ids (SECURITY_ARCHITECTURE §1.2). An access token lives at most
 * ACCESS_TOKEN_TTL_SECONDS, so the marker only needs to outlive that; after it expires the
 * token is dead anyway and the refresh path checks the database.
 */
@Injectable()
export class SessionRevocation {
  private readonly ttlSeconds: number
  constructor(@Inject(REDIS) private readonly redis: Redis, @Inject(ENV) env: Env) {
    this.ttlSeconds = env.ACCESS_TOKEN_TTL_SECONDS + 60
  }

  private key(sid: string) {
    return `auth:revoked_sid:${sid}`
  }

  async markRevoked(...sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return
    const pipe = this.redis.multi()
    for (const sid of sessionIds) pipe.set(this.key(sid), '1', 'EX', this.ttlSeconds)
    const res = await pipe.exec()
    const failed = res?.find(([err]) => err)
    if (!res || failed) throw new Error('could not record session revocation')
  }

  /** Throws if Redis is unreachable — callers must fail closed. */
  async isRevoked(sessionId: string): Promise<boolean> {
    return (await this.redis.exists(this.key(sessionId))) === 1
  }
}
