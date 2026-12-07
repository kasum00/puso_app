import { z } from 'zod'
import { MemberParamSchema } from '../access'
import { METRIC_CODES } from '../health-data'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, 'Not a real calendar date')
const instant = z.string().datetime({ offset: true })

export const EnrollmentCreateSchema = z.object({ memberId: MemberParamSchema, consentConfirmed: z.boolean(), startDate: date.optional() }).strict()
export type EnrollmentCreateBody = z.infer<typeof EnrollmentCreateSchema>
export const EnrollmentListQuerySchema = z.object({ memberId: MemberParamSchema.optional(), status: z.enum(['active', 'completed', 'withdrawn']).optional() }).strict()
export type EnrollmentListQuery = z.infer<typeof EnrollmentListQuerySchema>
export const EnrollmentActionPatchSchema = z.object({ done: z.boolean() }).strict()
export type EnrollmentActionPatchBody = z.infer<typeof EnrollmentActionPatchSchema>

export const GoalCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  metric: z.enum(METRIC_CODES).optional(),
  target: z.object({ value: z.number().positive().max(1_000_000), unit: z.string().trim().min(1).max(30), period: z.enum(['day', 'week']).optional() }).strict(),
  dueDate: date.optional(),
}).strict()
export type GoalCreateBody = z.infer<typeof GoalCreateSchema>
export const GoalPatchSchema = z.object({ title: z.string().trim().min(1).max(120).optional(), status: z.enum(['active', 'achieved', 'archived']).optional(), dueDate: date.nullable().optional() }).strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' })
export type GoalPatchBody = z.infer<typeof GoalPatchSchema>
export const GoalListQuerySchema = z.object({ status: z.enum(['active', 'achieved', 'archived']).optional() }).strict()
export type GoalListQuery = z.infer<typeof GoalListQuerySchema>
export const CheckInCreateSchema = z.object({
  value: z.number().positive().max(1_000_000),
  note: z.string().trim().min(1).max(200).optional().describe('Validated, not stored: the approved CheckIn has no field for it.'),
  at: instant.optional(),
}).strict()
export type CheckInCreateBody = z.infer<typeof CheckInCreateSchema>
export const WeeklySummaryQuerySchema = z.object({ weekStart: date.optional() }).strict()
export type WeeklySummaryQuery = z.infer<typeof WeeklySummaryQuerySchema>
export const IdSchema = z.string().uuid()
export const PROGRAM_REQUEST_BODIES = { EnrollmentCreate: EnrollmentCreateSchema, EnrollmentActionPatch: EnrollmentActionPatchSchema, GoalCreate: GoalCreateSchema, GoalPatch: GoalPatchSchema, CheckInCreate: CheckInCreateSchema }
