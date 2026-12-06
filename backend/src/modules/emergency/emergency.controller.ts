import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { EmergencyContactsService } from './contacts.service'
import { EmergencyService } from './emergency.service'
import { MedicalCardService } from './medical-card.service'
import {
  CurrentQuerySchema, EmergencyContactListSchema, EmergencyCreateSchema, EmergencyResolveSchema, EventIdSchema, LocationUpdateSchema,
  type EmergencyContactListBody, type EmergencyCreateBody, type EmergencyResolveBody, type LocationUpdateBody,
} from './schemas'

/** Every handler's service calls AccessPolicy first; ids in the path are only ever the TARGET of a request, never an identity. */
@Controller()
export class EmergencyController {
  constructor(
    private readonly svc: EmergencyService, private readonly contacts: EmergencyContactsService, private readonly card: MedicalCardService, @Inject(ENV) private readonly env: Env,
  ) {}

  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Post('emergency/events') @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(EmergencyCreateSchema)) body: EmergencyCreateBody) {
    return this.svc.create(p.userId, body, this.ctx(req))
  }

  @Get('emergency/events/current')
  current(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Query(new ZodValidationPipe(CurrentQuerySchema)) q: { memberId?: string }) {
    return this.svc.current(p.userId, q.memberId, this.ctx(req))
  }

  @Get('emergency/events/:eventId')
  get(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string) {
    return this.svc.get(p.userId, id.toLowerCase(), this.ctx(req))
  }

  @Post('emergency/events/:eventId/activate') @HttpCode(200) @Idempotent()
  activate(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string) {
    return this.svc.activate(p.userId, id.toLowerCase(), this.ctx(req))
  }

  @Post('emergency/events/:eventId/cancel') @HttpCode(200)
  cancel(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string) {
    return this.svc.cancel(p.userId, id.toLowerCase(), this.ctx(req))
  }

  @Post('emergency/events/:eventId/resolve') @HttpCode(200)
  resolve(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string, @Body(new ZodValidationPipe(EmergencyResolveSchema)) body: EmergencyResolveBody) {
    return this.svc.resolve(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  /** Additive operation (BD-51): the contract has no acknowledge, yet the timeline defines `contact_acknowledged`. */
  @Post('emergency/events/:eventId/acknowledge') @HttpCode(200)
  acknowledge(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string) {
    return this.svc.acknowledge(p.userId, id.toLowerCase(), this.ctx(req))
  }

  @Put('emergency/events/:eventId/location') @HttpCode(204)
  async location(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('eventId', new ZodValidationPipe(EventIdSchema)) id: string, @Body(new ZodValidationPipe(LocationUpdateSchema)) body: LocationUpdateBody): Promise<void> {
    await this.svc.updateLocation(p.userId, id.toLowerCase(), body, this.ctx(req))
  }

  @Get('members/:memberId/medical-card')
  medicalCard(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.card.get(p.userId, m === 'me' ? p.userId : m.toLowerCase(), this.ctx(req))
  }

  @Get('me/emergency-contacts')
  listContacts(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal) { return this.contacts.list(p.userId, this.ctx(req)) }

  @Put('me/emergency-contacts')
  putContacts(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(EmergencyContactListSchema)) body: EmergencyContactListBody) {
    return this.contacts.replace(p.userId, body, this.ctx(req))
  }
}
