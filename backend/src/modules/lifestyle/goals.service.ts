import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { addDays, localDateOf } from '../medications'
import { LifestyleService, resourceOf, scopeOf, type LifestyleSummary } from './lifestyle.service'
import { isSensitivePillar, type LifestyleGoalCreateBody, type LifestyleGoalListQuery, type LifestyleGoalPatchBody, type Pillar } from './schemas'

/** Same bound as BD-68 personal goals: an abuse limit, not a clinical one. */
export const MAX_ACTIVE_LIFESTYLE_GOALS = 20

/**
 * `no_data`: nothing was reported in the period (NOT zero, NOT unmet). `in_progress`/`met`: an `at_least` goal. `within_limit`/`over_limit`: an
 * `at_most` goal the person set for themselves — a comparison with THEIR number, never a verdict. `not_tracked`: achieved/archived goals.
 */
export type GoalState = 'no_data' | 'in_progress' | 'met' | 'within_limit' | 'over_limit' | 'not_tracked'
export interface LifestyleGoalView {
  id: string; memberId: string; pillar: Pillar; measure: string; direction: 'at_least' | 'at_most'; target: number; period: 'day' | 'week'
  status: 'active' | 'achieved' | 'archived'; dueDate: string | null
  /** The current period (local dates, inclusive). A week is "so far": it ends on the last day of the week, the value counts up to today. */
  periodStart: string; periodEnd: string
  progress: { value: number | null; state: GoalState; fraction: number | null; source: 'self_report' }
}
interface GRow { id: string; subject: string; pillar: Pillar; measure: string; direction: 'at_least' | 'at_most'; target: Prisma.Decimal; period: 'day' | 'week'; status: LifestyleGoalView['status']; due: Date | null; tz: string }
const SELECT = Prisma.sql`SELECT g.id::text, g.subject_user_id::text AS subject, g.pillar, g.measure, g.direction, g.target_value AS target, g.period, g.status, g.due_date AS due, g.time_zone AS tz FROM lifestyle_goals g`

const weekStart = (d: string): string => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7))
const pos = (n: number | null | undefined): number | null => (typeof n === 'number' && n > 0 ? n : null)

/** The value of one measure from the shared summary. A count with nothing behind it is `null` (not reported), never 0; a typed 0 (e.g. "no cigarettes") stays 0. */
export function measureValue(measure: string, s: LifestyleSummary): number | null {
  const habit = (k: string): number | null => s.nutrition?.habits[k]?.total ?? null
  switch (measure) {
    case 'steps_total': return s.activity?.totalSteps ?? null
    case 'active_minutes_total': return s.activity?.totalActiveMinutes ?? null
    case 'workouts': return pos(s.activity?.workouts)
    case 'sleep_nights': return pos(s.sleep?.nights)
    case 'sleep_minutes_avg': return s.sleep?.averageSleepMinutes ?? null
    case 'meals': return pos(s.nutrition?.mealsLogged)
    case 'vegetable_times': return habit('vegetableTimes')
    case 'fruit_times': return habit('fruitTimes')
    case 'sugary_drink_times': return habit('sugaryDrinkTimes')
    case 'stress_checkins': return pos(s.stress?.checkins)
    case 'relaxation_minutes': return s.stress?.relaxation.totalMinutes ?? null
    case 'relaxation_sessions': return pos(s.stress?.relaxation.sessions)
    case 'substance_tobacco': case 'substance_vaping': case 'substance_alcohol': case 'substance_passive_smoke': return s.substances?.bySubstance[measure.slice('substance_'.length)]?.total ?? null
    case 'social_contacts': return pos(s.social?.contacts)
    case 'social_minutes': return s.social?.totalMinutes ?? null
    default: return null
  }
}

/**
 * Lifestyle goals (BD-103). The person picks pillar, measure, target and period; nothing is suggested. Progress is computed at read time from the
 * same summary the person sees (so editing or deleting an entry changes it immediately) and is never stored. `achieved` is set by the person, never inferred.
 * Reads follow the pillar's own scope (`lifestyle` / `lifestyle_sensitive`); only the owner writes. Audit and responses carry no free text.
 */
