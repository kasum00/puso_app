import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { GoalsService } from './goals.service'
import { ProgramsService } from './programs.service'
import {
  CheckInCreateSchema, EnrollmentActionPatchSchema, EnrollmentCreateSchema, EnrollmentListQuerySchema, GoalCreateSchema, GoalListQuerySchema, GoalPatchSchema, IdSchema, WeeklySummaryQuerySchema,
  type CheckInCreateBody, type EnrollmentActionPatchBody, type EnrollmentCreateBody, type EnrollmentListQuery, type GoalCreateBody, type GoalListQuery, type GoalPatchBody, type WeeklySummaryQuery,
} from './schemas'

const target = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

@Controller()
export class ProgramsController {
  constructor(private readonly programs: ProgramsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('programs') catalog() { return this.programs.catalog() }
  @Get('programs/:programId') get(@Param('programId', new ZodValidationPipe(IdSchema)) id: string) { return this.programs.program(id.toLowerCase()) }

  @Post('programs/:programId/enrollments') @HttpCode(201) @Idempotent()
  enroll(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('programId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(EnrollmentCreateSchema)) body: EnrollmentCreateBody) {
    return this.programs.enroll(p.userId, id.toLowerCase(), body, this.ctx(req))
  }
  @Get('program-enrollments') enrollments(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(EnrollmentListQuerySchema)) q: EnrollmentListQuery) { return this.programs.list(p.userId, q, this.ctx(req)) }
  @Get('program-enrollments/:enrollmentId') enrollment(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('enrollmentId', new ZodValidationPipe(IdSchema)) id: string) { return this.programs.get(p.userId, id.toLowerCase(), this.ctx(req)) }
  @Patch('program-enrollments/:enrollmentId/actions/:actionId')
  action(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('enrollmentId', new ZodValidationPipe(IdSchema)) id: string, @Param('actionId', new ZodValidationPipe(IdSchema)) aid: string, @Body(new ZodValidationPipe(EnrollmentActionPatchSchema)) body: EnrollmentActionPatchBody) {
    return this.programs.setAction(p.userId, id.toLowerCase(), aid.toLowerCase(), body, this.ctx(req))
  }
}

@Controller()
export class GoalsController {
  constructor(private readonly goals: GoalsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('members/:memberId/goals')
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(GoalListQuerySchema)) q: GoalListQuery) { return this.goals.list(p.userId, target(p, m), q, this.ctx(req)) }
  @Post('members/:memberId/goals') @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(GoalCreateSchema)) body: GoalCreateBody) { return this.goals.create(p.userId, target(p, m), body, this.ctx(req)) }
  @Get('members/:memberId/goals/weekly-summary')
  weekly(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(WeeklySummaryQuerySchema)) q: WeeklySummaryQuery) { return this.goals.weeklySummary(p.userId, target(p, m), q, this.ctx(req)) }
  @Patch('goals/:goalId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('goalId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(GoalPatchSchema)) body: GoalPatchBody) { return this.goals.patch(p.userId, id.toLowerCase(), body, this.ctx(req)) }
  @Post('goals/:goalId/check-ins') @HttpCode(201) @Idempotent()
  checkIn(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('goalId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(CheckInCreateSchema)) body: CheckInCreateBody) { return this.goals.checkIn(p.userId, id.toLowerCase(), body, this.ctx(req)) }
}
