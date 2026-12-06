import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { MetricCatalog, METRIC_CODES, type MetricCode, type MetricDef, type Quality, type Source } from './metrics'
import type { SeriesQuery } from './schemas'

const DAY = 86_400_000
export const SERIES_LIMITS = { rawMaxSpanDays: 2, rawMaxPoints: 2000, hourMaxSpanDays: 31, dayMaxSpanDays: 400, defaultSpanDays: 7 } as const

export const BASELINE_METHOD = 'median_28d_v0'
export const BASELINE_WINDOW_DAYS = 28
/** Baselines are defined only for point-in-time device metrics. Cumulative/session metrics, weight and glucose have no approved definition (BD-48). */
export const BASELINE_METRICS: readonly MetricCode[] = ['heart_rate', 'hrv', 'blood_pressure', 'spo2', 'temperature', 'stress_index']

export interface BaselineValue { method: string; center: number; center2: number | null; low: null; high: null; sampleDays: number; computedAt: string }
export interface BaselineItem {
  metric: MetricCode
  variant: string | null
  status: 'sufficient' | 'insufficient_data' | 'not_available'
  /** Why a baseline is not available: the minimum-days parameter is not set by the clinical owner. */
  reason: 'min_days_not_configured' | null
  baseline: BaselineValue | null
  sampleDays: number
  sampleCount: number
  minDays: number | null
  provisional: true
  method: string
  windowStart: string
  windowEnd: string
}

export interface LatestVital {
  metric: MetricCode
  variant: string | null
  measuredAt: string
  measuredUntil: string | null
  value: number
  value2: number | null
  unit: string
  source: Source
  quality: Quality
  verification: 'unverified' | 'device_reported' | 'provider_verified'
  stale: boolean
  baseline: BaselineValue | null
}

