import { randomUUID } from 'node:crypto'
import { Body, Controller, HttpCode, Post, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { createApp } from '../../src/bootstrap'
import type { Queue } from 'bullmq'
import type { NextFunction, Request, Response } from 'express'
import { contract, recordCoverage, violations } from '../support/contract'
import type { Redis } from 'ioredis'
import { loadEnv, type Env } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { createRedis } from '../../src/infra/redis/redis'
import { createSmsWorker, SmsDispatcher } from '../../src/infra/sms/sms-queue'
import { Idempotent } from '../../src/common/idempotency/idempotency.interceptor'
import { AppError } from '../../src/common/errors/app-error'
import { Public } from '../../src/common/auth/public.decorator'
import { SmsSender, type SmsMessage, type SmsResult } from '../../src/infra/sms/sms-sender'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../src/common/auth/principal'

/**
 * TEST-ONLY principal: the user id comes from a test header. Production identity comes only
 * from the verified access token (Phase 19); this guard is never mounted outside tests.
 */
class TestPrincipalGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>()
    const user = req.header('x-test-user')
    if (user) req.principal = { userId: user, sessionId: '00000000-0000-0000-0000-000000000000', role: 'user' }
    return true
  }
}

export const calls = { count: 0 }
let gate: Promise<void> | undefined
export function holdNextRequest(): () => void {
  let release!: () => void
  gate = new Promise<void>((r) => (release = r))
  return () => {
    gate = undefined
    release()
  }
}

// Public to the global AuthGuard so the test principal guard below supplies identity instead.
@Public()
@Controller('test-fixtures')
@UseGuards(TestPrincipalGuard)
export class FixtureController {
  @Post('orders')
  @Idempotent()
  async create(@CurrentPrincipal() p: Principal, @Body() body: { item?: string; fail?: boolean }) {
    calls.count++
    if (gate) await gate
    if (body.fail) throw new AppError('SLOT_TAKEN')
    return { orderId: `order-${calls.count}`, item: body.item ?? null, by: p.userId }
  }

  @Post('actions')
  @HttpCode(202)
  @Idempotent()
  accept() {
    calls.count++
    return undefined
  }
}

export interface TestAppOptions {
  /** Receives the SMS the worker delivers. A fresh capturing sender is used when omitted. */
  sms?: CapturingSmsSender
  /** Provider timeout for the in-test SMS worker. */
  smsSendTimeoutMs?: number
  /** Environment overrides for this app instance only (e.g. fixture ingestion on). */
  env?: Partial<Env>
}

/**
 * Boots the API exactly as production does (createApp) plus, in the same process, the SMS
 * delivery worker that production runs in worker.ts. `trust proxy` is limited to loopback so tests
 * can simulate different client IPs with X-Forwarded-For; production keeps its own setting.
 */
