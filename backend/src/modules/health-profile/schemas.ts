import { z } from 'zod'
import { isoDate } from '../../common/validation/dates'

const oneDecimal = (n: number) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9

/**
 * Health profile attributes (NOT measurements: weight and other time series belong to Phase 22).
 * PUT replaces the whole writable set — an omitted or null field means "not provided", never a
 * default or a "healthy" value. Technical limits only (50–250 cm); unusual values are accepted.
 */
export const HealthProfileUpdateSchema = z
  .object({
    heightCm: z.number().min(50).max(250).refine(oneDecimal, 'Tối đa 1 chữ số thập phân').nullable(),
    bloodType: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown']).nullable(),
    smoking: z.enum(['never', 'former', 'current']).nullable(),
    alcohol: z.enum(['none', 'occasional', 'regular']).nullable(),
    activityLevel: z.enum(['low', 'moderate', 'high']).nullable(),
    goals: z.array(z.string().trim().min(1).max(80)).max(10),
    /** Healthcare providers arrive in Phase 26; until then only `null` is accepted. */
    preferredProviderId: z.null(),
  })
  .partial()
  .strict()

const HISTORY_CATEGORY = z.enum(['condition', 'allergy', 'family_history', 'surgery', 'other'])

/**
 * Replaces the user's SELF-REPORTED medical history. There is no `source` field: a client can never
 * mark an item as verified. `noKnownConditions` is the explicit "I have none" answer, which is
 * different from never having answered.
 */
export const MedicalHistoryUpdateSchema = z
  .object({
    items: z.array(
      z.object({
        category: HISTORY_CATEGORY,
        label: z.string().trim().min(1).max(120),
        note: z.string().trim().max(500).optional(),
        since: isoDate.optional(),
      }).strict(),
    ).max(50),
    noKnownConditions: z.boolean().optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    const seen = new Set<string>()
    b.items.forEach((it, i) => {
      const key = `${it.category}\u0000${it.label.normalize('NFC').toLocaleLowerCase('vi')}`
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['items', i, 'label'], message: 'Mục bị trùng' })
      seen.add(key)
    })
    if (b.noKnownConditions && b.items.some((it) => it.category === 'condition')) {
      ctx.addIssue({ code: 'custom', path: ['noKnownConditions'], message: 'Không thể vừa khai "không có bệnh lý" vừa liệt kê bệnh lý' })
    }
  })

export type HealthProfileUpdateBody = z.infer<typeof HealthProfileUpdateSchema>
export type MedicalHistoryUpdateBody = z.infer<typeof MedicalHistoryUpdateSchema>

export const HEALTH_PROFILE_REQUEST_BODIES = { HealthProfileUpdate: HealthProfileUpdateSchema, MedicalHistoryUpdate: MedicalHistoryUpdateSchema } as const
