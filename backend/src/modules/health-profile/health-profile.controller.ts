import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { MemberParamSchema } from '../access'
import { HealthProfileService, type HealthProfileView, type MedicalHistoryView } from './health-profile.service'
import { HealthProfileUpdateSchema, MedicalHistoryUpdateSchema, type HealthProfileUpdateBody, type MedicalHistoryUpdateBody } from './schemas'

/** Self-only routes (`/me/...`). Reads of other members are in MemberReadsController below. */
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

/**
 * Reads of ANOTHER member's data. Every handler goes through AccessPolicy (via `readMember`) before
 * any query. `me` resolves from the verified principal; a UUID is only ever the target.
 */
@Controller('members/:memberId')
export class MemberReadsController {
  constructor(private readonly svc: HealthProfileService, @Inject(ENV) private readonly env: Env) {}

  private target(p: Principal, m: string): string { return m === 'me' ? p.userId : m.toLowerCase() }

  @Get('health-profile')
  profile(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string): Promise<HealthProfileView> {
    return this.svc.readMember(p.userId, this.target(p, m), 'health_profile', requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('medical-history')
  history(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string): Promise<MedicalHistoryView> {
    return this.svc.readMember(p.userId, this.target(p, m), 'medical_history', requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
