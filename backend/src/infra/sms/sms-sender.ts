import { Logger } from '@nestjs/common'

export type SmsMessage =
  | { kind: 'otp'; purpose: 'register' | 'login' | 'recovery' | 'phone_change'; code: string; ttlMinutes: number }
  /** Sent instead of a code when someone registers with a number that already has an account. */
  | { kind: 'account_exists' }
  | { kind: 'account_locked'; minutes: number }

/**
 * `sent`   — handed to a real provider (none is integrated yet).
 * `failed` — provider rejected / unreachable.
 * `dev_logged` — development/test adapter: nothing was delivered to any phone.
 */
export type SmsResult = { status: 'sent' | 'failed' | 'dev_logged' }

/** Port for SMS delivery (BACKEND_MODULE_DESIGN: notifications). */
export abstract class SmsSender {
  abstract send(phoneE164: string, message: SmsMessage): Promise<SmsResult>
}

export function maskPhone(phoneE164: string): string {
  return `${phoneE164.slice(0, 4)}…${phoneE164.slice(-2)}`
}

/**
 * Development/test adapter. It NEVER delivers anything and reports `dev_logged`, so no caller can
 * mistake it for a sent SMS. The OTP code is printed only when NODE_ENV=development; env validation
 * refuses this adapter in staging/production.
 */
export class LogSmsSender extends SmsSender {
  private readonly logger = new Logger('LogSmsSender')
  constructor(private readonly nodeEnv: string) {
    super()
  }

  async send(phoneE164: string, message: SmsMessage): Promise<SmsResult> {
    if (this.nodeEnv === 'development') {
      const text = message.kind === 'otp' ? `OTP (${message.purpose}) = ${message.code}` : message.kind
      this.logger.warn(`[DEV ONLY — NOT DELIVERED] SMS to ${maskPhone(phoneE164)}: ${text}`)
    }
    return { status: 'dev_logged' }
  }
}
