import { ERROR_CODES, type ErrorCode } from './error-codes'

export interface FieldError {
  path: string
  message: string
}

/** Domain error rendered as RFC 9457 problem+json by ProblemFilter. */
export class AppError extends Error {
  readonly status: number
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly extras: { errors?: FieldError[]; memberId?: string; scope?: string; retryAfter?: number; purpose?: string } = {},
  ) {
    super(detail ?? ERROR_CODES[code].title)
    this.name = 'AppError'
    this.status = ERROR_CODES[code].status
  }
}

export const notFound = (detail?: string) => new AppError('NOT_FOUND', detail)

/** 403 when the caller has a relationship with the subject but lacks the scope (BD-10). */
export const permissionDenied = (memberId: string, scope: string) =>
  new AppError('PERMISSION_DENIED', undefined, { memberId, scope })
