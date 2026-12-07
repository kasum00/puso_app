import { z } from 'zod'
import { MemberParamSchema } from '../access'

const instant = z.string().datetime({ offset: true })
export const APPOINTMENT_STATUSES = ['pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show'] as const

export const AppointmentListQuerySchema = z.object({
  memberId: MemberParamSchema.optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  from: instant.optional(),
  to: instant.optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()
export type AppointmentListQuery = z.infer<typeof AppointmentListQuerySchema>

/**
 * `shareScopes` exists in the approved contract, but sharing data with a provider needs a provider-side reader that does not exist
 * (no hospital integration): a non-empty list is refused with 422 instead of being accepted and silently ignored (BD-65).
 */
export const AppointmentCreateSchema = z.object({
  memberId: MemberParamSchema,
  providerId: z.string().uuid(),
  doctorId: z.string().uuid().optional(),
  department: z.string().trim().min(1).max(100).optional(),
  startsAt: instant,
  reason: z.string().trim().min(1).max(500).optional(),
  shareScopes: z.array(z.string()).max(10).optional(),
}).strict()
export type AppointmentCreateBody = z.infer<typeof AppointmentCreateSchema>

export const AppointmentRescheduleSchema = z.object({
  startsAt: instant,
  doctorId: z.string().uuid().optional(),
  reason: z.string().trim().min(1).max(200).optional().describe('Validated, not stored: the approved model has no field for it.'),
}).strict()
export type AppointmentRescheduleBody = z.infer<typeof AppointmentRescheduleSchema>

export const AppointmentCancelSchema = z.object({
  reason: z.string().trim().min(1).max(200).optional().describe('Validated, not stored: the approved model has no field for it.'),
}).strict()
export type AppointmentCancelBody = z.infer<typeof AppointmentCancelSchema>

export const IdSchema = z.string().uuid()
export const APPOINTMENT_REQUEST_BODIES = { AppointmentCreate: AppointmentCreateSchema, AppointmentReschedule: AppointmentRescheduleSchema, AppointmentCancel: AppointmentCancelSchema }
