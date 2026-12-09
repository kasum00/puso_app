import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { CareService } from './care.service'
import { CareTaskCreateSchema, CareTaskListQuerySchema, CareTaskPatchSchema, NudgeCreateSchema, TaskIdSchema, type CareTaskCreateBody, type CareTaskListQuery, type CareTaskPatchBody, type NudgeCreateBody } from './schemas'

/** Care tasks: a request from a relative to the subject. The id never selects an owner — the service resolves the row and checks who is asking. */
@Controller('care-tasks')
export class CareController {
  constructor(private readonly svc: CareService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get()
  list(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(CareTaskListQuerySchema)) q: CareTaskListQuery) { return this.svc.list(p.userId, q) }

  @Post() @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(CareTaskCreateSchema)) body: CareTaskCreateBody) {
    return this.svc.create(p.userId, { ...body, memberId: body.memberId.toLowerCase() }, this.ctx(req))
  }

  @Patch(':taskId')
  answer(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('taskId', new ZodValidationPipe(TaskIdSchema)) id: string, @Body(new ZodValidationPipe(CareTaskPatchSchema)) body: CareTaskPatchBody) {
    return this.svc.answer(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  @Delete(':taskId') @HttpCode(204)
  async cancel(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('taskId', new ZodValidationPipe(TaskIdSchema)) id: string): Promise<void> {
    await this.svc.cancel(p.userId, id.toLowerCase(), this.ctx(req))
  }
}

@Controller('members/:memberId/nudges')
export class MemberNudgeController {
  constructor(private readonly svc: CareService, @Inject(ENV) private readonly env: Env) {}

  @Post() @HttpCode(202) @Idempotent()
  nudge(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(NudgeCreateSchema)) body: NudgeCreateBody) {
    return this.svc.nudge(p.userId, m.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
