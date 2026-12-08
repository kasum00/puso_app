import { z } from 'zod'

/** RFC 3339 instant WITH an offset (a local time without a zone is ambiguous). */
const Instant = z.string().datetime({ offset: true })
const Note = z.string().trim().min(1).max(200)

/** Fixed list: a tag, not a classification. Adding a value is a product decision (BD-99). */
export const WORKOUT_TYPES = ['walking', 'running', 'cycling', 'swimming', 'strength', 'yoga', 'other'] as const

/** The six pillars exist as identifiers; only `activity` and `sleep` accept entries in Phase 32. */
export const PILLARS = ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'] as const
export type Pillar = (typeof PILLARS)[number]
export const WRITABLE_PILLARS = ['nutrition', 'activity', 'sleep'] as const

/** Phase 33. Fixed lists are LABELS the person applies to what they ate — not nutrient data and not a judgement (BD-98/BD-99). */
export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export const FOOD_GROUPS = ['vegetables', 'fruit', 'grains_starch', 'protein', 'dairy', 'salty_or_processed', 'sugary_drink', 'fried_or_fatty', 'other'] as const
/** Relative to the person's usual meal; never grams, calories or sodium. */
export const PORTIONS = ['small', 'medium', 'large'] as const
export const HABIT_FIELDS = ['vegetableTimes', 'fruitTimes', 'sugaryDrinkTimes', 'saltyFoodTimes'] as const
const Times = z.number().int().min(0).max(20)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Description = z.string().trim().min(1).max(200)
const Groups = z.array(z.enum(FOOD_GROUPS)).max(FOOD_GROUPS.length).refine((a) => new Set(a).size === a.length, { message: 'Nhóm thực phẩm bị lặp' })

const Meal = z
  .object({ pillar: z.literal('nutrition'), kind: z.literal('meal'), occurredAt: Instant, mealType: z.enum(MEAL_TYPES), foodGroups: Groups.optional(), description: Description.optional(), portion: z.enum(PORTIONS).optional() })
  .strict()
  .refine((v) => (v.foodGroups?.length ?? 0) > 0 || v.description !== undefined, { message: 'Cần mô tả hoặc chọn nhóm thực phẩm', path: ['description'] })

const Habit = z
  .object({ pillar: z.literal('nutrition'), kind: z.literal('diet_habit'), date, vegetableTimes: Times.optional(), fruitTimes: Times.optional(), sugaryDrinkTimes: Times.optional(), saltyFoodTimes: Times.optional() })
  .strict()
  .refine((v) => HABIT_FIELDS.some((f) => v[f] !== undefined), { message: 'Cần ít nhất một mục', path: ['vegetableTimes'] })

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

export const LifestyleEntryCreateSchema = z.union([Activity, Sleep, Meal, Habit])

/**
 * Activity/sleep: only descriptive fields (a wrong quantity is corrected by deleting and logging again — the numbers live in health_measurements, one source of truth).
 * Nutrition has no measurement, so every nutrition field is editable; `null` clears a field back to "not reported".
 */
export const LifestyleEntryPatchSchema = z
  .object({
    workoutType: z.enum(WORKOUT_TYPES).nullable().optional(), awakenings: z.number().int().min(0).max(20).nullable().optional(), note: Note.nullable().optional(),
    occurredAt: Instant.optional(), mealType: z.enum(MEAL_TYPES).optional(), foodGroups: Groups.optional(), description: Description.nullable().optional(), portion: z.enum(PORTIONS).nullable().optional(),
    vegetableTimes: Times.nullable().optional(), fruitTimes: Times.nullable().optional(), sugaryDrinkTimes: Times.nullable().optional(), saltyFoodTimes: Times.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Không có gì để cập nhật' })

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