export async function startTestApp(opts: TestAppOptions = {}): Promise<NestExpressApplication> {
  // A queue prefix per app instance: a worker from another suite can never take this app's jobs.
  const base = loadEnv()
  const env = { ...base, ...opts.env, QUEUE_PREFIX: `${base.QUEUE_PREFIX}-${randomUUID().slice(0, 8)}` }
  const app = await createApp(env, { controllers: [FixtureController] })
  app.set('trust proxy', 'loopback')
  app.use(contractRecorder)
  await app.init()
  const sms = opts.sms ?? new CapturingSmsSender()
  const connection = createRedis(env.REDIS_URL, 'puso-test-sms-worker')
  const worker = createSmsWorker(connection, { prisma: app.get(PrismaService), sender: sms, pepper: env.OTP_PEPPER, sendTimeoutMs: opts.smsSendTimeoutMs ?? 2000 }, { prefix: env.QUEUE_PREFIX })
  sms.queue = app.get(SmsDispatcher).queue
  // Nest hands out a proxy on which assigning `close` does not stick, so wrap it in our own proxy:
  // closing the app must also stop the SMS worker and its Redis connection (or Jest never exits).
  const close = app.close.bind(app)
  const closeAll = async (): Promise<void> => {
    await worker.waitUntilReady().catch(() => undefined) // closing a worker that is still connecting leaves a timer behind
    await worker.close()
    await connection.quit().catch(() => undefined)
    await close()
  }
  return new Proxy(app, {
    get(target, prop) {
      if (prop === 'close') return closeAll
      const value = Reflect.get(target, prop) as unknown
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })
}

/**
 * Checks every exchange against docs/backend/openapi.yaml (BD-27). Violations fail the running test
 * (contract-setup.ts); covered operations are recorded for the end-of-run coverage check.
 */
function contractRecorder(req: Request, res: Response, next: NextFunction): void {
  if (req.originalUrl.startsWith('/api/v1/test-fixtures')) return next()
  let body = ''
  const send = res.send.bind(res)
  res.send = ((chunk?: unknown) => {
    if (typeof chunk === 'string') body = chunk
    else if (Buffer.isBuffer(chunk)) body = chunk.toString('utf8')
    else if (chunk !== undefined && chunk !== null) body = JSON.stringify(chunk)
    return send(chunk as never)
  }) as Response['send']
  res.on('finish', () => {
    const { op, violations: found } = contract().validate({ method: req.method, url: req.originalUrl, requestBody: req.body, status: res.statusCode, headers: res.getHeaders(), body })
    violations.push(...found)
    if (op && found.length === 0) recordCoverage(op, res.statusCode)
  })
  next()
}

/** Clears rate limits, locks and caches between tests without touching BullMQ's keys. */
export async function resetRedis(redis: Redis): Promise<void> {
  let cursor = '0'
  do {
    const [next, keys] = await redis.scan(cursor, 'COUNT', 1000)
    cursor = next
    const mine = keys.filter((k) => !k.startsWith('bull'))
    if (mine.length > 0) await redis.del(...mine)
  } while (cursor !== '0')
}

export const USER_A = '11111111-1111-4111-8111-111111111111'
export const USER_B = '22222222-2222-4222-8222-222222222222'

/**
 * Captures SMS instead of delivering; reports `dev_logged` like the real development adapter.
 * `failNext` makes the next N sends fail, `throwNext` makes them throw, `delayMs` simulates a slow
 * provider.
 */
export class CapturingSmsSender extends SmsSender {
  readonly sent: { phone: string; message: SmsMessage }[] = []
  readonly calls: { phone: string; message: SmsMessage; at: number }[] = []
  failNext = 0
  throwNext = 0
  delayMs = 0
  queue?: Queue
  async send(phone: string, message: SmsMessage): Promise<SmsResult> {
    this.calls.push({ phone, message, at: Date.now() })
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs))
    if (this.throwNext > 0) {
      this.throwNext--
      throw new Error('provider unreachable')
    }
    if (this.failNext > 0) {
      this.failNext--
      return { status: 'failed' }
    }
    this.sent.push({ phone, message })
    return { status: 'dev_logged' }
  }
  /** Waits until the delivery queue has nothing waiting, running or scheduled for retry. */
  async settled(timeoutMs = 10_000): Promise<void> {
    if (!this.queue) return
    const until = Date.now() + timeoutMs
    for (;;) {
      const c = await this.queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized', 'paused')
      if (Object.values(c).every((n) => n === 0)) return
      if (Date.now() > until) throw new Error(`SMS queue did not settle: ${JSON.stringify(c)}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  lastCodeFor(phone: string): string {
    const m = [...this.sent].reverse().find((s) => s.phone === phone && s.message.kind === 'otp')
    if (!m || m.message.kind !== 'otp') {
      // Say what WAS delivered: `account_exists` means the random test number collided with an existing account (a decoy, not a lost SMS).
      const got = this.calls.filter((c) => c.phone === phone).map((c) => c.message.kind)
      throw new Error(`no OTP sent to ${phone} (provider calls for this number: ${got.length ? got.join(',') : 'none'})`)
    }
    return m.message.code
  }
  /** The latest code delivered to `phone`, after the queue has drained. */
  async codeFor(phone: string): Promise<string> {
    await this.settled()
    return this.lastCodeFor(phone)
  }
  clear(): void {
    this.sent.length = 0
    this.calls.length = 0
    this.failNext = 0
    this.throwNext = 0
    this.delayMs = 0
  }
}

let phoneLast = -1
/**
 * A number that is unique across runs, not just random: the shared test database accumulates accounts, and a random
 * draw from 10^8 numbers collides with one of them (the register then returns the `account_exists` decoy and no OTP
 * is ever sent — the cause of the intermittent "no OTP sent" failures). Numbers come from the `+846…` range (no legacy
 * random account lives there) and are the centisecond clock, bumped when two calls land in the same tick, so they
 * never repeat within ~11 days of runs and cannot meet an older account. Test runs are sequential (`--runInBand`);
 * two test processes started at once against one database would share a clock and could collide.
 */
const REAL_EPOCH_AT_LOAD = Date.now()
/** Real wall time even when a spec pins `Date` (see `pinDate`): `performance` is never faked. */
const realNow = (): number => REAL_EPOCH_AT_LOAD + Math.round(performance.now())
export function uniquePhone(): string {
  phoneLast = Math.max(phoneLast + 1, Math.floor(realNow() / 10) % 100_000_000)
  return `+846${String(phoneLast % 100_000_000).padStart(8, '0')}`
}
