import { z } from 'zod'
import { SCOPES, PRESET_IDS } from './scopes'

/** Path ids: any 8-4-4-4-12 hex string is syntactically valid; whether it exists is the policy's business. */
export const IdParamSchema = z.guid()
/** `me` or a user id. */
export const MemberParamSchema = z.union([z.literal('me'), z.guid()])

const scope = z.enum(SCOPES)
const scopeList = z
  .array(scope)
  .min(1)
  .max(SCOPES.length)
  .refine((a) => new Set(a).size === a.length, 'Scope bị trùng')
const isoDateTime = z.iso.datetime({ offset: true })
/** A grant must expire in the future; far-future values are capped so a typo cannot create a 10,000-year grant. */
export const MAX_EXPIRY_YEARS = 10

export const InvitationCreateSchema = z
  .object({
    phone: z.string().min(1).max(32),
    relationLabel: z.string().trim().min(1).max(30),
    direction: z.enum(['i_care_for_them', 'they_care_for_me']),
    message: z.string().trim().max(200).optional(),
  })
  .strict()

export const GrantUpdateSchema = z
  .object({ scopes: scopeList, level: z.enum(['read', 'read_write']).optional(), expiresAt: isoDateTime.nullable().optional() })
  .strict()

export const PresetApplySchema = z.object({ preset: z.enum(PRESET_IDS), expiresAt: isoDateTime.nullable().optional() }).strict()

export const AccessRequestCreateSchema = z.object({ scopes: scopeList, message: z.string().trim().max(200).optional() }).strict()

export const AccessRequestApproveSchema = z.object({ scopes: scopeList.optional(), expiresAt: isoDateTime.nullable().optional() }).strict()

export const DataRequestResponseSchema = z
  .object({ decision: z.enum(['approve', 'decline']), scopes: scopeList.optional(), expiresAt: isoDateTime.nullable().optional() })
  .strict()

export const AccessRequestListQuerySchema = z
  .object({
    direction: z.enum(['incoming', 'outgoing']).default('incoming'),
    status: z.enum(['pending', 'approved', 'declined', 'cancelled', 'expired']).optional(),
  })
  .strict()

export const DataRequestListQuerySchema = z.object({ status: z.enum(['pending', 'approved', 'partially_approved', 'declined', 'expired']).optional() }).strict()

export type InvitationCreateBody = z.infer<typeof InvitationCreateSchema>
export type GrantUpdateBody = z.infer<typeof GrantUpdateSchema>
export type PresetApplyBody = z.infer<typeof PresetApplySchema>
export type AccessRequestCreateBody = z.infer<typeof AccessRequestCreateSchema>
export type AccessRequestApproveBody = z.infer<typeof AccessRequestApproveSchema>
export type DataRequestResponseBody = z.infer<typeof DataRequestResponseSchema>

/** `InvitationAccept` has no body any more (BD-38): the invited phone number, verified, is the proof. */
export const ACCESS_REQUEST_BODIES = {
  InvitationCreate: InvitationCreateSchema,
  GrantUpdate: GrantUpdateSchema,
  PresetApply: PresetApplySchema,
  AccessRequestCreate: AccessRequestCreateSchema,
  AccessRequestApprove: AccessRequestApproveSchema,
  DataRequestResponse: DataRequestResponseSchema,
} as const
