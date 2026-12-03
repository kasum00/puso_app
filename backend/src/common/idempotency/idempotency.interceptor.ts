import { CallHandler, ExecutionContext, HttpStatus, Inject, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common'
import { HTTP_CODE_METADATA } from '@nestjs/common/constants'
import { Reflector } from '@nestjs/core'
import { Prisma } from '@prisma/client'
import { createHash } from 'node:crypto'
import type { Response } from 'express'
import { from, lastValueFrom, Observable } from 'rxjs'
import { AppError } from '../errors/app-error'
import { requirePrincipal, type RequestWithPrincipal } from '../auth/principal'
import { Clock } from '../time/clock'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { ENV, type Env } from '../../config/env'

export const IDEMPOTENT = 'puso:idempotent'
/** Marks a handler whose side effects must not repeat: `Idempotency-Key` header becomes required. */
export const Idempotent = () => SetMetadata(IDEMPOTENT, true)

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/

/** Stable JSON (sorted keys) so semantically equal bodies hash equally. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export function requestHash(method: string, path: string, body: unknown): string {
  return createHash('sha256').update(`${method}\n${path}\n${canonicalJson(body)}`).digest('hex')
}

/**
 * Idempotency-Key semantics (API_DESIGN §1):
 *  - first request: reserve key (response NULL = in progress), run handler, store response
 *  - same key + same request after completion: replay stored response (`Idempotent-Replayed: true`)
 *  - same key + different request: 422 IDEMPOTENCY_KEY_REUSED
 *  - same key while the first is still running: 409 IDEMPOTENCY_IN_PROGRESS
 *  - handler throws: reservation is released so the client can retry with the same key
 * Keys are scoped per user and per route and expire after IDEMPOTENCY_TTL_HOURS.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.reflector.get<boolean>(IDEMPOTENT, ctx.getHandler())) return next.handle()
    return from(this.handle(ctx, next))
  }

  private async handle(ctx: ExecutionContext, next: CallHandler): Promise<unknown> {
    const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>()
    const res = ctx.switchToHttp().getResponse<Response>()
    const principal = requirePrincipal(req)
    const key = req.header('idempotency-key')
    if (!key || !KEY_RE.test(key)) {
      throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'header.Idempotency-Key', message: 'Required: 8–128 characters [A-Za-z0-9_-]' }] })
    }
    const route = `${req.method} ${(req.route as { path?: string } | undefined)?.path ?? req.path}`
    const hash = requestHash(req.method, req.originalUrl.split('?')[0] ?? '', req.body)
    const id = { userId: principal.userId, route, key }
    const ttlMs = this.env.IDEMPOTENCY_TTL_HOURS * 3_600_000

    const reserved = await this.reserve(id, hash, ttlMs)
    if (reserved !== 'reserved') {
      if (reserved.requestHash !== hash) throw new AppError('IDEMPOTENCY_KEY_REUSED')
      if (reserved.responseStatus === null) throw new AppError('IDEMPOTENCY_IN_PROGRESS')
      res.status(reserved.responseStatus)
      res.setHeader('Idempotent-Replayed', 'true')
      return reserved.responseBody ?? undefined
    }

    try {
      const body = await lastValueFrom(next.handle(), { defaultValue: undefined })
      const status = this.reflector.get<number>(HTTP_CODE_METADATA, ctx.getHandler()) ?? (req.method === 'POST' ? HttpStatus.CREATED : HttpStatus.OK)
      await this.prisma.idempotencyKey.update({
        where: { userId_route_key: id },
        data: { responseStatus: status, responseBody: body === undefined ? Prisma.JsonNull : (body as Prisma.InputJsonValue) },
      })
      return body
    } catch (err) {
      await this.prisma.idempotencyKey.delete({ where: { userId_route_key: id } }).catch(() => undefined)
      throw err
    }
  }

  private async reserve(id: { userId: string; route: string; key: string }, hash: string, ttlMs: number) {
    const now = this.clock.now()
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.prisma.idempotencyKey.create({ data: { ...id, requestHash: hash, createdAt: now } })
        return 'reserved' as const
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e
      }
      const existing = await this.prisma.idempotencyKey.findUnique({ where: { userId_route_key: id } })
      if (!existing) continue // released concurrently; try again
      if (now.getTime() - existing.createdAt.getTime() > ttlMs) {
        await this.prisma.idempotencyKey.deleteMany({ where: { ...id, createdAt: existing.createdAt } })
        continue
      }
      return existing
    }
    throw new AppError('IDEMPOTENCY_IN_PROGRESS')
  }
}

