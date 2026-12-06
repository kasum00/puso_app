import { z } from 'zod'
import { PageQuerySchema } from '../../common/pagination/cursor'

export const NotificationListQuerySchema = PageQuerySchema.extend({ unread: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')) }).strict()
export const NotificationIdSchema = z.guid()

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const NotificationPreferencesSchema = z
  .object({
    quietHours: z.object({ start: Hhmm, end: Hhmm }).strict().nullable(),
    channels: z.object({ inApp: z.boolean().optional(), push: z.boolean().optional(), sms: z.boolean().optional() }).strict(),
  })
  .strict()
export type NotificationPreferencesBody = z.infer<typeof NotificationPreferencesSchema>
export type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const NOTIFICATION_REQUEST_BODIES = { NotificationPreferences: NotificationPreferencesSchema } as const
