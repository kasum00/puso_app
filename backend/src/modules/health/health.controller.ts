import { Controller, Get, HttpCode, Inject, Res } from '@nestjs/common'
import type { Response } from 'express'
import type { Redis } from 'ioredis'
import { Public } from '../../common/auth/public.decorator'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { REDIS } from '../../infra/redis/redis'

type CheckResult = 'up' | 'down'

async function withTimeout(p: Promise<unknown>, ms: number): Promise<CheckResult> {
  let t: NodeJS.Timeout | undefined
  try {
    await Promise.race([p, new Promise((_, reject) => (t = setTimeout(() => reject(new Error('timeout')), ms)))])
    return 'up'
  } catch {
    return 'down'
  } finally {
    if (t) clearTimeout(t)
  }
}

/**
 * Liveness and readiness probes, outside /api/v1 (API_DESIGN §1).
 * They expose no versions, hostnames or error messages.
 */
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get('healthz')
  @HttpCode(200)
  live(): { status: 'ok' } {
    return { status: 'ok' }
  }

  @Get('readyz')
  async ready(@Res({ passthrough: true }) res: Response): Promise<{ status: 'ready' | 'not_ready'; checks: Record<string, CheckResult> }> {
    const [database, redis] = await Promise.all([withTimeout(this.prisma.$queryRaw`SELECT 1`, 2000), withTimeout(this.redis.ping(), 2000)])
    const ok = database === 'up' && redis === 'up'
    res.status(ok ? 200 : 503)
    return { status: ok ? 'ready' : 'not_ready', checks: { database, redis } }
  }
}
