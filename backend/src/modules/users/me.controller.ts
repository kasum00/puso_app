import { Body, Controller, Get, HttpCode, Patch, Post, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { Inject } from '@nestjs/common'
import { ENV, type Env } from '../../config/env'
import { requestContext } from '../auth'
import type { Me } from '../../common/identity/me'
import { MeService, type DeletionRequestView } from './me.service'
import { DeletionRequestSchema, MePatchSchema, type DeletionRequestBody, type MePatchBody } from './schemas'

/** Identity endpoints. The subject is always the authenticated principal — never a client-supplied id. */
@Controller('me')
export class MeController {
  constructor(private readonly me: MeService, @Inject(ENV) private readonly env: Env) {}

  @Get()
  get(@CurrentPrincipal() p: Principal): Promise<Me> {
    return this.me.get(p.userId)
  }

  @Patch()
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(MePatchSchema)) body: MePatchBody): Promise<Me> {
    return this.me.patch(p.userId, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  /**
   * Requires the current password. Deliberately NOT `@Idempotent()`: the idempotency store keeps a hash
   * of the request body, which here contains a password. Duplicates are handled by the unique pending
   * request instead (409) and by session revocation (401).
   * 202: the request is recorded and access ends; nothing is erased yet. */
  @Post('deletion-request')
  @HttpCode(202)
  deletion(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(DeletionRequestSchema)) body: DeletionRequestBody): Promise<DeletionRequestView> {
    return this.me.requestDeletion(p.userId, body.currentPassword, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
