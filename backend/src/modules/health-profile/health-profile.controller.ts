import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { HealthProfileService, type HealthProfileView, type MedicalHistoryView } from './health-profile.service'
import { HealthProfileUpdateSchema, MedicalHistoryUpdateSchema, type HealthProfileUpdateBody, type MedicalHistoryUpdateBody } from './schemas'

/** Self-only routes (`/me/...`). Reading other members (`/members/{id}/...`) is Phase 21. */
@Controller('me')
export class HealthProfileController {
  constructor(private readonly svc: HealthProfileService, @Inject(ENV) private readonly env: Env) {}

  @Get('health-profile')
  getProfile(@CurrentPrincipal() p: Principal): Promise<HealthProfileView> {
    return this.svc.getProfile(p.userId)
  }

  @Put('health-profile')
  putProfile(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(HealthProfileUpdateSchema)) body: HealthProfileUpdateBody): Promise<HealthProfileView> {
    return this.svc.putProfile(p.userId, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('medical-history')
  getHistory(@CurrentPrincipal() p: Principal): Promise<MedicalHistoryView> {
    return this.svc.getHistory(p.userId)
  }

  @Put('medical-history')
  putHistory(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(MedicalHistoryUpdateSchema)) body: MedicalHistoryUpdateBody): Promise<MedicalHistoryView> {
    return this.svc.putHistory(p.userId, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
