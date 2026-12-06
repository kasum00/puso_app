import { z } from 'zod'
import { PASSWORD_MAX, PASSWORD_MIN, passwordPolicyError } from './password'

const newPassword = z
  .string()
  .min(PASSWORD_MIN)
  .max(PASSWORD_MAX)
  .superRefine((pw, ctx) => {
    const err = passwordPolicyError(pw)
    if (err) ctx.addIssue({ code: 'custom', message: err })
  })
const uuid = z.string().uuid()
const otpCode = z.string().regex(/^\d{6}$/)

export const RegisterSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  password: newPassword,
  email: z.string().trim().toLowerCase().email().max(254).optional(),
}).strict()

export const OtpVerifySchema = z.object({ challengeId: uuid, code: otpCode }).strict()
export const OtpResendSchema = z.object({ challengeId: uuid }).strict()
export const LoginSchema = z.object({ login: z.string().min(1).max(254), password: z.string().min(1).max(PASSWORD_MAX) }).strict()
export const RecoveryStartSchema = z.object({ phone: z.string().min(1).max(32) }).strict()
/** Phone in E.164 or Vietnamese national format; normalized server-side (422 if not a valid number). */
export const OtpLoginStartSchema = z.object({ phone: z.string().min(1).max(32) }).strict()
export const RecoveryCompleteSchema = z.object({ challengeId: uuid, code: otpCode, newPassword }).strict()
export const ChangePasswordSchema = z.object({ currentPassword: z.string().min(1).max(PASSWORD_MAX), newPassword }).strict()

export type RegisterBody = z.infer<typeof RegisterSchema>
export type OtpVerifyBody = z.infer<typeof OtpVerifySchema>
export type OtpResendBody = z.infer<typeof OtpResendSchema>
export type LoginBody = z.infer<typeof LoginSchema>
export type RecoveryStartBody = z.infer<typeof RecoveryStartSchema>
export type OtpLoginStartBody = z.infer<typeof OtpLoginStartSchema>
export type RecoveryCompleteBody = z.infer<typeof RecoveryCompleteSchema>
export type ChangePasswordBody = z.infer<typeof ChangePasswordSchema>

/**
 * OpenAPI request-body components defined by this module. The zod schemas are the single source of
 * truth: `npm run openapi:sync` writes their JSON Schema into docs/backend/openapi.yaml and the
 * contract tests fail if the file and the schemas differ (BD-27).
 */
export const AUTH_REQUEST_BODIES = {
  RegisterRequest: RegisterSchema,
  OtpVerifyRequest: OtpVerifySchema,
  OtpResendRequest: OtpResendSchema,
  OtpLoginStartRequest: OtpLoginStartSchema,
  LoginRequest: LoginSchema,
  RecoveryStartRequest: RecoveryStartSchema,
  RecoveryCompleteRequest: RecoveryCompleteSchema,
  ChangePasswordRequest: ChangePasswordSchema,
} as const
