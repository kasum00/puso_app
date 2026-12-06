import type { PrismaService, Tx } from '../../infra/prisma/prisma.service'
import type { ValueKind } from './metrics'

/**
 * Rollups are DERIVED data: every bucket is recomputed from the raw measurements of that bucket
 * (delete + insert from the source of truth), never incremented. That is what makes retries, late
 * data, corrections and deletions safe: running the same recompute twice, or concurrently, yields the
 * same rows, and nothing is ever counted twice (BD-47).
 *
 * Rules (HEALTH_DATA_ARCHITECTURE §5, BD-47):
 *  - Only non-deleted rows count. Statistics (min/max/avg/sum/last) use rows whose quality is not
 *    'poor' ("used"); poor rows are counted in sample_count/poor_count and never averaged.
 *  - A bucket with no rows has NO row: a gap is never turned into zero.
 *  - hourly buckets are UTC hours (instant and interval_sum metrics; sessions have none);
 *    daily buckets are the subject's LOCAL days in `users.time_zone` (DST-safe via AT TIME ZONE).
 *  - interval_sum is attributed to the interval START; session (sleep) to the day the session ENDS.
 */
export const REBUILD_MAX_SPAN_DAYS = 120

const HOUR = 3_600_000
const floorHour = (d: Date) => new Date(Math.floor(d.getTime() / HOUR) * HOUR)

export async function recomputeRollups(tx: Tx, p: { subjectId: string; metric: string; kind: ValueKind; timeZone: string; from: Date; to: Date }): Promise<void> {
  const { subjectId, metric, kind, timeZone: tz } = p
  const isSession = kind === 'session'
  // One writer per (subject, metric) at a time. The raw rows were written before this call, so whichever
  // transaction takes the lock second sees the first one's committed rows and recomputes from truth.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`rollup:${subjectId}:${metric}`}, 0))`

  if (!isSession) {
    const h1 = floorHour(p.from)
    const h2 = new Date(floorHour(p.to).getTime() + HOUR)
    await tx.$executeRaw`DELETE FROM measurement_rollups_hourly WHERE subject_user_id = ${subjectId}::uuid AND metric = ${metric} AND bucket_start >= ${h1} AND bucket_start < ${h2}`
    await tx.$executeRaw`
      INSERT INTO measurement_rollups_hourly (subject_user_id, metric, variant, bucket_start, sample_count, used_count,
        min_value, max_value, avg_value, sum_value, last_value, min_value2, max_value2, avg_value2, last_value2, manual_count, poor_count)
      SELECT m.subject_user_id, m.metric, m.variant, date_trunc('hour', m.measured_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
        count(*)::int, (count(*) FILTER (WHERE m.quality <> 'poor'))::int,
        min(m.value) FILTER (WHERE m.quality <> 'poor'), max(m.value) FILTER (WHERE m.quality <> 'poor'),
        round(avg(m.value) FILTER (WHERE m.quality <> 'poor'), 3), sum(m.value) FILTER (WHERE m.quality <> 'poor'),
        (array_agg(m.value ORDER BY m.measured_at DESC, m.id DESC) FILTER (WHERE m.quality <> 'poor'))[1],
        min(m.value2) FILTER (WHERE m.quality <> 'poor'), max(m.value2) FILTER (WHERE m.quality <> 'poor'),
        round(avg(m.value2) FILTER (WHERE m.quality <> 'poor'), 3),
        (array_agg(m.value2 ORDER BY m.measured_at DESC, m.id DESC) FILTER (WHERE m.quality <> 'poor'))[1],
        (count(*) FILTER (WHERE m.source = 'manual'))::int, (count(*) FILTER (WHERE m.quality = 'poor'))::int
      FROM health_measurements m
      WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ${metric} AND m.deleted_at IS NULL
        AND m.measured_at >= ${h1} AND m.measured_at < ${h2}
      GROUP BY m.subject_user_id, m.metric, m.variant, date_trunc('hour', m.measured_at AT TIME ZONE 'UTC')`
  }

  // Local-day window covering [from, to] in the subject's zone.
  const [win] = await tx.$queryRaw<{ d1: string; d2: string }[]>`SELECT to_char((${p.from}::timestamptz AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS d1, to_char((${p.to}::timestamptz AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS d2`
  if (!win) throw new Error('day window not computed')
  const d1 = win.d1
  const d2 = win.d2
  await tx.$executeRaw`DELETE FROM measurement_rollups_daily WHERE subject_user_id = ${subjectId}::uuid AND metric = ${metric} AND local_date BETWEEN ${d1}::date AND ${d2}::date`
  await tx.$executeRaw`
    WITH src AS (
      SELECT m.*, (CASE WHEN ${isSession} THEN COALESCE(m.measured_until, m.measured_at) ELSE m.measured_at END AT TIME ZONE ${tz})::date AS d
      FROM health_measurements m
      WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ${metric} AND m.deleted_at IS NULL
        -- widened by a day each side so a session that started the day before is still found; the exact filter is on d below
        AND m.measured_at >= (${d1}::date - 2)::timestamp AT TIME ZONE ${tz} AND m.measured_at < (${d2}::date + 3)::timestamp AT TIME ZONE ${tz}
    )
    INSERT INTO measurement_rollups_daily (subject_user_id, metric, variant, bucket_start, local_date, time_zone, sample_count, used_count,
      min_value, max_value, avg_value, sum_value, last_value, min_value2, max_value2, avg_value2, last_value2, manual_count, poor_count)
    SELECT s.subject_user_id, s.metric, s.variant, s.d::timestamp AT TIME ZONE ${tz}, s.d, ${tz},
      count(*)::int, (count(*) FILTER (WHERE s.quality <> 'poor'))::int,
      min(s.value) FILTER (WHERE s.quality <> 'poor'), max(s.value) FILTER (WHERE s.quality <> 'poor'),
      round(avg(s.value) FILTER (WHERE s.quality <> 'poor'), 3), sum(s.value) FILTER (WHERE s.quality <> 'poor'),
      (array_agg(s.value ORDER BY s.measured_at DESC, s.id DESC) FILTER (WHERE s.quality <> 'poor'))[1],
      min(s.value2) FILTER (WHERE s.quality <> 'poor'), max(s.value2) FILTER (WHERE s.quality <> 'poor'),
      round(avg(s.value2) FILTER (WHERE s.quality <> 'poor'), 3),
      (array_agg(s.value2 ORDER BY s.measured_at DESC, s.id DESC) FILTER (WHERE s.quality <> 'poor'))[1],
      (count(*) FILTER (WHERE s.source = 'manual'))::int, (count(*) FILTER (WHERE s.quality = 'poor'))::int
    FROM src s
    WHERE s.d BETWEEN ${d1}::date AND ${d2}::date
    GROUP BY s.subject_user_id, s.metric, s.variant, s.d`
}

