import { z } from 'zod'

/** RFC 3339 instant WITH an offset (a local time without a zone is ambiguous). */
const Instant = z.string().datetime({ offset: true })
const Note = z.string().trim().min(1).max(200)

/** Fixed list: a tag, not a classification. Adding a value is a product decision (BD-99). */
export const WORKOUT_TYPES = ['walking', 'running', 'cycling', 'swimming', 'strength', 'yoga', 'other'] as const

/** The six pillars exist as identifiers; only `activity` and `sleep` accept entries in Phase 32. */
export const PILLARS = ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'] as const
export type Pillar = (typeof PILLARS)[number]
export const WRITABLE_PILLARS = ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'] as const
/** Phase 34: these pillars need the separate `lifestyle_sensitive` scope; `lifestyle` never opens them (BD-95). */
export const SENSITIVE_PILLARS = ['stress', 'substances', 'social'] as const
export const isSensitivePillar = (p: string): boolean => (SENSITIVE_PILLARS as readonly string[]).includes(p)

/** Phase 34 LABELS the person applies — not a classification, not a judgement. Wording is DRAFT until the clinical owner approves it (BD-99). */
export const STRESS_TRIGGERS = ['work', 'study', 'family', 'money', 'health', 'relationships', 'sleep', 'other'] as const
export const RELAXATION_TYPES = ['breathing', 'meditation', 'stretching', 'music', 'nature', 'hobby', 'other'] as const
/** No unit conversion (BD-98): `count` is the number of times / items the person typed. */
export const SUBSTANCES = ['tobacco', 'vaping', 'alcohol', 'passive_smoke'] as const
/** Phase 35: labels the person applies to a contact they chose to log. Never inferred from messages, contacts or location; wording is DRAFT (BD-99). */
export const SOCIAL_TYPES = ['call', 'video_call', 'message', 'visit', 'group_activity', 'volunteering', 'other'] as const
export const SOCIAL_WITH = ['family', 'friend', 'neighbor', 'community', 'colleague', 'other'] as const
const Scale = z.number().int().min(1).max(5)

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

const Stress = z
  .object({ pillar: z.literal('stress'), kind: z.literal('stress_checkin'), occurredAt: Instant, stressLevel: Scale.optional(), mood: Scale.optional(), triggers: z.array(z.enum(STRESS_TRIGGERS)).max(STRESS_TRIGGERS.length).refine((a) => new Set(a).size === a.length, { message: 'Tác nhân bị lặp' }).optional(), note: Note.optional() })
  .strict()
  .refine((v) => v.stressLevel !== undefined || v.mood !== undefined || (v.triggers?.length ?? 0) > 0, { message: 'Cần mức căng thẳng, tâm trạng hoặc tác nhân', path: ['stressLevel'] })

const Relaxation = z
  .object({ pillar: z.literal('stress'), kind: z.literal('relaxation'), occurredAt: Instant, relaxationType: z.enum(RELAXATION_TYPES), relaxationMinutes: z.number().int().min(1).max(240).optional(), note: Note.optional() })
  .strict()

/** One entry = one substance on one day. `substanceCount` 0 is an explicit "none"; no entry = not reported. */
const Substance = z
  .object({ pillar: z.literal('substances'), kind: z.literal('substance_log'), date, substance: z.enum(SUBSTANCES), substanceCount: z.number().int().min(0).max(99), note: Note.optional() })
  .strict()

/** One entry = one contact/activity the person chose to log. There is no "no contact" entry and no inference from absence. `supportLevel` is a 1–5 label the person picks. */
const Social = z
  .object({ pillar: z.literal('social'), kind: z.literal('social_contact'), occurredAt: Instant, socialType: z.enum(SOCIAL_TYPES), socialWith: z.enum(SOCIAL_WITH).optional(), socialMinutes: z.number().int().min(1).max(600).optional(), supportLevel: Scale.optional(), note: Note.optional() })
  .strict()

export const LifestyleEntryCreateSchema = z.union([Activity, Sleep, Meal, Habit, Stress, Relaxation, Substance, Social])

/**
 * Activity/sleep: only descriptive fields (a wrong quantity is corrected by deleting and logging again — the numbers live in health_measurements, one source of truth).
 * Nutrition has no measurement, so every nutrition field is editable; `null` clears a field back to "not reported".
 */
