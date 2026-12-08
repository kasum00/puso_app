import { z } from 'zod'

/** RFC 3339 instant WITH an offset (a local time without a zone is ambiguous). */
const Instant = z.string().datetime({ offset: true })
const Note = z.string().trim().min(1).max(200)

/** Fixed list: a tag, not a classification. Adding a value is a product decision (BD-99). */
export const WORKOUT_TYPES = ['walking', 'running', 'cycling', 'swimming', 'strength', 'yoga', 'other'] as const

/** The six pillars exist as identifiers; only `activity` and `sleep` accept entries in Phase 32. */
export const PILLARS = ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'] as const
export type Pillar = (typeof PILLARS)[number]
export const WRITABLE_PILLARS = ['activity', 'sleep'] as const

const Activity = z
  .object({
    pillar: z.literal('activity'),
    occurredAt: Instant,
    steps: z.number().int().min(1).max(100_000).optional(),
    activeMinutes: z.number().int().min(1).max(1440).optional(),
    workoutType: z.enum(WORKOUT_TYPES).optional(),
    note: Note.optional(),
  })
  .strict()
  .refine((v) => v.steps !== undefined || v.activeMinutes !== undefined, { message: 'Cần số bước hoặc số phút vận động', path: ['steps'] })

const Sleep = z
  .object({
    pillar: z.literal('sleep'),
    bedtime: Instant,
    wakeTime: Instant,
    awakenings: z.number().int().min(0).max(20).optional(),
    note: Note.optional(),
  })
  .strict()
  .refine((v) => Date.parse(v.wakeTime) > Date.parse(v.bedtime), { message: 'Giờ dậy phải sau giờ ngủ', path: ['wakeTime'] })

export const LifestyleEntryCreateSchema = z.union([Activity, Sleep])

/** Only descriptive fields can be edited; a wrong quantity is corrected by deleting the entry and logging it again (one source of truth). */
export const LifestyleEntryPatchSchema = z
  .object({ workoutType: z.enum(WORKOUT_TYPES).nullable().optional(), awakenings: z.number().int().min(0).max(20).nullable().optional(), note: Note.nullable().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Không có gì để cập nhật' })

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const LifestyleEntryListQuerySchema = z
  .object({ pillar: z.enum(PILLARS).optional(), from: date.optional(), to: date.optional(), cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(20) })
  .strict()

export const LifestyleSummaryQuerySchema = z.object({ pillar: z.enum(WRITABLE_PILLARS), days: z.coerce.number().int().refine((n) => n === 7 || n === 14 || n === 28, { message: 'days ∈ {7,14,28}' }).default(7) }).strict()

export const EntryIdSchema = z.string().uuid()

export type LifestyleEntryCreateBody = z.infer<typeof LifestyleEntryCreateSchema>
export type LifestyleEntryPatchBody = z.infer<typeof LifestyleEntryPatchSchema>
export type LifestyleEntryListQuery = z.infer<typeof LifestyleEntryListQuerySchema>
export type LifestyleSummaryQuery = z.infer<typeof LifestyleSummaryQuerySchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const LIFESTYLE_REQUEST_BODIES = {
  LifestyleEntryCreate: LifestyleEntryCreateSchema,
  LifestyleEntryPatch: LifestyleEntryPatchSchema,
} as const
