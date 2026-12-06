import { z } from 'zod'
import { isoDate } from '../../common/validation/dates'
import { PASSWORD_MAX } from '../auth'

const timeZone = z.string().min(1).max(64).refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}, 'Múi giờ không hợp lệ')

/**
 * Writable profile fields — an explicit allowlist. Unknown keys (`role`, `status`, `id`, `phone`,
 * `passwordHash`, ...) fail validation because the schema is strict (THREAT_MODEL T31). Changing
 * the verified phone number is NOT possible here; it needs its own verified workflow.
 */
export const MePatchSchema = z
  .object({
    fullName: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(254).nullable(),
    birthDate: isoDate,
    sex: z.enum(['male', 'female', 'other']),
    timeZone,
    locale: z.enum(['vi', 'en', 'vi-VN', 'en-US']),
    usageRole: z.enum(['self', 'caregiver', 'both', 'senior']),
    /** Completion cannot be undone through the API, hence only `true`. */
    onboardingCompleted: z.literal(true),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Cần ít nhất một trường')

export const DeletionRequestSchema = z.object({ currentPassword: z.string().min(1).max(PASSWORD_MAX) }).strict()

export type MePatchBody = z.infer<typeof MePatchSchema>
export type DeletionRequestBody = z.infer<typeof DeletionRequestSchema>

export const USERS_REQUEST_BODIES = { MePatch: MePatchSchema, DeletionRequestBody: DeletionRequestSchema } as const
