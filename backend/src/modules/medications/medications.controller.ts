import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { AdherenceService } from './adherence.service'
import { DosesService } from './doses.service'
import { MedicationsService } from './medications.service'
import {
  AdherenceQuerySchema, DoseEventPatchSchema, DoseEventsQuerySchema, IdParamSchema, MedicationCreateSchema, MedicationListQuerySchema, MedicationPatchSchema,
  type AdherenceQuery, type DoseEventPatchBody, type DoseEventsQuery, type MedicationCreateBody, type MedicationPatchBody,
} from './schemas'

const target = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

/** Medications and doses of ONE member. `me` is the verified principal; a UUID is only ever the TARGET and is authorized by AccessPolicy. */
@Controller('members/:memberId')
export class MemberMedicationsController {
  constructor(
    private readonly meds: MedicationsService, private readonly doses: DosesService, private readonly adherence: AdherenceService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('medications')
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(MedicationListQuerySchema)) q: { active?: boolean }) {
    return this.meds.list(p.userId, target(p, m), q.active, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Post('medications') @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(MedicationCreateSchema)) body: MedicationCreateBody) {
    return this.meds.create(p.userId, target(p, m), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('dose-events')
  doseEvents(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(DoseEventsQuerySchema)) q: DoseEventsQuery) {
    return this.doses.list(p.userId, target(p, m), q, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('medication-adherence')
  adherenceOf(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(AdherenceQuerySchema)) q: AdherenceQuery) {
    return this.adherence.get(p.userId, target(p, m), q, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

@Controller()
export class MedicationsController {
  constructor(private readonly meds: MedicationsService, private readonly doses: DosesService, @Inject(ENV) private readonly env: Env) {}

  @Patch('medications/:medicationId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('medicationId', new ZodValidationPipe(IdParamSchema)) id: string, @Body(new ZodValidationPipe(MedicationPatchSchema)) body: MedicationPatchBody) {
    return this.meds.patch(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Patch('dose-events/:doseEventId')
  patchDose(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('doseEventId', new ZodValidationPipe(IdParamSchema)) id: string, @Body(new ZodValidationPipe(DoseEventPatchSchema)) body: DoseEventPatchBody) {
    return this.doses.patch(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
