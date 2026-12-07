import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { AiService } from './ai.service'
import { InsightsService } from './insights.service'
import { ConversationCreateSchema, IdSchema, MessageCreateSchema, MessageListQuerySchema, type ConversationCreateBody, type MessageCreateBody, type MessageListQuery } from './schemas'

@Controller()
export class AiController {
  constructor(private readonly ai: AiService, private readonly insights: InsightsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('members/:memberId/insights/latest')
  insight(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.insights.latest(p.userId, m === 'me' ? p.userId : m.toLowerCase(), this.ctx(req))
  }

  @Post('ai/conversations') @HttpCode(201)
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(ConversationCreateSchema)) body: ConversationCreateBody) {
    return this.ai.create(p.userId, body, this.ctx(req))
  }

  @Get('ai/conversations/:conversationId/messages')
  messages(@CurrentPrincipal() p: Principal, @Param('conversationId', new ZodValidationPipe(IdSchema)) id: string, @Query(new ZodValidationPipe(MessageListQuerySchema)) q: MessageListQuery) {
    return this.ai.messages(p.userId, id.toLowerCase(), q)
  }

  @Post('ai/conversations/:conversationId/messages') @HttpCode(201) @Idempotent()
  send(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('conversationId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(MessageCreateSchema)) body: MessageCreateBody) {
    return this.ai.send(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  @Delete('ai/conversations/:conversationId') @HttpCode(204)
  async remove(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('conversationId', new ZodValidationPipe(IdSchema)) id: string): Promise<void> {
    await this.ai.remove(p.userId, id.toLowerCase(), this.ctx(req))
  }
}