export const LifestyleEntryPatchSchema = z
  .object({
    workoutType: z.enum(WORKOUT_TYPES).nullable().optional(), awakenings: z.number().int().min(0).max(20).nullable().optional(), note: Note.nullable().optional(),
    occurredAt: Instant.optional(), mealType: z.enum(MEAL_TYPES).optional(), foodGroups: Groups.optional(), description: Description.nullable().optional(), portion: z.enum(PORTIONS).nullable().optional(),
    vegetableTimes: Times.nullable().optional(), fruitTimes: Times.nullable().optional(), sugaryDrinkTimes: Times.nullable().optional(), saltyFoodTimes: Times.nullable().optional(),
    stressLevel: Scale.nullable().optional(), mood: Scale.nullable().optional(), triggers: z.array(z.enum(STRESS_TRIGGERS)).max(STRESS_TRIGGERS.length).refine((a) => new Set(a).size === a.length, { message: 'Tác nhân bị lặp' }).optional(),
    relaxationType: z.enum(RELAXATION_TYPES).optional(), relaxationMinutes: z.number().int().min(1).max(240).nullable().optional(), substance: z.enum(SUBSTANCES).optional(), substanceCount: z.number().int().min(0).max(99).optional(),
    socialType: z.enum(SOCIAL_TYPES).optional(), socialWith: z.enum(SOCIAL_WITH).nullable().optional(), socialMinutes: z.number().int().min(1).max(600).nullable().optional(), supportLevel: Scale.nullable().optional(),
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

/**
 * Phase 36 (BD-103). The closed catalogue of what a goal can count — every measure is a plain count/sum/average of what the person ALREADY reported
 * (BD-98: no formula, no score, no suggested target). `limitable` measures may take `at_most` (a limit the person chose); the rest only `at_least`.
 */
export const GOAL_MEASURES = {
  activity: ['steps_total', 'active_minutes_total', 'workouts'],
  sleep: ['sleep_nights', 'sleep_minutes_avg'],
  nutrition: ['meals', 'vegetable_times', 'fruit_times', 'sugary_drink_times'],
  stress: ['stress_checkins', 'relaxation_minutes', 'relaxation_sessions'],
  substances: ['substance_tobacco', 'substance_vaping', 'substance_alcohol', 'substance_passive_smoke'],
  social: ['social_contacts', 'social_minutes'],
} as const satisfies Record<Pillar, readonly string[]>
export type GoalMeasure = (typeof GOAL_MEASURES)[Pillar][number]
export const LIMITABLE_MEASURES: readonly string[] = ['sugary_drink_times', 'substance_tobacco', 'substance_vaping', 'substance_alcohol', 'substance_passive_smoke']
const ALL_MEASURES = Object.values(GOAL_MEASURES).flat() as [GoalMeasure, ...GoalMeasure[]]
const GoalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, 'Not a real calendar date')

export const LifestyleGoalCreateSchema = z.object({
  pillar: z.enum(PILLARS), measure: z.enum(ALL_MEASURES), direction: z.enum(['at_least', 'at_most']).default('at_least'),
  target: z.number().positive().max(1_000_000), period: z.enum(['day', 'week']).default('day'), dueDate: GoalDate.optional(),
}).strict().superRefine((b, ctx) => {
  if (!(GOAL_MEASURES[b.pillar] as readonly string[]).includes(b.measure)) ctx.addIssue({ code: 'custom', path: ['measure'], message: 'Measure does not belong to this pillar' })
  if (b.direction === 'at_most' && !LIMITABLE_MEASURES.includes(b.measure)) ctx.addIssue({ code: 'custom', path: ['direction'], message: 'This measure only takes an at_least goal' })
})
export const LifestyleGoalPatchSchema = z.object({ target: z.number().positive().max(1_000_000).optional(), status: z.enum(['active', 'achieved', 'archived']).optional(), dueDate: GoalDate.nullable().optional() }).strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' })
export const LifestyleGoalListQuerySchema = z.object({ pillar: z.enum(PILLARS).optional(), status: z.enum(['active', 'achieved', 'archived']).optional() }).strict()
export type LifestyleGoalCreateBody = z.infer<typeof LifestyleGoalCreateSchema>
export type LifestyleGoalPatchBody = z.infer<typeof LifestyleGoalPatchSchema>
export type LifestyleGoalListQuery = z.infer<typeof LifestyleGoalListQuerySchema>

/** Phase 36 reminders: a local wall-clock time and the ISO weekdays (1 = Monday … 7 = Sunday). A prompt in the app, nothing more. */
const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const Weekdays = z.array(z.number().int().min(1).max(7)).min(1).max(7).transform((a) => [...new Set(a)].sort((x, y) => x - y))
export const LifestyleReminderCreateSchema = z.object({ pillar: z.enum(PILLARS), localTime: LocalTime, weekdays: Weekdays.default([1, 2, 3, 4, 5, 6, 7]) }).strict()
export const LifestyleReminderPatchSchema = z.object({ localTime: LocalTime.optional(), weekdays: Weekdays.optional(), enabled: z.boolean().optional() }).strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' })
export type LifestyleReminderCreateBody = z.infer<typeof LifestyleReminderCreateSchema>
export type LifestyleReminderPatchBody = z.infer<typeof LifestyleReminderPatchSchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const LIFESTYLE_REQUEST_BODIES = {
  LifestyleEntryCreate: LifestyleEntryCreateSchema,
  LifestyleEntryPatch: LifestyleEntryPatchSchema,
  LifestyleGoalCreate: LifestyleGoalCreateSchema,
  LifestyleGoalPatch: LifestyleGoalPatchSchema,
  LifestyleReminderCreate: LifestyleReminderCreateSchema,
  LifestyleReminderPatch: LifestyleReminderPatchSchema,
} as const
