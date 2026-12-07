import { Injectable } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import type { AdherenceQuery } from './schemas'
import { addDays, isValidTimeZone, localDateOf, startOfLocalDay } from './tz'

export const ADHERENCE_FORMULA = 'taken / (taken + missed). skipped, pending (due but not yet classified) and upcoming doses are excluded from the denominator.'
export const DEFAULT_WINDOW_DAYS = 14
const MAX_RANGE_DAYS = 92

export interface AdherenceView {
  memberId: string; from: string; to: string
  /** Numerator: doses the person confirmed as taken. */
  taken: number
  /** Denominator: `taken + missed` — doses that are past their confirmation window and either confirmed taken or left unconfirmed. */
  scheduled: number
  /** `taken / scheduled`, or `null` when `scheduled` is 0 (there is nothing to compare; never a fabricated 0). No threshold is applied. */
  rate: number | null
  byDay: { date: string; taken: number; scheduled: number }[]
  /** Explanation of the number: what was counted, what was left out and why. */
  skipped: number
  /** `missed`: no confirmation was recorded. It is NOT evidence that the medication was not taken. */
  unconfirmed: number
  /** Past due but inside the confirmation window: not yet classified, so excluded. */
  pending: number
  /** Not yet due: never counted as missed. */
  upcoming: number
  windowDays: number
  timeZone: string
  formula: string
}

interface DayRow { d: Date; taken: number; missed: number; skipped: number; pending: number; upcoming: number }

/**
 * Adherence is DERIVED from `dose_events` at read time (not stored), so a corrected dose changes the figure immediately and every
 * number can be reproduced from the rows behind it. Medications with no schedule (`times: []`, e.g. taken as needed) have no dose events
 * and therefore take no part; discontinued medications keep the doses that fell due before discontinuation and have none after.
 */
@Injectable()
export class AdherenceService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly clock: Clock) {}

  async get(actorId: string, subjectId: string, q: AdherenceQuery, ctx: RequestContext): Promise<AdherenceView> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'medication_adherence' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const now = this.clock.now()
      const user = await tx.user.findUnique({ where: { id: subjectId }, select: { timeZone: true } })
      const tz = user && isValidTimeZone(user.timeZone) ? user.timeZone : 'Asia/Ho_Chi_Minh'

      // Default: the last 14 LOCAL calendar days including today. Explicit from/to are instants; `to` is exclusive.
      const today = localDateOf(now, tz)
      const lo = q.from ? new Date(q.from) : startOfLocalDay(addDays(today, -(DEFAULT_WINDOW_DAYS - 1)), tz)
      const hi = q.to ? new Date(q.to) : startOfLocalDay(addDays(today, 1), tz)
      if (lo >= hi) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'from', message: 'from must be before to' }] })
      if (hi.getTime() - lo.getTime() > MAX_RANGE_DAYS * 86_400_000) throw new AppError('RANGE_TOO_LARGE', `At most ${MAX_RANGE_DAYS} days.`)

      const out = await this.summarize(tx, subjectId, lo, hi, tz, now)
      await this.policy.auditRead({ ...req, resourceId: undefined }, decision, ctx, tx)

      return out
    })
  }

  /**
   * The BD-61 computation, with NO authorization: the caller has already decided that the subject's adherence may be read. Shared with the report builder so
   * a report can never show a different number than the adherence endpoint for the same window.
   */
  async summarize(tx: Tx, subjectId: string, lo: Date, hi: Date, tz: string, now: Date): Promise<AdherenceView> {
    const rows = await tx.$queryRaw<DayRow[]>`
      SELECT d.local_date AS d,
        count(*) FILTER (WHERE d.status = 'taken')::int AS taken,
        count(*) FILTER (WHERE d.status = 'missed')::int AS missed,
        count(*) FILTER (WHERE d.status = 'skipped')::int AS skipped,
        count(*) FILTER (WHERE d.status = 'scheduled' AND d.scheduled_for <= ${now})::int AS pending,
        count(*) FILTER (WHERE d.status = 'scheduled' AND d.scheduled_for > ${now})::int AS upcoming
      FROM dose_events d
      WHERE d.subject_user_id = ${subjectId}::uuid AND d.scheduled_for >= ${lo} AND d.scheduled_for < ${hi}
      GROUP BY d.local_date ORDER BY d.local_date`
    const byDay = rows.map((r) => ({ date: r.d.toISOString().slice(0, 10), taken: r.taken, scheduled: r.taken + r.missed }))
    const taken = rows.reduce((a, r) => a + r.taken, 0)
    const missed = rows.reduce((a, r) => a + r.missed, 0)
    const scheduled = taken + missed
    return {
      memberId: subjectId, from: localDateOf(lo, tz), to: localDateOf(new Date(hi.getTime() - 1), tz),
      taken, scheduled, rate: scheduled === 0 ? null : taken / scheduled, byDay,
      skipped: rows.reduce((a, r) => a + r.skipped, 0), unconfirmed: missed,
      pending: rows.reduce((a, r) => a + r.pending, 0), upcoming: rows.reduce((a, r) => a + r.upcoming, 0),
      windowDays: Math.round((hi.getTime() - lo.getTime()) / 86_400_000), timeZone: tz, formula: ADHERENCE_FORMULA,
    }
  }
}
