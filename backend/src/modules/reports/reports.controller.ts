import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Public } from '../../common/auth/public.decorator'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { ReportsService } from './reports.service'
import { IdSchema, ReportCreateSchema, ReportQuerySchema, ShareCreateSchema, TokenSchema, type ReportCreateBody, type ReportQuery, type ShareCreateBody } from './schemas'

/** Static paths (`personal`, `family`, `shares`, `shared/:token`) are declared BEFORE `:reportId`. */
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('personal') personal(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(ReportQuerySchema)) q: ReportQuery) { return this.reports.live(p.userId, 'personal', q, this.ctx(req)) }
  @Get('family') family(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(ReportQuerySchema)) q: ReportQuery) { return this.reports.live(p.userId, 'family', q, this.ctx(req)) }

  @Post() @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(ReportCreateSchema)) body: ReportCreateBody) { return this.reports.create(p.userId, body, this.ctx(req)) }

  @Get('shares') shares(@CurrentPrincipal() p: Principal) { return this.reports.listShares(p.userId) }

  @Delete('shares/:shareId') @HttpCode(204)
  async revoke(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('shareId', new ZodValidationPipe(IdSchema)) id: string): Promise<void> { await this.reports.revokeShare(p.userId, id.toLowerCase(), this.ctx(req)) }

  /** Auth is the token itself (API_DESIGN "share"): no bearer, rate limited per source address, and never cached by a shared proxy. */
  @Public() @Get('shared/:token')
  shared(@Req() req: RequestWithPrincipal, @Param('token', new ZodValidationPipe(TokenSchema)) token: string) { return this.reports.viewShared(token, this.ctx(req)) }

  @Get(':reportId') get(@CurrentPrincipal() p: Principal, @Param('reportId', new ZodValidationPipe(IdSchema)) id: string) { return this.reports.get(p.userId, id.toLowerCase()) }

  @Post(':reportId/shares') @HttpCode(201)
  share(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('reportId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(ShareCreateSchema)) body: ShareCreateBody) { return this.reports.createShare(p.userId, id.toLowerCase(), body, this.ctx(req)) }
}
