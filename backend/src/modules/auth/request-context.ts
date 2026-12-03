import type { RequestWithPrincipal } from '../../common/auth/principal'
import { keyedHash } from '../../common/crypto/hashing'
import { clientLabelFrom } from './identifiers'

export interface RequestContext {
  /** HMAC of the client IP (LOG_HASH_PEPPER). The raw IP is never stored. */
  ipHash: string
  clientLabel: string | null
  requestId?: string
}

export function requestContext(req: RequestWithPrincipal, pepper: string): RequestContext {
  return {
    ipHash: keyedHash(pepper, 'ip', req.ip ?? 'unknown'),
    clientLabel: clientLabelFrom(req.header('user-agent')),
    requestId: typeof req.id === 'string' ? req.id : undefined,
  }
}
