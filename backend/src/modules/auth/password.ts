import { randomBytes } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { Algorithm, hash, verify } from '@node-rs/argon2'

/** OWASP minimum for argon2id (SECURITY_ARCHITECTURE §1.1): m = 19 MiB, t = 2, p = 1. */
export const ARGON2_PARAMS = { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const
const PARAM_MARKER = `$argon2id$v=19$m=${ARGON2_PARAMS.memoryCost},t=${ARGON2_PARAMS.timeCost},p=${ARGON2_PARAMS.parallelism}$`

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128

/**
 * Small local deny-list of very common passwords (NIST SP 800-63B "commonly-used values").
 * Not exhaustive — a larger breached-password list is a later improvement.
 */
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '0123456789', '87654321', '11111111', '00000000', '88888888',
  '66666666', '99999999', '12341234', '11223344', '12344321', '123123123', '147258369', '123456123',
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd', 'qwertyui', 'qwerty123', 'qwertyuiop',
  'asdfghjk', 'asdf1234', 'zxcvbnm1', '1q2w3e4r', '1qaz2wsx', 'abcd1234', 'abc12345', 'abcdefgh',
  'iloveyou', 'iloveyou1', 'sunshine', 'princess', 'football', 'baseball', 'superman', 'welcome1',
  'admin123', 'administrator', 'letmein1', 'trustno1', 'whatever', 'computer', 'internet', 'starwars',
  'matkhau', 'matkhau123', 'matkhau1', 'anhyeuem', 'anhyeuem1', 'emyeuanh', 'yeuemnhieu', 'vietnam1',
  'vietnam123', 'saigon123', 'hanoi123', 'puso1234', 'puso12345', 'pusopuso', 'suckhoe1', 'suckhoe123',
])

/** Returns an error message, or null when the password is acceptable. */
export function passwordPolicyError(pw: string): string | null {
  if (pw.length < PASSWORD_MIN) return `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự`
  if (pw.length > PASSWORD_MAX) return `Mật khẩu tối đa ${PASSWORD_MAX} ký tự`
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác'
  if (/^(.)\1+$/.test(pw)) return 'Mật khẩu quá đơn giản'
  return null
}

@Injectable()
export class PasswordHasher {
  /** Hash of a random secret, verified when the account does not exist so timing stays constant. */
  private readonly dummy: Promise<string> = hash(randomBytes(24).toString('base64url'), ARGON2_PARAMS)

  hash(pw: string): Promise<string> {
    return hash(pw, ARGON2_PARAMS)
  }

  /** Verifies against `stored`, or against the dummy hash when there is none (result is then always false). */
  async verify(stored: string | null | undefined, pw: string): Promise<boolean> {
    if (!stored) {
      await verify(await this.dummy, pw).catch(() => false)
      return false
    }
    return verify(stored, pw).catch(() => false)
  }

  needsRehash(stored: string): boolean {
    return !stored.startsWith(PARAM_MARKER)
  }
}