/** Instant a measurement is attributed to for rollup purposes (see rules above). */
export const attributionTime = (kind: ValueKind, measuredAt: Date, measuredUntil: Date | null): Date => (kind === 'session' && measuredUntil ? measuredUntil : measuredAt)

/**
 * Worker/repair entry point: recompute a bounded range from the source of truth. Idempotent, so an event
 * delivered twice (at-least-once outbox) or retried after a failure is harmless.
 */
export async function rebuildRollups(prisma: PrismaService, p: { subjectId: string; metric: string; from: Date; to: Date }): Promise<{ recomputed: boolean }> {
  if (p.to.getTime() < p.from.getTime() || p.to.getTime() - p.from.getTime() > REBUILD_MAX_SPAN_DAYS * 86_400_000) throw new Error('rollup rebuild range out of bounds')
  return prisma.$transaction(async (tx) => {
    const def = await tx.metricDefinition.findUnique({ where: { code: p.metric }, select: { valueKind: true } })
    const user = await tx.user.findUnique({ where: { id: p.subjectId }, select: { timeZone: true } })
    if (!def || !user) return { recomputed: false } // metric unknown or the account no longer exists: nothing to derive
    await recomputeRollups(tx, { subjectId: p.subjectId, metric: p.metric, kind: def.valueKind as ValueKind, timeZone: user.timeZone, from: p.from, to: p.to })
    return { recomputed: true }
  }, { timeout: 30_000 })
}
