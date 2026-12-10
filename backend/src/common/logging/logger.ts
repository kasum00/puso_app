import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RequestMethod } from '@nestjs/common'
import type { Params } from 'nestjs-pino'
import type { Env } from '../../config/env'

/**
 * Paths removed from every log line (SECURITY_ARCHITECTURE §5).
 * Health values, credentials, OTP codes, tokens and phone numbers never reach logs.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["idempotency-key"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.stressLevel',
  '*.mood',
  '*.triggers',
  '*.substance',
  '*.substanceCount',
  '*.socialType',
  '*.socialWith',
  '*.supportLevel',
  '*.relaxationType',
  '*.relaxationMinutes',
  '*.socialMinutes',
  '*.foodGroups',
  '*.description',
  '*.steps',
  '*.activeMinutes',
  '*.value',
  '*.value2',
  '*.note',
  '*.phone',
  '*.lat',
  '*.lng',
  'body',
  'req.body',
]

const REQUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/

/** Accept a well-formed incoming X-Request-Id (from a proxy), otherwise generate one. */
export function requestIdFor(req: IncomingMessage, res: ServerResponse): string {
  const incoming = req.headers['x-request-id']
  const id = typeof incoming === 'string' && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID()
  res.setHeader('X-Request-Id', id)
  return id
}

export function loggerParams(env: Env): Params {
  return {
    forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
    pinoHttp: {
      level: env.LOG_LEVEL,
      genReqId: requestIdFor,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      // Only method + path (no query string: it may contain filters about a person).
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, path: req.url.split('?')[0] }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
      transport: env.LOG_PRETTY && env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
    },
  }
}
