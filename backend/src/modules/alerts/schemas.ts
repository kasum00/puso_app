import { z } from 'zod'
import { PageQuerySchema } from '../../common/pagination/cursor'
import { MemberParamSchema } from '../access'

export const ALERT_STATES = ['new', 'acknowledged', 'follow_up', 'resolved'] as const
export const API_SEVERITIES = ['info', 'attention', 'urgent'] as const

export const AlertListQuerySchema = PageQuerySchema.extend({
  memberId: MemberParamSchema.optional(),
  state: z.enum(ALERT_STATES).optional(),
  severity: z.enum(API_SEVERITIES).optional(),
}).strict()
export const AlertIdSchema = z.guid()
export const AlertPatchSchema = z.object({ state: z.enum(['acknowledged', 'follow_up', 'resolved']), note: z.string().trim().max(300).optional() }).strict()

export type AlertListQuery = z.infer<typeof AlertListQuerySchema>
export type AlertPatchBody = z.infer<typeof AlertPatchSchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const ALERT_REQUEST_BODIES = { AlertPatch: AlertPatchSchema } as const
