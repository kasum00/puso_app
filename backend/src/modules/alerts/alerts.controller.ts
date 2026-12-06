import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { AlertsService } from './alerts.service'
import { AlertIdSchema, AlertListQuerySchema, AlertPatchSchema, type AlertListQuery, type AlertPatchBody } from './schemas'

@Controller('alerts')
export class AlertsController {
  constructor(private readonly svc: AlertsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get()
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(AlertListQuerySchema)) q: AlertListQuery) { return this.svc.list(p.userId, q, this.ctx(req)) }

  @Get(':alertId')
  get(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('alertId', new ZodValidationPipe(AlertIdSchema)) id: string) { return this.svc.get(p.userId, id.toLowerCase(), this.ctx(req)) }

  @Patch(':alertId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('alertId', new ZodValidationPipe(AlertIdSchema)) id: string, @Body(new ZodValidationPipe(AlertPatchSchema)) body: AlertPatchBody) { return this.svc.patch(p.userId, id.toLowerCase(), body, this.ctx(req)) }

  @Post(':alertId/read') @HttpCode(204)
  async read(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('alertId', new ZodValidationPipe(AlertIdSchema)) id: string): Promise<void> { await this.svc.markRead(p.userId, id.toLowerCase(), this.ctx(req)) }
}
