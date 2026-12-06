import { withinDecimals, type MetricDef, type Quality, type Source } from './metrics'

/** Clock skew allowed for a measurement time ahead of the server (device/phone clocks drift). */
export const FUTURE_SKEW_MS = 5 * 60_000
export const MAX_MANUAL_BACKDATE_DAYS = 90 // MAX_BACKDATE_DAYS in the frontend (src/utils/manualMetrics.ts)
export const MAX_INGEST_BACKDATE_DAYS = 30 // HEALTH_DATA_ARCHITECTURE §4 (delayed synchronisation window)
export const MAX_INTERVAL_MS = 24 * 3_600_000

/** Per-record reason codes. Surfaced in the ingest result and, for manual entry, as the problem `code`. */
export type RejectCode =
  | 'OUT_OF_TECHNICAL_RANGE'
  | 'INVALID_VALUE'
  | 'UNSUPPORTED_UNIT'
  | 'SOURCE_NOT_ALLOWED'
  | 'MANUAL_NOT_ALLOWED'
  | 'TIMESTAMP_IN_FUTURE'
  | 'TIMESTAMP_TOO_OLD'
  | 'INTERVAL_REQUIRED'
  | 'INTERVAL_INVALID'
  | 'VARIANT_REQUIRED'
  | 'VARIANT_NOT_ALLOWED'
  | 'IDEMPOTENCY_CONFLICT'

export interface RecordInput {
  value: number
  value2?: number
  unit?: string
  measuredAt: Date
  measuredUntil?: Date
  /** HRV measurement method. */
  method?: string
  /** Glucose context. */
  context?: string
  quality?: Quality
  note?: string
}

export interface Candidate {
  metric: MetricDef['code']
  variant: string
  value: number
  value2: number | null
  unit: string
  measuredAt: Date
  measuredUntil: Date | null
  source: Source
  quality: Quality
  context: string | null
  note: string | null
}

export type Validated = { ok: true; candidate: Candidate } | { ok: false; code: RejectCode }

/**
 * Technical validation only (physical possibility, structure, provenance). It never judges whether a value
 * is healthy: "unusual but possible" values are accepted. The limits come from `metric_definitions`.
 */
export function validateRecord(def: MetricDef, input: RecordInput, ctx: { now: Date; source: Source; channel: 'manual' | 'device' }): Validated {
  const bad = (code: RejectCode): Validated => ({ ok: false, code })
  if (!def.allowedSources.includes(ctx.source)) return bad('SOURCE_NOT_ALLOWED')
  if (ctx.channel === 'manual' && !def.manualAllowed) return bad('MANUAL_NOT_ALLOWED')
  if (input.unit !== undefined && input.unit !== def.unit) return bad('UNSUPPORTED_UNIT')

  const num = (v: number) => Number.isFinite(v)
  if (!num(input.value) || !withinDecimals(input.value, def.decimals)) return bad('INVALID_VALUE')
  if (input.value < def.techMin || input.value > def.techMax) return bad('OUT_OF_TECHNICAL_RANGE')

  let value2: number | null = null
  if (def.hasValue2) {
    if (input.value2 === undefined || !num(input.value2) || !withinDecimals(input.value2, def.decimals)) return bad('INVALID_VALUE')
    if (input.value2 < (def.tech2Min as number) || input.value2 > (def.tech2Max as number)) return bad('OUT_OF_TECHNICAL_RANGE')
    if (input.value <= input.value2) return bad('INVALID_VALUE') // systolic must exceed diastolic: one coherent reading
    value2 = input.value2
  } else if (input.value2 !== undefined) {
    return bad('INVALID_VALUE')
  }

  // Time: measurement time is what the data says; ingestion time is set by the server and never replaces it.
  const t = input.measuredAt.getTime()
  if (!Number.isFinite(t)) return bad('INVALID_VALUE')
  const nowMs = ctx.now.getTime()
  if (t > nowMs + FUTURE_SKEW_MS) return bad('TIMESTAMP_IN_FUTURE')
  const maxBack = (ctx.channel === 'manual' ? MAX_MANUAL_BACKDATE_DAYS : MAX_INGEST_BACKDATE_DAYS) * 86_400_000
  if (t < nowMs - maxBack) return bad('TIMESTAMP_TOO_OLD')

  let until: Date | null = null
  if (ctx.channel === 'device' && def.valueKind !== 'instant') {
    if (!input.measuredUntil) return bad('INTERVAL_REQUIRED')
  }
  if (input.measuredUntil) {
    if (ctx.channel === 'manual' || def.valueKind === 'instant') return bad('INTERVAL_INVALID')
    const u = input.measuredUntil.getTime()
    if (!Number.isFinite(u) || u <= t || u - t > MAX_INTERVAL_MS) return bad('INTERVAL_INVALID')
    if (u > nowMs + FUTURE_SKEW_MS) return bad('TIMESTAMP_IN_FUTURE')
    // A duration in minutes cannot exceed the interval it was measured over.
    if ((def.code === 'sleep_duration' || def.code === 'sleep_deep' || def.code === 'active_minutes') && input.value > (u - t) / 60_000 + 1) return bad('INTERVAL_INVALID')
    until = input.measuredUntil
  }

  // Variants: incompatible definitions are kept apart and never mixed (HRV method, glucose context).
  let variant = ''
  let context: string | null = null
  if (def.variantKind === 'method') {
    if (!input.method) return bad('VARIANT_REQUIRED')
    if (!def.variants.includes(input.method)) return bad('VARIANT_NOT_ALLOWED')
    variant = input.method
  } else if (input.method !== undefined) {
    return bad('VARIANT_NOT_ALLOWED')
  }
  if (def.variantKind === 'context') {
    if (input.context !== undefined && !def.variants.includes(input.context)) return bad('VARIANT_NOT_ALLOWED')
    variant = input.context ?? 'unspecified'
    context = input.context ?? null
  } else if (input.context !== undefined) {
    return bad('VARIANT_NOT_ALLOWED')
  }

  // Manual entry is always self-reported: its quality is fixed ('fair') and cannot be claimed by the client.
  const quality: Quality = ctx.channel === 'manual' ? 'fair' : (input.quality ?? 'unknown')
  return { ok: true, candidate: { metric: def.code, variant, value: input.value, value2, unit: def.unit, measuredAt: input.measuredAt, measuredUntil: until, source: ctx.source, quality, context, note: input.note ?? null } }
}
