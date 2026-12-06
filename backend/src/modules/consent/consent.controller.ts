import { Body, Controller, Get, Inject, Param, Put, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { ConsentService, type ConsentHistoryItem, type ConsentView } from './consent.service'
import { ConsentHistoryQuerySchema, ConsentUpdateSchema, PurposeParamSchema, type ConsentUpdateBody } from './schemas'
import type { Page } from '../../common/pagination/cursor'
import type { z } from 'zod'

@Controller('me/consents')
export class ConsentController {
  constructor(private readonly svc: ConsentService, @Inject(ENV) private readonly env: Env) {}

  @Get()
  list(@CurrentPrincipal() p: Principal): Promise<{ items: ConsentView[] }> {
    return this.svc.list(p.userId)
  }

  // Declared before `:purpose` so "history" is never read as a purpose.
  @Get('history')
  async history(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(ConsentHistoryQuerySchema)) q: z.infer<typeof ConsentHistoryQuerySchema>): Promise<Page<ConsentHistoryItem>> {
    const page = await this.svc.history(p.userId, q.limit, q.cursor)
    return { items: page.items.map(({ purpose, granted, at, textVersion }) => ({ purpose, granted, at, textVersion })), page: page.page }
  }

  @Put(':purpose')
  put(
    @CurrentPrincipal() p: Principal,
    @Req() req: RequestWithPrincipal,
    @Param('purpose', new ZodValidationPipe(PurposeParamSchema)) purpose: string,
    @Body(new ZodValidationPipe(ConsentUpdateSchema)) body: ConsentUpdateBody,
  ): Promise<ConsentView> {
    return this.svc.put(p.userId, purpose, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
