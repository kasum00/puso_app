import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'
import { Logger } from 'nestjs-pino'
import { AppModule } from './app.module'
import type { Env } from './config/env'

export const API_PREFIX = 'api/v1'
export const BODY_LIMIT = '1mb'

/** Baseline security headers for a JSON API (DEPLOYMENT_ARCHITECTURE §6). TLS/HSTS is at the proxy. */
function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  // API responses may contain health data: never cache.
  if (req.path.startsWith(`/${API_PREFIX}`)) res.setHeader('Cache-Control', 'no-store')
  next()
}

/** Applies every cross-cutting HTTP setting. Shared by main.ts and integration tests. */
export function configureApp(app: NestExpressApplication, env: Env): INestApplication {
  app.disable('x-powered-by')
  app.set('trust proxy', env.NODE_ENV === 'production' || env.NODE_ENV === 'staging' ? 1 : false)
  app.useLogger(app.get(Logger))
  app.useBodyParser('json', { limit: BODY_LIMIT })
  app.use(securityHeaders)
  app.enableCors({
    // Exact match only; other origins get no CORS headers at all.
    origin: (origin, cb) => cb(null, origin === env.APP_ORIGIN),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Requested-With', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Idempotent-Replayed'],
  })
  app.setGlobalPrefix(API_PREFIX, { exclude: ['healthz', 'readyz'] })
  app.enableShutdownHooks()
  return app
}

export async function createApp(env: Env, extra?: Parameters<typeof AppModule.forRoot>[1]): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env, extra), { bufferLogs: true, bodyParser: false })
  configureApp(app, env)
  return app
}
