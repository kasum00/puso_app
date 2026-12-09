import { z } from 'zod'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, 'Not a real calendar date')
export const REPORT_SECTION_CODES = ['vitals', 'medications', 'appointments', 'records', 'goals', 'lifestyle', 'lifestyle_sensitive'] as const
export type ReportSectionCode = (typeof REPORT_SECTION_CODES)[number]

/** `sections` (comma-separated) lets a live report ask for the opt-in lifestyle sections; omitted ⇒ the original five (lifestyle is never included by default). */
const SectionsParam = z.string().max(80).transform((s) => s.split(',')).pipe(z.array(z.enum(REPORT_SECTION_CODES)).min(1).max(7))
const MemberIdsParam = z.string().max(800).transform((s) => s.split(',')).pipe(z.array(z.string().uuid()).min(1).max(20))
/** `days` = the last N days ending on the viewer's LOCAL today (server time zone of the user); it replaces `from`. */
export const ReportQuerySchema = z.object({ from: date.optional(), to: date.optional(), days: z.coerce.number().int().min(1).max(366).optional(), sections: SectionsParam.optional(), memberIds: MemberIdsParam.optional() }).strict()
  .refine((q) => q.days === undefined || q.from === undefined, { message: 'Use either days or from', path: ['days'] })
export type ReportQuery = z.infer<typeof ReportQuerySchema>

export const ReportCreateSchema = z.object({
  kind: z.enum(['personal', 'family']),
  from: date,
  to: date,
  memberIds: z.array(z.string().uuid()).min(1).max(20).optional(),
  sections: z.array(z.enum(REPORT_SECTION_CODES)).min(1).max(7).optional(),
}).strict()
export type ReportCreateBody = z.infer<typeof ReportCreateSchema>

/**
 * Only `link` shares are supported (BD-66): a `user` or `provider` recipient has no read surface in the approved contract (no
 * "shared with me" list, no provider principal), so offering one would be a share nobody could ever open. They answer 422.
 */
export const ShareCreateSchema = z.object({
  recipientType: z.enum(['link', 'user', 'provider']),
  recipientUserId: z.string().uuid().optional(),
  recipientProviderId: z.string().uuid().optional(),
  expiresAt: z.string().datetime({ offset: true }),
}).strict()
export type ShareCreateBody = z.infer<typeof ShareCreateSchema>

export const IdSchema = z.string().uuid()
/** 32 random bytes, base64url: 43 characters. Anything else is not a token and never reaches the database. */
export const TokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const REPORT_REQUEST_BODIES = { ReportCreate: ReportCreateSchema, ShareCreate: ShareCreateSchema }
