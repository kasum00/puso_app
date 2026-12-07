import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { AppointmentsService } from './appointments.service'
import {
  AppointmentCancelSchema, AppointmentCreateSchema, AppointmentListQuerySchema, AppointmentRescheduleSchema, IdSchema,
  type AppointmentCancelBody, type AppointmentCreateBody, type AppointmentListQuery, type AppointmentRescheduleBody,
} from './schemas'

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly svc: AppointmentsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get() list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(AppointmentListQuerySchema)) q: AppointmentListQuery) { return this.svc.list(p.userId, q, this.ctx(req)) }

  @Post() @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(AppointmentCreateSchema)) body: AppointmentCreateBody) { return this.svc.create(p.userId, body, this.ctx(req)) }

  @Get(':appointmentId') get(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('appointmentId', new ZodValidationPipe(IdSchema)) id: string) { return this.svc.get(p.userId, id.toLowerCase(), this.ctx(req)) }

  @Patch(':appointmentId') @Idempotent()
  reschedule(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('appointmentId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(AppointmentRescheduleSchema)) body: AppointmentRescheduleBody) {
    return this.svc.reschedule(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  @Post(':appointmentId/cancel') @HttpCode(200)
  cancel(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('appointmentId', new ZodValidationPipe(IdSchema)) id: string, @Body(new ZodValidationPipe(AppointmentCancelSchema)) body: AppointmentCancelBody) {
    return this.svc.cancel(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  @Get(':appointmentId/follow-up') followUp(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('appointmentId', new ZodValidationPipe(IdSchema)) id: string) { return this.svc.followUp(p.userId, id.toLowerCase(), this.ctx(req)) }
}
