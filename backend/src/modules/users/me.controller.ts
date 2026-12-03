import { Controller, Get } from '@nestjs/common'
import { CurrentPrincipal, type Principal } from '../../common/auth/principal'
import { AppError } from '../../common/errors/app-error'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { toMe, type Me } from './me'

/** Phase 19 ships the read-only `GET /me` needed by login; profile editing arrives in Phase 20. */
@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async me(@CurrentPrincipal() p: Principal): Promise<Me> {
    const user = await this.prisma.user.findUnique({ where: { id: p.userId }, include: { profile: true } })
    if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
    return toMe(user, user.profile)
  }
}
