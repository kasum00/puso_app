import { z } from 'zod'
import { METRIC_CODES, SOURCES, QUALITIES } from './metrics'

/** RFC 3339 instant WITH an offset: a local time without a zone is ambiguous and is refused. */
const Instant = z.string().datetime({ offset: true })
const Num = z.number()
const Note = z.string().trim().max(200)

export const MetricParamSchema = z.enum(METRIC_CODES)

/** Request schemas are strict: unknown fields (a `userId`, a `source`, a `verification`…) are rejected, never ignored. */
export const ManualMeasurementCreateSchema = z
  .object({
    metric: z.enum(METRIC_CODES),
    measuredAt: Instant,
    value: Num,
    value2: Num.optional(),
    /** Heart rate taken together with a blood-pressure reading; stored as its own heart_rate row in the same reading group. */
    pulse: Num.optional(),
    context: z.enum(['fasting', 'post_meal', 'random']).optional(),
    unit: z.string().min(1).max(16).optional(),
    note: Note.optional(),
  })
  .strict()

export const ManualMeasurementPatchSchema = z
  .object({
    measuredAt: Instant.optional(),
    value: Num.optional(),
    value2: Num.optional(),
    pulse: Num.optional(),
    context: z.enum(['fasting', 'post_meal', 'random']).optional(),
    note: Note.nullable().optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).some((k) => k !== 'reason'), 'at least one field to change is required')

export const IngestRecordSchema = z
  .object({
    clientRecordId: z.string().min(1).max(64).regex(/^[A-Za-z0-9._:-]+$/),
    metric: z.enum(METRIC_CODES),
    measuredAt: Instant,
    /** Required for sleep and activity records (interval end). */
    measuredUntil: Instant.optional(),
    value: Num,
    value2: Num.optional(),
    quality: z.enum(QUALITIES).optional(),
    /** HRV measurement method (RMSSD or SDNN): different definitions are never combined. */
    method: z.enum(['rmssd', 'sdnn']).optional(),
    source: z.enum(['watch', 'cuff']).optional(),
  })
  .strict()

export const IngestBatchSchema = z
  .object({
    batchId: z.guid(),
    deviceId: z.guid(),
    firmwareVersion: z.string().max(64).optional(),
    collectedFrom: Instant.optional(),
    collectedTo: Instant.optional(),
    records: z.array(IngestRecordSchema).min(1),
  })
  .strict()
export const MAX_BATCH_RECORDS = 500

export const MeasurementListQuerySchema = z
  .object({
    metric: z.enum(METRIC_CODES).optional(),
    source: z.enum(SOURCES).optional(),
    from: Instant.optional(),
    to: Instant.optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()

export const SeriesQuerySchema = z
  .object({
    from: Instant.optional(),
    to: Instant.optional(),
    resolution: z.enum(['auto', 'raw', 'hour', 'day']).default('auto'),
    /** HRV method or glucose context. Required when more than one is present in the range. */
    variant: z.string().regex(/^[a-z_]{1,16}$/).optional(),
  })
  .strict()

export const LatestQuerySchema = z
  .object({ metrics: z.string().max(400).optional() })
  .strict()
  .transform((q, ctx) => {
    if (q.metrics === undefined) return { metrics: undefined as undefined | (typeof METRIC_CODES)[number][] }
    const list = q.metrics.split(',').map((s) => s.trim()).filter(Boolean)
    const bad = list.filter((m) => !(METRIC_CODES as readonly string[]).includes(m))
    if (bad.length || list.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['metrics'], message: 'unknown metric code' })
      return z.NEVER
    }
    return { metrics: [...new Set(list)] as (typeof METRIC_CODES)[number][] }
  })

export const MeasurementIdSchema = z.guid()

export type ManualMeasurementCreateBody = z.infer<typeof ManualMeasurementCreateSchema>
export type ManualMeasurementPatchBody = z.infer<typeof ManualMeasurementPatchSchema>
export type IngestBatchBody = z.infer<typeof IngestBatchSchema>
export type MeasurementListQuery = z.infer<typeof MeasurementListQuerySchema>
export type SeriesQuery = z.infer<typeof SeriesQuerySchema>

/** Synced into docs/backend/openapi.yaml by `npm run openapi:sync` (BD-27). */
export const HEALTH_REQUEST_BODIES = {
  ManualMeasurementCreate: ManualMeasurementCreateSchema,
  ManualMeasurementPatch: ManualMeasurementPatchSchema,
  IngestBatch: IngestBatchSchema,
} as const