@Injectable()
export class LifestyleGoalsService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly clock: Clock,
    private readonly consent: ConsentService, private readonly lifestyle: LifestyleService,
  ) {}

  private async views(tx: Tx, rows: GRow[]): Promise<LifestyleGoalView[]> {
    const now = this.clock.now()
    const cache = new Map<string, LifestyleSummary>()
    const out: LifestyleGoalView[] = []
    for (const g of rows) {
      const today = localDateOf(now, g.tz)
      const from = g.period === 'day' ? today : weekStart(today)
      const periodEnd = g.period === 'day' ? today : addDays(from, 6)
      let value: number | null = null
      if (g.status === 'active') {
        const key = `${g.subject}|${g.pillar}|${from}|${today}`
        let s = cache.get(key)
        if (!s) { s = await this.lifestyle.summarize(tx, g.subject, g.pillar, from, today, g.period === 'day' ? 1 : 7); cache.set(key, s) }
        value = measureValue(g.measure, s)
      }
      const target = Number(g.target)
      const state: GoalState = g.status !== 'active' ? 'not_tracked' : value === null ? 'no_data'
        : g.direction === 'at_least' ? (value >= target ? 'met' : 'in_progress') : (value <= target ? 'within_limit' : 'over_limit')
      out.push({
        id: g.id, memberId: g.subject, pillar: g.pillar, measure: g.measure, direction: g.direction, target, period: g.period, status: g.status, dueDate: g.due ? g.due.toISOString().slice(0, 10) : null,
        periodStart: from, periodEnd, progress: { value, state, fraction: value !== null && g.direction === 'at_least' ? Math.min(1, Math.round((value / target) * 1000) / 1000) : null, source: 'self_report' },
      })
    }
    return out
  }

  async create(actorId: string, subjectId: string, body: LifestyleGoalCreateBody, ctx: RequestContext): Promise<LifestyleGoalView> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: resourceOf(body.pillar) }, ctx, tx) // only the subject writes (granteeWrite=false)
      if (subjectId !== actorId) throw notFound()
      if (!(await this.consent.hasCurrent(subjectId, 'lifestyle_self_report', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
      const tz = await this.lifestyle.tzOf(tx, subjectId)
      if (body.dueDate && body.dueDate < localDateOf(this.clock.now(), tz)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'dueDate', message: 'The due date is in the past' }] })
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lifestyle_goals:${subjectId}`}))`
      const [n] = await tx.$queryRaw<{ n: bigint; dup: bigint }[]>`SELECT count(*) AS n, count(*) FILTER (WHERE measure = ${body.measure} AND period = ${body.period} AND direction = ${body.direction}) AS dup FROM lifestyle_goals WHERE subject_user_id = ${subjectId}::uuid AND status = 'active'`
      if (Number(n?.dup ?? 0) > 0) throw new AppError('CONFLICT', 'Đã có mục tiêu đang theo dõi giống hệt')
      if (Number(n?.n ?? 0) >= MAX_ACTIVE_LIFESTYLE_GOALS) throw new AppError('LIMIT_REACHED', `At most ${MAX_ACTIVE_LIFESTYLE_GOALS} active goals.`)
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO lifestyle_goals (subject_user_id, pillar, measure, direction, target_value, period, due_date, time_zone)
        VALUES (${subjectId}::uuid, ${body.pillar}, ${body.measure}, ${body.direction}, ${body.target}, ${body.period}, ${body.dueDate ?? null}::date, ${tz}) RETURNING id::text`
      const id = (r as { id: string }).id
      await this.audit.record({ action: 'lifestyle.goal.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: resourceOf(body.pillar), resourceId: id, scope: scopeOf(body.pillar), requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: body.pillar } }, tx)
      const [g] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${id}::uuid`
      return (await this.views(tx, [g as GRow]))[0] as LifestyleGoalView
    })
  }

  /** For reports (caller has ALREADY authorized the pillars' scope): the person's non-archived goals of these pillars, with progress for the CURRENT period. */
  async forPillars(tx: Tx, subjectId: string, pillars: readonly Pillar[]): Promise<LifestyleGoalView[]> {
    const rows = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.subject_user_id = ${subjectId}::uuid AND g.pillar = ANY (${[...pillars]}) AND g.status <> 'archived' ORDER BY g.created_at DESC, g.id DESC LIMIT 100`
    return this.views(tx, rows)
  }

  async list(actorId: string, subjectId: string, q: LifestyleGoalListQuery, ctx: RequestContext): Promise<{ items: LifestyleGoalView[] }> {
    // With a pillar the caller asks for that pillar's own scope (403 without it). Without one, sensitive pillars are included only when ALSO allowed — and are otherwise simply absent.
    return this.lifestyle.guardedRead(actorId, subjectId, ctx, q.pillar ? resourceOf(q.pillar) : 'lifestyle_entry', async (tx, sensitive) => {
      const rows = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.subject_user_id = ${subjectId}::uuid ${q.pillar ? Prisma.sql`AND g.pillar = ${q.pillar}` : Prisma.empty}
        ${q.status ? Prisma.sql`AND g.status = ${q.status}` : Prisma.empty} ORDER BY g.created_at DESC, g.id DESC LIMIT 100`
      return { items: await this.views(tx, rows.filter((r) => sensitive || !isSensitivePillar(r.pillar))) }
    }, !q.pillar)
  }

  async patch(actorId: string, goalId: string, body: LifestyleGoalPatchBody, ctx: RequestContext): Promise<LifestyleGoalView> {
    return this.prisma.$transaction(async (tx) => {
      const [g] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${goalId}::uuid FOR UPDATE OF g`
      if (!g) throw notFound()
      await this.policy.authorize({ actorId, subjectId: g.subject, action: 'write', resourceType: resourceOf(g.pillar), resourceId: goalId }, ctx, tx)
      if (g.subject !== actorId) throw notFound()
      if (g.status === 'archived') throw new AppError('INVALID_STATE_TRANSITION', 'An archived goal cannot change.')
      if (body.status === 'active' && g.status !== 'active') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lifestyle_goals:${g.subject}`}))`
        const [n] = await tx.$queryRaw<{ n: bigint; dup: bigint }[]>`SELECT count(*) AS n, count(*) FILTER (WHERE measure = ${g.measure} AND period = ${g.period} AND direction = ${g.direction}) AS dup FROM lifestyle_goals WHERE subject_user_id = ${g.subject}::uuid AND status = 'active'`
        if (Number(n?.dup ?? 0) > 0) throw new AppError('CONFLICT', 'Đã có mục tiêu đang theo dõi giống hệt')
        if (Number(n?.n ?? 0) >= MAX_ACTIVE_LIFESTYLE_GOALS) throw new AppError('LIMIT_REACHED', `At most ${MAX_ACTIVE_LIFESTYLE_GOALS} active goals.`)
      }
      const due = body.dueDate === undefined ? (g.due ? g.due.toISOString().slice(0, 10) : null) : body.dueDate
      await tx.$executeRaw`UPDATE lifestyle_goals SET target_value = ${body.target ?? Number(g.target)}, status = ${body.status ?? g.status}, due_date = ${due}::date, updated_at = ${this.clock.now()} WHERE id = ${goalId}::uuid`
      await this.audit.record({ action: 'lifestyle.goal.updated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: g.subject, resourceType: resourceOf(g.pillar), resourceId: goalId, scope: scopeOf(g.pillar), requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: g.pillar, ...(body.status ? { status: body.status } : {}) } }, tx)
      const [r] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${goalId}::uuid`
      return (await this.views(tx, [r as GRow]))[0] as LifestyleGoalView
    })
  }
}
