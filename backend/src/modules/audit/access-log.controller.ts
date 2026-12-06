import { Controller, Get, Query } from '@nestjs/common'
import { CurrentPrincipal, type Principal } from '../../common/auth/principal'
import type { Page } from '../../common/pagination/cursor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { AccessLogService, type AccessLogItem } from './access-log.service'
import { AccessLogQuerySchema, type AccessLogQuery } from './schemas'

/** Read-only. There is no write, update or delete route for audit data. */
@Controller('me')
export class AccessLogController {
  constructor(private readonly svc: AccessLogService) {}

  @Get('access-log')
  list(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(AccessLogQuerySchema)) q: AccessLogQuery): Promise<Page<AccessLogItem>> {
    return this.svc.list(p.userId, q)
  }
}