export interface SeriesPoint {
  t: string
  avg: number | null
  min: number | null
  max: number | null
  avg2: number | null
  sum: number | null
  last: number | null
  count: number
  manualCount: number
  poorCount: number
  quality?: Quality
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const bad = (path: string, message: string) => new AppError('VALIDATION_FAILED', undefined, { errors: [{ path, message }] })

@Injectable()
export class ReadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly clock: Clock,
    private readonly catalog: MetricCatalog,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Authorization happens FIRST, in the same transaction as the reads, and every read is audited when it is
   * somebody else's data. A grant revoked while this request runs does not change this request (the decision was
   * taken at its start, and the request is bounded to milliseconds); every request that starts after the
   * revocation commits is denied.
   */
  private async guarded<T>(actorId: string, subjectId: string, resource: 'vitals_latest' | 'vital_series' | 'baseline', ctx: RequestContext, body: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: resource } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const out = await body(tx)
      await this.policy.auditRead(req, decision, ctx, tx)
      return out
    })
  }

  private async zone(tx: Tx, subjectId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: subjectId }, select: { timeZone: true } })
    if (!u) throw new AppError('NOT_FOUND')
    return u.timeZone
  }

  // ---------------------------------------------------------------- baselines

  /** Personal statistical baseline (median of the subject's own recent good/fair readings). NOT a normal range, NOT clinical. */
  async computeBaselines(tx: Tx, subjectId: string, metrics: readonly MetricCode[] = BASELINE_METRICS): Promise<BaselineItem[]> {
    const supported = metrics.filter((m) => BASELINE_METRICS.includes(m))
    if (!supported.length) return []
    const tz = await this.zone(tx, subjectId)
    const now = this.clock.now()
    const from = new Date(now.getTime() - BASELINE_WINDOW_DAYS * DAY)
    const minDays = this.env.HEALTH_BASELINE_MIN_DAYS ?? null
    const rows = await tx.$queryRaw<{ metric: MetricCode; variant: string; n: number; days: number; c1: number | null; c2: number | null }[]>`
      SELECT metric, variant, count(*)::int AS n, count(DISTINCT (measured_at AT TIME ZONE ${tz})::date)::int AS days,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY value)::float8 AS c1, percentile_cont(0.5) WITHIN GROUP (ORDER BY value2)::float8 AS c2
      FROM health_measurements
      WHERE subject_user_id = ${subjectId}::uuid AND deleted_at IS NULL AND metric = ANY(${supported}::text[])
        AND quality IN ('good', 'fair') AND measured_at >= ${from} AND measured_at <= ${now}
      GROUP BY metric, variant`
    const items: BaselineItem[] = []
    const mk = (metric: MetricCode, variant: string | null, n: number, days: number, c1: number | null, c2: number | null): BaselineItem => {
      const status = minDays === null ? 'not_available' : days >= minDays ? 'sufficient' : 'insufficient_data'
      return {
        metric, variant, status, reason: minDays === null ? 'min_days_not_configured' : null,
        baseline: status === 'sufficient' && c1 !== null ? { method: BASELINE_METHOD, center: Math.round(c1 * 1000) / 1000, center2: c2 === null ? null : Math.round(c2 * 1000) / 1000, low: null, high: null, sampleDays: days, computedAt: now.toISOString() } : null,
        sampleDays: days, sampleCount: n, minDays, provisional: true, method: BASELINE_METHOD, windowStart: from.toISOString(), windowEnd: now.toISOString(),
      }
    }
    for (const metric of METRIC_CODES.filter((m) => supported.includes(m))) {
      const mine = rows.filter((r) => r.metric === metric).sort((a, b) => a.variant.localeCompare(b.variant))
      if (!mine.length) items.push(mk(metric, metric === 'hrv' ? null : null, 0, 0, null, null))
      for (const r of mine) items.push(mk(metric, r.variant === '' ? null : r.variant, r.n, r.days, r.c1, r.c2))
    }
    return items
  }

  async baselines(actorId: string, subjectId: string, ctx: RequestContext): Promise<{ memberId: string; items: BaselineItem[] }> {
    return this.guarded(actorId, subjectId, 'baseline', ctx, async (tx) => ({ memberId: subjectId, items: await this.computeBaselines(tx, subjectId) }))
  }

  // ---------------------------------------------------------------- latest

  async latest(actorId: string, subjectId: string, metrics: MetricCode[] | undefined, ctx: RequestContext): Promise<{ memberId: string; items: LatestVital[]; lastSyncAt: string | null }> {
    return this.guarded(actorId, subjectId, 'vitals_latest', ctx, async (tx) => {
      const defs = (await this.catalog.all()).filter((d) => !metrics || metrics.includes(d.code))
      const pairs = defs.flatMap((d) => (d.variantKind ? d.variants : ['']).map((v) => ({ metric: d.code, variant: v })))
      const now = this.clock.now()
      // One index probe per (metric, variant): the newest MEASUREMENT time wins, never the newest insert, so a
      // late-synced old reading cannot replace a newer one. Ties on measured_at are broken by insertion order (id).
      const rows = await tx.$queryRaw<{ metric: MetricCode; variant: string; value: number; value2: number | null; unit: string; measured_at: Date; measured_until: Date | null; source: Source; quality: Quality; verification: LatestVital['verification'] }[]>`
        SELECT p.metric, p.variant, l.value, l.value2, l.unit, l.measured_at, l.measured_until, l.source, l.quality, l.verification
        FROM unnest(${pairs.map((p) => p.metric)}::text[], ${pairs.map((p) => p.variant)}::text[]) AS p(metric, variant)
        CROSS JOIN LATERAL (
          SELECT m.value::float8 AS value, m.value2::float8 AS value2, m.unit, m.measured_at, m.measured_until, m.source, m.quality, m.verification
          FROM health_measurements m
          WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = p.metric AND m.variant = p.variant AND m.deleted_at IS NULL
          ORDER BY m.measured_at DESC, m.id DESC LIMIT 1) l`
      const baselines = await this.computeBaselines(tx, subjectId, defs.map((d) => d.code))
      const byCode = new Map(defs.map((d) => [d.code, d] as const))
      const items: LatestVital[] = rows
        .sort((a, b) => METRIC_CODES.indexOf(a.metric) - METRIC_CODES.indexOf(b.metric) || a.variant.localeCompare(b.variant))
        .map((r) => {
          const def = byCode.get(r.metric) as MetricDef
          const b = baselines.find((x) => x.metric === r.metric && (x.variant ?? '') === r.variant)
          return {
            metric: r.metric, variant: r.variant === '' ? null : r.variant, measuredAt: r.measured_at.toISOString(), measuredUntil: r.measured_until ? r.measured_until.toISOString() : null,
            value: Number(r.value), value2: num(r.value2), unit: r.unit, source: r.source, quality: r.quality, verification: r.verification,
            stale: now.getTime() - r.measured_at.getTime() > def.staleAfterHours * 3_600_000, baseline: b?.baseline ?? null,
          }
        })
      const [sync] = await tx.$queryRaw<{ at: Date | null }[]>`SELECT max(received_at) AS at FROM ingestion_batches WHERE subject_user_id = ${subjectId}::uuid`
      return { memberId: subjectId, items, lastSyncAt: sync?.at ? sync.at.toISOString() : null }
    })
  }

  // ---------------------------------------------------------------- series

  async series(actorId: string, subjectId: string, metric: MetricCode, q: SeriesQuery, ctx: RequestContext) {
    return this.guarded(actorId, subjectId, 'vital_series', ctx, async (tx) => {
      const def = await this.catalog.get(metric)
      const now = this.clock.now()
      const to = q.to ? new Date(q.to) : now
      // Without `from`, raw resolution defaults to the largest span it allows (a 7-day default would always be refused).
      const from = q.from ? new Date(q.from) : new Date(to.getTime() - (q.resolution === 'raw' ? SERIES_LIMITS.rawMaxSpanDays : SERIES_LIMITS.defaultSpanDays) * DAY)
      if (from >= to) throw bad('from', 'from must be before to')
      const span = to.getTime() - from.getTime()
      if (span > SERIES_LIMITS.dayMaxSpanDays * DAY) throw new AppError('RANGE_TOO_LARGE', `At most ${SERIES_LIMITS.dayMaxSpanDays} days per request.`)

      const session = def.valueKind === 'session'
      let res: 'raw' | 'hour' | 'day' = q.resolution === 'auto' ? (span <= SERIES_LIMITS.rawMaxSpanDays * DAY && !session ? 'hour' : 'day') : q.resolution
      if (session && res !== 'day') throw bad('resolution', `${metric} is a per-day total: only day resolution is available`)
      if (res === 'raw' && span > SERIES_LIMITS.rawMaxSpanDays * DAY) throw new AppError('RANGE_TOO_LARGE', `raw resolution allows at most ${SERIES_LIMITS.rawMaxSpanDays} days.`)
      if (res === 'hour' && span > SERIES_LIMITS.hourMaxSpanDays * DAY) throw new AppError('RANGE_TOO_LARGE', `hour resolution allows at most ${SERIES_LIMITS.hourMaxSpanDays} days.`)
      if (res === 'day' && q.resolution === 'auto' && span <= 0) res = 'day'

      const tz = await this.zone(tx, subjectId)
      // Incompatible variants (HRV method, glucose context) are never merged into one series.
      let variant = ''
      if (def.variantKind) {
        const table = res === 'raw' ? Prisma.sql`health_measurements` : res === 'hour' ? Prisma.sql`measurement_rollups_hourly` : Prisma.sql`measurement_rollups_daily`
        const col = res === 'raw' ? Prisma.sql`measured_at` : Prisma.sql`bucket_start`
        const found = (await tx.$queryRaw<{ variant: string }[]>`SELECT DISTINCT variant FROM ${table} WHERE subject_user_id = ${subjectId}::uuid AND metric = ${metric} AND ${col} >= ${new Date(from.getTime() - DAY)} AND ${col} <= ${to} ORDER BY variant`).map((r) => r.variant)
        if (q.variant !== undefined) {
          if (!def.variants.includes(q.variant)) throw bad('variant', `variant must be one of ${def.variants.join(', ')}`)
          variant = q.variant
        } else if (found.length > 1) throw bad('variant', `several ${def.variantKind}s exist in this range (${found.join(', ')}); choose one with ?variant=`)
        else variant = found[0] ?? ''
      } else if (q.variant !== undefined) throw bad('variant', `${metric} has no variants`)

      let points: SeriesPoint[]
      if (res === 'raw') {
        const rows = await tx.$queryRaw<{ t: Date; value: number; value2: number | null; quality: Quality; manual: boolean }[]>`
          SELECT m.measured_at AS t, m.value::float8 AS value, m.value2::float8 AS value2, m.quality, (m.source = 'manual') AS manual FROM health_measurements m
          WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ${metric} AND m.variant = ${variant} AND m.deleted_at IS NULL AND m.measured_at >= ${from} AND m.measured_at <= ${to}
          ORDER BY m.measured_at ASC, m.id ASC LIMIT ${SERIES_LIMITS.rawMaxPoints + 1}`
        if (rows.length > SERIES_LIMITS.rawMaxPoints) throw new AppError('RANGE_TOO_LARGE', `raw resolution returns at most ${SERIES_LIMITS.rawMaxPoints} points; narrow the range or use hour/day.`)
        points = rows.map((r) => ({ t: r.t.toISOString(), avg: Number(r.value), min: Number(r.value), max: Number(r.value), avg2: num(r.value2), sum: null, last: Number(r.value), count: 1, manualCount: r.manual ? 1 : 0, poorCount: r.quality === 'poor' ? 1 : 0, quality: r.quality }))
      } else {
        type R = { t: Date; sample_count: number | null; avg_value: number | null; min_value: number | null; max_value: number | null; avg_value2: number | null; sum_value: number | null; last_value: number | null; manual_count: number | null; poor_count: number | null }
        const rows = res === 'hour'
          ? await tx.$queryRaw<R[]>`
              SELECT g.t, r.sample_count, r.avg_value::float8 AS avg_value, r.min_value::float8 AS min_value, r.max_value::float8 AS max_value, r.avg_value2::float8 AS avg_value2, r.sum_value::float8 AS sum_value, r.last_value::float8 AS last_value, r.manual_count, r.poor_count
              FROM generate_series(date_trunc('hour', ${from}::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', date_trunc('hour', ${to}::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', interval '1 hour') AS g(t)
              LEFT JOIN measurement_rollups_hourly r ON r.subject_user_id = ${subjectId}::uuid AND r.metric = ${metric} AND r.variant = ${variant} AND r.bucket_start = g.t
              ORDER BY g.t`
          : await tx.$queryRaw<R[]>`
              SELECT (g.d::timestamp AT TIME ZONE ${tz}) AS t, r.sample_count, r.avg_value::float8 AS avg_value, r.min_value::float8 AS min_value, r.max_value::float8 AS max_value, r.avg_value2::float8 AS avg_value2, r.sum_value::float8 AS sum_value, r.last_value::float8 AS last_value, r.manual_count, r.poor_count
              FROM generate_series((${from}::timestamptz AT TIME ZONE ${tz})::date, (${to}::timestamptz AT TIME ZONE ${tz})::date, interval '1 day') AS g(d)
              LEFT JOIN measurement_rollups_daily r ON r.subject_user_id = ${subjectId}::uuid AND r.metric = ${metric} AND r.variant = ${variant} AND r.local_date = g.d::date
              ORDER BY g.d`
        // An empty bucket is reported as count 0 with null statistics: never interpolated, never zero.
        points = rows.map((r) => ({ t: r.t.toISOString(), avg: num(r.avg_value), min: num(r.min_value), max: num(r.max_value), avg2: num(r.avg_value2), sum: num(r.sum_value), last: num(r.last_value), count: r.sample_count ?? 0, manualCount: r.manual_count ?? 0, poorCount: r.poor_count ?? 0 }))
      }
      const covered = points.filter((p) => p.count > 0).length
      return {
        memberId: subjectId, metric, variant: variant === '' ? null : variant, resolution: res, from: from.toISOString(), to: to.toISOString(), unit: def.unit, timeZone: tz,
        points, coverage: points.length ? Math.round((covered / points.length) * 1000) / 1000 : 0,
      }
    })
  }
}
