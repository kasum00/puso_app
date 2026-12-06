import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AppError } from '../errors/app-error'
import { Clock } from '../time/clock'
import { RATE_LIMITS, RateLimiter } from '../rate-limit/rate-limiter'
import { AccessTokenService } from './jwt'
import { IS_PUBLIC } from './public.decorator'
import type { RequestWithPrincipal } from './principal'
import { SessionState } from './session-state'

const BEARER = /^Bearer ([A-Za-z0-9_.-]{1,2048})$/

/**
 * Global guard: every route requires a valid access token unless marked @Public().
 * Order: signature/claims → session + account state (PostgreSQL truth, Redis cache, fail closed)
 * → per-user rate limit.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly sessions: SessionState,
    private readonly limiter: RateLimiter,
    private readonly clock: Clock,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true
    const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>()
    req.principal = undefined
    const m = BEARER.exec(req.header('authorization') ?? '')
    const claims = m ? await this.tokens.verify(m[1] as string, this.clock.now()) : null
    if (!claims) throw new AppError('UNAUTHENTICATED')
    // Revoked, expired, or the account is no longer active (suspended / deletion) → refused.
    if (!(await this.sessions.isUsable(claims.sid, claims.sub))) throw new AppError('SESSION_REVOKED')
    await this.limiter.consume(RATE_LIMITS.userPerMinute, claims.sub)
    req.principal = { userId: claims.sub, sessionId: claims.sid, role: claims.role }
    return true
  }
}
