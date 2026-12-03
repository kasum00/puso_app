import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import type { Request, Response } from 'express'
import { AppError } from './app-error'
import { ERROR_CODES, type ErrorCode } from './error-codes'
import { requestIdFor } from '../logging/logger'

export interface Problem {
  type: string
  title: string
  status: number
  code: ErrorCode
  detail?: string
  instance?: string
  requestId?: string
  [extra: string]: unknown
}

const TYPE_BASE = 'https://docs.puso.vn/errors/' // documentation anchor, not fetched by clients

function fromHttpException(e: HttpException): { code: ErrorCode; detail?: string } {
  const status = e.getStatus()
  if (status === HttpStatus.NOT_FOUND) return { code: 'NOT_FOUND' }
  if (status === HttpStatus.PAYLOAD_TOO_LARGE) return { code: 'PAYLOAD_TOO_LARGE' }
  if (status === HttpStatus.UNSUPPORTED_MEDIA_TYPE) return { code: 'UNSUPPORTED_MEDIA_TYPE' }
  if (status === HttpStatus.UNAUTHORIZED) return { code: 'UNAUTHENTICATED' }
  if (status === HttpStatus.FORBIDDEN) return { code: 'FORBIDDEN' }
  if (status === HttpStatus.TOO_MANY_REQUESTS) return { code: 'RATE_LIMITED' }
  if (status === HttpStatus.BAD_REQUEST) return { code: 'VALIDATION_FAILED', detail: 'Malformed request' }
  if (status === HttpStatus.METHOD_NOT_ALLOWED) return { code: 'NOT_FOUND' }
  return { code: status >= 500 ? 'INTERNAL' : 'CONFLICT' }
}

function isClientHttpError(e: unknown): e is { status: number } {
  const status = (e as { status?: unknown } | null)?.status
  return typeof status === 'number' && status >= 400 && status < 500
}

/** Maps every thrown error to application/problem+json (RFC 9457). Internal details never leak. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemFilter')

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const req = ctx.getRequest<Request & { id?: string }>()
    const res = ctx.getResponse<Response>()
    // Errors raised before the logger middleware (e.g. malformed JSON) still get a request id.
    req.id ??= requestIdFor(req, res)

    let code: ErrorCode
    let detail: string | undefined
    let extras: Record<string, unknown> = {}

    if (exception instanceof AppError) {
      code = exception.code
      detail = exception.detail
      extras = { ...exception.extras }
    } else if (exception instanceof HttpException) {
      ;({ code, detail } = fromHttpException(exception))
    } else if (isClientHttpError(exception)) {
      // body-parser errors (e.g. entity.too.large) carry a 4xx `status` but are not HttpExceptions.
      ;({ code, detail } = fromHttpException(new HttpException('', exception.status)))
    } else {
      code = 'INTERNAL'
      this.logger.error({ err: exception, requestId: req.id }, 'Unhandled error')
    }

    const def = ERROR_CODES[code]
    const body: Problem = {
      type: TYPE_BASE + code.toLowerCase(),
      title: def.title,
      status: def.status,
      code,
      ...(detail ? { detail } : {}),
      instance: req.originalUrl?.split('?')[0],
      requestId: req.id,
      ...Object.fromEntries(Object.entries(extras).filter(([, v]) => v !== undefined)),
    }
    if (typeof extras.retryAfter === 'number') res.setHeader('Retry-After', String(extras.retryAfter))
    res.status(def.status).type('application/problem+json').send(JSON.stringify(body))
  }
}
