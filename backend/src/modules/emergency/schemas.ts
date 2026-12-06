import { z } from 'zod'
import { MemberParamSchema } from '../access'

const Instant = z.string().datetime({ offset: true })

export const EventIdSchema = z.guid()
export const EmergencyCreateSchema = z.object({ trigger: z.enum(['manual', 'device']).optional(), countdownSeconds: z.number().int().min(0).max(30).optional() }).strict().default({})
export const EmergencyResolveSchema = z.object({ outcome: z.enum(['safe', 'helped', 'hospital', 'other']).optional(), note: z.string().trim().max(300).optional() }).strict().default({})
export const LocationUpdateSchema = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000).optional(), at: Instant,
}).strict()
export const CurrentQuerySchema = z.object({ memberId: MemberParamSchema.optional() }).strict()

export const EmergencyContactInputSchema = z.object({
  id: z.guid().optional(),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(5).max(20),
  relation: z.string().trim().max(30).nullable().optional(),
  priority: z.number().int().min(1).max(5).optional(),
  linkedUserId: z.guid().nullable().optional(),
}).strict()
export const EmergencyContactListSchema = z.object({ items: z.array(EmergencyContactInputSchema).max(5) }).strict()

export type EmergencyCreateBody = z.infer<typeof EmergencyCreateSchema>
export type EmergencyResolveBody = z.infer<typeof EmergencyResolveSchema>
export type LocationUpdateBody = z.infer<typeof LocationUpdateSchema>
export type EmergencyContactListBody = z.infer<typeof EmergencyContactListSchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const EMERGENCY_REQUEST_BODIES = {
  EmergencyCreate: EmergencyCreateSchema, EmergencyResolve: EmergencyResolveSchema, LocationUpdate: LocationUpdateSchema, EmergencyContactList: EmergencyContactListSchema,
} as const
