import { Controller, Get, Inject, Param, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { RiskService } from './risk.service'

@Controller()
export class RiskController {
  constructor(private readonly risk: RiskService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('members/:memberId/risk-assessment')
  latest(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.risk.latest(p.userId, m === 'me' ? p.userId : m.toLowerCase(), this.ctx(req))
  }

  @Get('members/:memberId/risk-assessment/history')
  history(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.risk.history(p.userId, m === 'me' ? p.userId : m.toLowerCase(), this.ctx(req))
  }
}
