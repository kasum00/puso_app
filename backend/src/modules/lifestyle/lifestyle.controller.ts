import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { LifestyleGoalsService } from './goals.service'
import { LifestyleService } from './lifestyle.service'
import { LifestyleRemindersService } from './reminders.service'
import {
  EntryIdSchema, LifestyleEntryCreateSchema, LifestyleGoalCreateSchema, LifestyleGoalListQuerySchema, LifestyleGoalPatchSchema, LifestyleReminderCreateSchema, LifestyleReminderPatchSchema, LifestyleEntryListQuerySchema, LifestyleEntryPatchSchema, LifestyleSummaryQuerySchema,
  type LifestyleGoalCreateBody, type LifestyleGoalListQuery, type LifestyleGoalPatchBody, type LifestyleReminderCreateBody, type LifestyleReminderPatchBody,
  type LifestyleEntryCreateBody, type LifestyleEntryListQuery, type LifestyleEntryPatchBody, type LifestyleSummaryQuery,
} from './schemas'

const target = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

/** Lifestyle data of ONE member. `me` resolves from the principal; a UUID is only a TARGET. The service calls AccessPolicy before reading or writing anything. */
@Controller('members/:memberId/lifestyle')
export class MemberLifestyleController {
  constructor(private readonly svc: LifestyleService, private readonly goalsSvc: LifestyleGoalsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('overview')
  overview(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.svc.overview(p.userId, target(p, m), this.ctx(req))
  }

  @Get('summary')
  summary(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(LifestyleSummaryQuerySchema)) q: LifestyleSummaryQuery) {
    return this.svc.summary(p.userId, target(p, m), q, this.ctx(req))
  }

  @Get('entries')
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(LifestyleEntryListQuerySchema)) q: LifestyleEntryListQuery) {
    return this.svc.list(p.userId, target(p, m), q, this.ctx(req))
  }

  @Post('entries') @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(LifestyleEntryCreateSchema)) body: LifestyleEntryCreateBody) {
    return this.svc.create(p.userId, target(p, m), body, String(req.headers['idempotency-key']), this.ctx(req))
  }

  @Get('goals')
  goals(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(LifestyleGoalListQuerySchema)) q: LifestyleGoalListQuery) {
    return this.goalsSvc.list(p.userId, target(p, m), q, this.ctx(req))
  }

  @Post('goals') @HttpCode(201) @Idempotent()
  createGoal(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(LifestyleGoalCreateSchema)) body: LifestyleGoalCreateBody) {
    return this.goalsSvc.create(p.userId, target(p, m), body, this.ctx(req))
  }
}

/** Edit / delete by id. The id never selects an owner: the service resolves the row and authorizes against its subject. */
@Controller('lifestyle/entries')
export class LifestyleEntriesController {
  constructor(private readonly svc: LifestyleService, @Inject(ENV) private readonly env: Env) {}

  @Patch(':entryId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('entryId', new ZodValidationPipe(EntryIdSchema)) id: string, @Body(new ZodValidationPipe(LifestyleEntryPatchSchema)) body: LifestyleEntryPatchBody) {
    return this.svc.patch(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Delete(':entryId') @HttpCode(204)
  async remove(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('entryId', new ZodValidationPipe(EntryIdSchema)) id: string): Promise<void> {
    await this.svc.remove(p.userId, id.toLowerCase(), requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

/** Goal edits by id: the id never selects an owner (the service resolves the row and authorizes against its subject). */
@Controller('lifestyle/goals')
export class LifestyleGoalsController {
  constructor(private readonly svc: LifestyleGoalsService, @Inject(ENV) private readonly env: Env) {}

  @Patch(':goalId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('goalId', new ZodValidationPipe(EntryIdSchema)) id: string, @Body(new ZodValidationPipe(LifestyleGoalPatchSchema)) body: LifestyleGoalPatchBody) {
    return this.svc.patch(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

/** The caller's OWN reminders. No member id exists in these routes: nobody can address another person's reminders. */
@Controller('lifestyle/reminders')
export class LifestyleRemindersController {
  constructor(private readonly svc: LifestyleRemindersService, @Inject(ENV) private readonly env: Env) {}

  @Get()
  list(@CurrentPrincipal() p: Principal) { return this.svc.list(p.userId) }

  @Post() @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(LifestyleReminderCreateSchema)) body: LifestyleReminderCreateBody) {
    return this.svc.create(p.userId, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Patch(':reminderId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('reminderId', new ZodValidationPipe(EntryIdSchema)) id: string, @Body(new ZodValidationPipe(LifestyleReminderPatchSchema)) body: LifestyleReminderPatchBody) {
    return this.svc.patch(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Delete(':reminderId') @HttpCode(204)
  async remove(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('reminderId', new ZodValidationPipe(EntryIdSchema)) id: string): Promise<void> {
    await this.svc.remove(p.userId, id.toLowerCase(), requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
