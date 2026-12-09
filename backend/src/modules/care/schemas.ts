import { z } from 'zod'

/** Fixed kinds: a request is a CHOICE, never free text (BD-97). Wording is draft (BD-99). */
export const TASK_KINDS = ['measure_bp', 'measure_glucose', 'take_meds', 'call_back', 'check_in'] as const
export const NUDGE_KINDS = ['measure_bp', 'measure_glucose', 'take_meds', 'check_in', 'general'] as const
export const TASK_ANSWERS = ['done', 'declined'] as const

/** Limits are bounds on abuse, not clinical rules. */
export const MAX_OPEN_TASKS_PER_PAIR = 5
export const MAX_TASKS_PER_PAIR_PER_DAY = 10
export const MAX_NUDGES_PER_PAIR_PER_DAY = 3

const Id = z.string().uuid()
export const CareTaskCreateSchema = z.object({ memberId: Id, kind: z.enum(TASK_KINDS), dueAt: z.string().datetime({ offset: true }).optional() }).strict()
/** Only the subject answers (`done` / `declined`). The requester cancels with DELETE. */
export const CareTaskPatchSchema = z.object({ status: z.enum(TASK_ANSWERS) }).strict()
export const CareTaskListQuerySchema = z
  .object({ role: z.enum(['received', 'sent']).default('received'), status: z.enum(['open', 'done', 'declined', 'cancelled']).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) })
  .strict()
export const NudgeCreateSchema = z.object({ kind: z.enum(NUDGE_KINDS) }).strict()
export const TaskIdSchema = Id

export type CareTaskCreateBody = z.infer<typeof CareTaskCreateSchema>
export type CareTaskPatchBody = z.infer<typeof CareTaskPatchSchema>
export type CareTaskListQuery = z.infer<typeof CareTaskListQuerySchema>
export type NudgeCreateBody = z.infer<typeof NudgeCreateSchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const CARE_REQUEST_BODIES = { CareTaskCreate: CareTaskCreateSchema, CareTaskPatch: CareTaskPatchSchema, NudgeCreate: NudgeCreateSchema } as const
