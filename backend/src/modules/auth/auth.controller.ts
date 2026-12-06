import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, Res } from '@nestjs/common'
import type { Response } from 'express'
import { ENV, type Env } from '../../config/env'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Public } from '../../common/auth/public.decorator'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { AuthService, type LoginResult } from './auth.service'
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './cookie'
import { requestContext } from './request-context'
import {
  ChangePasswordSchema, LoginSchema, OtpLoginStartSchema, OtpResendSchema, OtpVerifySchema, RecoveryCompleteSchema, RecoveryStartSchema, RegisterSchema,
  type ChangePasswordBody, type LoginBody, type OtpLoginStartBody, type OtpResendBody, type OtpVerifyBody, type RecoveryCompleteBody, type RecoveryStartBody, type RegisterBody,
} from './schemas'
import { SessionsService } from './sessions.service'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** API_DESIGN §6.1. Request bodies never carry user ids or roles; identity comes from the token. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private ctx(req: RequestWithPrincipal) {
    return requestContext(req, this.env.LOG_HASH_PEPPER)
  }

  private respondWithSession(res: Response, r: LoginResult) {
    setRefreshCookie(res, r.refreshToken, r.refreshExpiresAt, this.clock.now())
    return { accessToken: r.accessToken, tokenType: r.tokenType, expiresIn: r.expiresIn, user: r.user }
  }

  @Public()
  @Post('register')
  @HttpCode(202)
  async register(@Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(RegisterSchema)) body: RegisterBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.auth.register(body, ctx)
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  async verify(@Req() req: RequestWithPrincipal, @Res({ passthrough: true }) res: Response, @Body(new ZodValidationPipe(OtpVerifySchema)) body: OtpVerifyBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.respondWithSession(res, await this.auth.verifyOtp(body, ctx))
  }

  @Public()
  @Post('otp/resend')
  @HttpCode(202)
  async resend(@Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(OtpResendSchema)) body: OtpResendBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.auth.resend(body, ctx)
  }

  /** "Đăng nhập bằng OTP": always 202 with a challenge; the code is sent only to an account that can log in. */
  @Public()
  @Post('otp/login/start')
  @HttpCode(202)
  async otpLoginStart(@Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(OtpLoginStartSchema)) body: OtpLoginStartBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.auth.startOtpLogin(body, ctx)
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Req() req: RequestWithPrincipal, @Res({ passthrough: true }) res: Response, @Body(new ZodValidationPipe(LoginSchema)) body: LoginBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.respondWithSession(res, await this.auth.login(body, ctx))
  }

  /**
   * Cookie-authenticated, so it gets CSRF defences on top of SameSite=Strict: a custom header
   * (cannot be sent cross-site without a CORS preflight) and an exact Origin match when present.
   */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: RequestWithPrincipal, @Res({ passthrough: true }) res: Response) {
    this.assertSameOriginXhr(req)
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    const token = readRefreshCookie(req)
    if (!token) throw new AppError('UNAUTHENTICATED')
    try {
      const r = await this.sessions.refresh(token, ctx)
      setRefreshCookie(res, r.refreshToken, r.refreshExpiresAt, this.clock.now())
      return { accessToken: r.accessToken, tokenType: 'Bearer', expiresIn: r.expiresIn }
    } catch (err) {
      if (err instanceof AppError && (err.code === 'UNAUTHENTICATED' || err.code === 'SESSION_REVOKED')) clearRefreshCookie(res)
      throw err
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(p.userId, [p.sessionId], 'logout', this.ctx(req))
    clearRefreshCookie(res)
  }

  @Get('sessions')
  async list(@CurrentPrincipal() p: Principal) {
    return { items: await this.sessions.list(p.userId, p.sessionId) }
  }

  @Delete('sessions/:sessionId')
  @HttpCode(204)
  async revokeOne(@CurrentPrincipal() p: Principal, @Param('sessionId') sessionId: string, @Req() req: RequestWithPrincipal, @Res({ passthrough: true }) res: Response) {
    if (!UUID.test(sessionId)) throw new AppError('NOT_FOUND')
    // Scoped to the caller's own sessions: someone else's id is indistinguishable from a missing one.
    const revoked = await this.sessions.revoke(p.userId, [sessionId.toLowerCase()], 'logout', this.ctx(req))
    if (revoked.length === 0) throw new AppError('NOT_FOUND')
    if (sessionId.toLowerCase() === p.sessionId) clearRefreshCookie(res)
  }

  @Post('sessions/revoke-others')
  @HttpCode(204)
  async revokeOthers(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal) {
    await this.sessions.revoke(p.userId, { allExcept: p.sessionId }, 'logout_all', this.ctx(req))
  }

  @Public()
  @Post('recovery/start')
  @HttpCode(202)
  async recoveryStart(@Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(RecoveryStartSchema)) body: RecoveryStartBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    return this.auth.startRecovery(body, ctx)
  }

  @Public()
  @Post('recovery/complete')
  @HttpCode(204)
  async recoveryComplete(@Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(RecoveryCompleteSchema)) body: RecoveryCompleteBody) {
    const ctx = this.ctx(req)
    await this.auth.enforcePublicLimit(ctx)
    await this.auth.completeRecovery(body, ctx)
  }

  private assertSameOriginXhr(req: RequestWithPrincipal): void {
    if (req.header('x-requested-with') !== 'puso') throw new AppError('FORBIDDEN', 'Thiếu header X-Requested-With')
    const origin = req.header('origin')
    if (origin !== undefined && origin !== this.env.APP_ORIGIN) throw new AppError('FORBIDDEN', 'Origin không hợp lệ')
  }
}

@Controller('me')
export class MePasswordController {
  constructor(private readonly auth: AuthService, @Inject(ENV) private readonly env: Env) {}

  @Put('password')
  @HttpCode(204)
  async change(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(ChangePasswordSchema)) body: ChangePasswordBody) {
    await this.auth.changePassword(p, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
