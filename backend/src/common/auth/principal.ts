import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'
import { AppError } from '../errors/app-error'

/**
 * The authenticated caller. Phase 19 sets `req.principal` from the verified access token.
 * Identity is NEVER read from body/query/headers chosen by the client (SYSTEM_ARCHITECTURE §7).
 */
export interface Principal {
  userId: string
  sessionId: string
}

export type RequestWithPrincipal = Request & { principal?: Principal; id?: string }

export function requirePrincipal(req: RequestWithPrincipal): Principal {
  if (!req.principal) throw new AppError('UNAUTHENTICATED')
  return req.principal
}

export const CurrentPrincipal = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal =>
  requirePrincipal(ctx.switchToHttp().getRequest<RequestWithPrincipal>()),
)
