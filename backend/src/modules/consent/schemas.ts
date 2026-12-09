import { z } from 'zod'
import { PageQuerySchema } from '../../common/pagination/cursor'

export const CONSENT_PURPOSES = ['device_data', 'ai_analysis', 'family_sharing', 'provider_sharing', 'emergency_location', 'notifications', 'lifestyle_self_report', 'lifestyle_family_checkin'] as const
export const PurposeParamSchema = z.enum(CONSENT_PURPOSES)
export type ConsentPurposeCode = z.infer<typeof PurposeParamSchema>

/**
 * `textVersion` is the version of the consent text the person was shown; it must equal the current
 * published version, so a decision can never be recorded against text the user did not see.
 * `source` may only be a user-facing flow; `device_pairing` / `provider_request` are server-set.
 */
export const ConsentUpdateSchema = z
  .object({
    granted: z.boolean(),
    textVersion: z.string().regex(/^\d{1,6}$/),
    source: z.enum(['onboarding', 'settings']).optional(),
  })
  .strict()
export type ConsentUpdateBody = z.infer<typeof ConsentUpdateSchema>

export const ConsentHistoryQuerySchema = PageQuerySchema
export const CONSENT_REQUEST_BODIES = { ConsentUpdate: ConsentUpdateSchema } as const
