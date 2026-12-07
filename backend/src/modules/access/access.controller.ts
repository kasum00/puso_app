import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query, Req } from '@nestjs/common'
import type { z } from 'zod'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import { AccessRequestsService, type AccessRequestView, type AccessSummaryView } from './access-requests.service'
import { DataRequestsService, type DataRequestView, type ProviderConnectionView } from './data-requests.service'
import { FamilyService, type FamilyMemberView, type InvitationView } from './family.service'
import { GrantsService, type GrantView } from './grants.service'
import {
  AccessRequestApproveSchema, AccessRequestCreateSchema, AccessRequestListQuerySchema, DataRequestListQuerySchema, DataRequestResponseSchema, GrantUpdateSchema, IdParamSchema,
  InvitationCreateSchema, MemberParamSchema, PresetApplySchema,
  type AccessRequestApproveBody, type AccessRequestCreateBody, type DataRequestResponseBody, type GrantUpdateBody, type InvitationCreateBody, type PresetApplyBody,
} from './schemas'

const id = () => new ZodValidationPipe(IdParamSchema)
const member = () => new ZodValidationPipe(MemberParamSchema)
/** `me` is resolved from the verified principal; an id is only ever a TARGET, never the caller. */
const resolve = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

@Controller('family')
export class FamilyController {
  constructor(private readonly family: FamilyService, private readonly access: AccessRequestsService, @Inject(ENV) private readonly env: Env) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('members') list(@CurrentPrincipal() p: Principal): Promise<{ items: FamilyMemberView[] }> { return this.family.list(p.userId) }

  @Get('members/:memberId')
  get(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', member()) m: string): Promise<FamilyMemberView> {
    return this.family.get(p.userId, resolve(p, m), this.ctx(req))
  }

  @Delete('members/:memberId') @HttpCode(204)
  async remove(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', member()) m: string): Promise<void> {
    await this.family.remove(p.userId, resolve(p, m), this.ctx(req))
  }

  @Post('invitations') @HttpCode(202) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(InvitationCreateSchema)) body: InvitationCreateBody): Promise<InvitationView> {
    return this.family.createInvitation(p.userId, body, this.ctx(req))
  }

  @Get('invitations') listInvitations(@CurrentPrincipal() p: Principal): Promise<{ sent: InvitationView[]; received: InvitationView[] }> { return this.family.listInvitations(p.userId) }

  @Post('invitations/:invitationId/accept') @HttpCode(200)
  accept(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('invitationId', id()) i: string): Promise<FamilyMemberView> {
    return this.family.accept(p.userId, i.toLowerCase(), this.ctx(req))
  }

  @Post('invitations/:invitationId/decline') @HttpCode(204)
  async decline(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('invitationId', id()) i: string): Promise<void> {
    await this.family.decline(p.userId, i.toLowerCase(), this.ctx(req))
  }

  @Delete('invitations/:invitationId') @HttpCode(204)
  async cancel(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('invitationId', id()) i: string): Promise<void> {
    await this.family.cancel(p.userId, i.toLowerCase(), this.ctx(req))
  }

  /** What the subject shares with me (alias of `/members/{id}/access` for the family screens). */
  @Get('members/:memberId/permissions')
  permissions(@CurrentPrincipal() p: Principal, @Param('memberId', member()) m: string): Promise<AccessSummaryView> {
    return this.access.summary(p.userId, resolve(p, m))
  }
}

@Controller()
export class AccessController {
  constructor(
    private readonly grants: GrantsService,
    private readonly requests: AccessRequestsService,
    private readonly dataRequests: DataRequestsService,
    @Inject(ENV) private readonly env: Env,
  ) {}
  private ctx(req: RequestWithPrincipal) { return requestContext(req, this.env.LOG_HASH_PEPPER) }

  @Get('members/:memberId/access')
  summary(@CurrentPrincipal() p: Principal, @Param('memberId', member()) m: string): Promise<AccessSummaryView> { return this.requests.summary(p.userId, resolve(p, m)) }

  @Get('me/grants') listGrants(@CurrentPrincipal() p: Principal): Promise<{ items: GrantView[] }> { return this.grants.list(p.userId) }

  @Put('me/grants/users/:granteeUserId')
  putGrant(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('granteeUserId', id()) g: string, @Body(new ZodValidationPipe(GrantUpdateSchema)) body: GrantUpdateBody): Promise<GrantView> {
    return this.grants.put(p.userId, g.toLowerCase(), body, this.ctx(req))
  }

  @Post('me/grants/users/:granteeUserId/preset') @HttpCode(200)
  preset(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('granteeUserId', id()) g: string, @Body(new ZodValidationPipe(PresetApplySchema)) body: PresetApplyBody): Promise<GrantView> {
    return this.grants.applyPreset(p.userId, g.toLowerCase(), body, this.ctx(req))
  }

  @Delete('me/grants/:grantId') @HttpCode(204)
  async revoke(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('grantId', id()) g: string): Promise<void> {
    await this.grants.revokeSet(p.userId, g.toLowerCase(), this.ctx(req))
  }

  @Post('members/:memberId/access-requests')
  requestAccess(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', member()) m: string, @Body(new ZodValidationPipe(AccessRequestCreateSchema)) body: AccessRequestCreateBody): Promise<AccessRequestView> {
    return this.requests.create(p.userId, resolve(p, m), body, this.ctx(req))
  }

  @Get('access-requests')
  listRequests(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(AccessRequestListQuerySchema)) q: z.infer<typeof AccessRequestListQuerySchema>): Promise<{ items: AccessRequestView[] }> {
    return this.requests.list(p.userId, q.direction, q.status)
  }

  @Post('access-requests/:requestId/approve') @HttpCode(200)
  approve(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('requestId', id()) r: string, @Body(new ZodValidationPipe(AccessRequestApproveSchema)) body: AccessRequestApproveBody): Promise<GrantView> {
    return this.requests.approve(p.userId, r.toLowerCase(), body, this.ctx(req))
  }

  @Post('access-requests/:requestId/decline') @HttpCode(204)
  async decline(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('requestId', id()) r: string): Promise<void> {
    await this.requests.decline(p.userId, r.toLowerCase(), this.ctx(req))
  }

  @Post('access-requests/:requestId/cancel') @HttpCode(204)
  async cancel(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('requestId', id()) r: string): Promise<void> {
    await this.requests.cancel(p.userId, r.toLowerCase(), this.ctx(req))
  }

  @Get('me/data-requests')
  listData(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(DataRequestListQuerySchema)) q: z.infer<typeof DataRequestListQuerySchema>): Promise<{ items: DataRequestView[] }> {
    return this.dataRequests.list(p.userId, q.status)
  }

  @Get('me/provider-connections')
  providerConnections(@CurrentPrincipal() p: Principal): Promise<{ items: ProviderConnectionView[] }> {
    return this.dataRequests.connections(p.userId)
  }

  @Post('data-requests/:requestId/respond') @HttpCode(200) @Idempotent()
  respond(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('requestId', id()) r: string, @Body(new ZodValidationPipe(DataRequestResponseSchema)) body: DataRequestResponseBody): Promise<DataRequestView> {
    return this.dataRequests.respond(p.userId, r.toLowerCase(), body, this.ctx(req))
  }
}
