import { Body, Controller, HttpCode, Post, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { createApp } from '../../src/bootstrap'
import type { AppExtras } from '../../src/app.module'
import { loadEnv } from '../../src/config/env'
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

export async function startTestApp(extra: Omit<AppExtras, 'controllers'> = {}): Promise<NestExpressApplication> {
  const app = await createApp(loadEnv(), { controllers: [FixtureController], ...extra })
  await app.init()
  return app
}

export const USER_A = '11111111-1111-4111-8111-111111111111'
export const USER_B = '22222222-2222-4222-8222-222222222222'

/** Captures SMS instead of delivering; reports `dev_logged` like the real development adapter. */
export class CapturingSmsSender extends SmsSender {
  readonly sent: { phone: string; message: SmsMessage }[] = []
  failNext = false
  async send(phone: string, message: SmsMessage): Promise<SmsResult> {
    if (this.failNext) {
      this.failNext = false
      return { status: 'failed' }
    }
    this.sent.push({ phone, message })
    return { status: 'dev_logged' }
  }
  lastCodeFor(phone: string): string {
    const m = [...this.sent].reverse().find((s) => s.phone === phone && s.message.kind === 'otp')
    if (!m || m.message.kind !== 'otp') throw new Error(`no OTP sent to ${phone}`)
    return m.message.code
  }
  clear(): void {
    this.sent.length = 0
  }
}
