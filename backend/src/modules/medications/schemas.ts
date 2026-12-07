import { z } from 'zod'
import { TIME_RE } from './tz'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, 'not a calendar date')
const times = z.array(z.string().regex(TIME_RE, 'HH:MM (24 h)')).max(12).refine((t) => new Set(t).size === t.length, 'times must be unique')
const text = (max: number) => z.string().trim().min(1).max(max)
const isoInstant = z.string().datetime({ offset: true })

/**
 * Exact canonical bodies (openapi.yaml MedicationCreate / MedicationPatch / DoseEventPatch).
 * `times: []` is valid and means "no schedule recorded" (e.g. taken as needed): such a medication has no dose events and is
 * not part of any adherence figure. Only daily schedules exist; weekly/interval/as-needed patterns are not modelled (BD-60).
 */
export const MedicationCreateSchema = z.object({
  name: text(120),
  dose: text(60).optional(),
  instructions: text(300).optional(),
  times,
  startDate: date.optional(),
  endDate: date.optional(),
}).strict().refine((b) => !b.startDate || !b.endDate || b.endDate >= b.startDate, { path: ['endDate'], message: 'endDate must not be before startDate' })
export type MedicationCreateBody = z.infer<typeof MedicationCreateSchema>

export const MedicationPatchSchema = z.object({
  name: text(120).optional(),
  dose: text(60).optional(),
  instructions: text(300).optional(),
  times: times.optional(),
  endDate: date.nullable().optional(),
  active: z.boolean().optional(),
}).strict().refine((b) => Object.keys(b).length > 0, 'at least one field is required')
export type MedicationPatchBody = z.infer<typeof MedicationPatchSchema>

export const DoseEventPatchSchema = z.object({
  status: z.enum(['taken', 'skipped', 'scheduled']),
  takenAt: isoInstant.optional(),
}).strict().refine((b) => b.takenAt === undefined || b.status === 'taken', { path: ['takenAt'], message: 'takenAt is only valid with status taken' })
export type DoseEventPatchBody = z.infer<typeof DoseEventPatchSchema>

export const MedicationListQuerySchema = z.object({ active: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).strict()
export const DoseEventsQuerySchema = z.object({ date: date.optional(), from: isoInstant.optional(), to: isoInstant.optional() }).strict()
  .refine((q) => !(q.date && (q.from || q.to)), { path: ['date'], message: 'use either date or from/to' })
export const AdherenceQuerySchema = z.object({ from: isoInstant.optional(), to: isoInstant.optional() }).strict()
export type DoseEventsQuery = z.infer<typeof DoseEventsQuerySchema>
export type AdherenceQuery = z.infer<typeof AdherenceQuerySchema>

export const IdParamSchema = z.string().uuid()

/** Registered into the OpenAPI components by `npm run openapi:sync` (BD-27). */
export const MEDICATION_REQUEST_BODIES = {
  MedicationCreate: MedicationCreateSchema,
  MedicationPatch: MedicationPatchSchema,
  DoseEventPatch: DoseEventPatchSchema,
}
