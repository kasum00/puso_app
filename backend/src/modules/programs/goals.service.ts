import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { addDays, isValidTimeZone, localDateOf } from '../medications'
import type { CheckInCreateBody, GoalCreateBody, GoalListQuery, GoalPatchBody, WeeklySummaryQuery } from './schemas'

export interface GoalView {
  id: string; memberId: string; title: string; metric: string | null; target: { value: number; unit: string; period: 'day' | 'week' }; progress: number
  status: 'active' | 'achieved' | 'archived'; dueDate: string | null
}
export interface CheckInView { id: string; goalId: string; value: number; at: string }

interface GRow { id: string; subject: string; title: string; metric: string | null; value: Prisma.Decimal; unit: string; period: 'day' | 'week'; status: GoalView['status']; due: Date | null; tz: string }
const SELECT = Prisma.sql`SELECT g.id::text, g.subject_user_id::text AS subject, g.title, g.metric, g.target_value AS value, g.target_unit AS unit, g.period, g.status, g.due_date AS due, g.time_zone AS tz FROM health_goals g`
const MAX_ACTIVE_GOALS = 20
const BACKDATE_DAYS = 31

/** Monday (ISO week start) of the local date `d`. */
export function weekStartOf(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(d, -((dow + 6) % 7))
}

/**
 * Personal goals (BD-68). Progress comes ONLY from the check-ins the person recorded: sum of the current period's values over the target,
 * capped at 1. Nothing is derived from measurements, no target is suggested (clinical advice would need approved content) and `achieved` is
 * set by the person, never inferred. The period boundary is the goal's own time zone snapshot.
 */
@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly clock: Clock) {}

  private async tzOf(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  /** Sum of check-ins per goal in [from, to] local dates. */
  private async sums(tx: Tx, ids: string[], from: string, to: string): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map()
    const rows = await tx.$queryRaw<{ goal: string; s: Prisma.Decimal }[]>`SELECT goal_id::text AS goal, sum(value) AS s FROM goal_check_ins WHERE goal_id = ANY (${ids}::uuid[]) AND local_date >= ${from}::date AND local_date <= ${to}::date GROUP BY goal_id`
    return new Map(rows.map((r) => [r.goal, Number(r.s)]))
  }

  private async views(tx: Tx, rows: GRow[]): Promise<GoalView[]> {
    const now = this.clock.now()
    const out: GoalView[] = []
    for (const g of rows) {
      const today = localDateOf(now, g.tz)
      const [from, to] = g.period === 'day' ? [today, today] : [weekStartOf(today), addDays(weekStartOf(today), 6)]
      const total = (await this.sums(tx, [g.id], from, to)).get(g.id) ?? 0
      const target = Number(g.value)
      out.push({
        id: g.id, memberId: g.subject, title: g.title, metric: g.metric, target: { value: target, unit: g.unit, period: g.period },
        progress: Math.min(1, Math.round((total / target) * 1000) / 1000), status: g.status, dueDate: g.due ? g.due.toISOString().slice(0, 10) : null,
      })
    }
    return out
  }

  /** For the report builder: the caller has ALREADY authorized the read. Active and achieved goals only; archived ones are left out. */
  async forReport(tx: Tx, subjectId: string): Promise<GoalView[]> {
    const rows = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.subject_user_id = ${subjectId}::uuid AND g.status IN ('active', 'achieved') ORDER BY g.created_at DESC, g.id DESC LIMIT 50`
    return this.views(tx, rows)
  }

  async create(actorId: string, subjectId: string, body: GoalCreateBody, ctx: RequestContext): Promise<GoalView> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'goal' }, ctx, tx)
      const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_goals WHERE subject_user_id = ${subjectId}::uuid AND status = 'active'`
      if (Number(n?.n ?? 0) >= MAX_ACTIVE_GOALS) throw new AppError('LIMIT_REACHED', `At most ${MAX_ACTIVE_GOALS} active goals.`)
      const tz = await this.tzOf(tx, subjectId)
      if (body.dueDate && body.dueDate < localDateOf(this.clock.now(), tz)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'dueDate', message: 'The due date is in the past' }] })
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO health_goals (subject_user_id, title, metric, target_value, target_unit, period, due_date, time_zone)
        VALUES (${subjectId}::uuid, ${body.title}, ${body.metric ?? null}, ${body.target.value}, ${body.target.unit}, ${body.target.period ?? 'day'}, ${body.dueDate ?? null}::date, ${tz}) RETURNING id::text`
      const id = (r as { id: string }).id
      await this.audit.record({ action: 'goal.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'goal', resourceId: id, scope: 'summary', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      const [g] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${id}::uuid`
      return (await this.views(tx, [g as GRow]))[0] as GoalView
    })
  }

  async list(actorId: string, subjectId: string, q: GoalListQuery, ctx: RequestContext): Promise<{ items: GoalView[] }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'goal' } as const
      const d = await this.policy.authorize(req, ctx, tx)
      const rows = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.subject_user_id = ${subjectId}::uuid ${q.status ? Prisma.sql`AND g.status = ${q.status}` : Prisma.empty} ORDER BY g.created_at DESC, g.id DESC LIMIT 100`
      await this.policy.auditRead(req, d, ctx, tx)
      return { items: await this.views(tx, rows) }
    })
  }

  private async lockOwn(tx: Tx, actorId: string, goalId: string, ctx: RequestContext): Promise<GRow> {
    const [g] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${goalId}::uuid FOR UPDATE OF g`
    if (!g) throw notFound()
    await this.policy.authorize({ actorId, subjectId: g.subject, action: 'write', resourceType: 'goal', resourceId: goalId }, ctx, tx)
    return g
  }

  async patch(actorId: string, goalId: string, body: GoalPatchBody, ctx: RequestContext): Promise<GoalView> {
    return this.prisma.$transaction(async (tx) => {
      const g = await this.lockOwn(tx, actorId, goalId, ctx)
      if (g.status === 'archived') throw new AppError('INVALID_STATE_TRANSITION', 'An archived goal cannot change.')
      if (body.status === 'active' && g.status !== 'active') {
        const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_goals WHERE subject_user_id = ${g.subject}::uuid AND status = 'active'`
        if (Number(n?.n ?? 0) >= MAX_ACTIVE_GOALS) throw new AppError('LIMIT_REACHED', `At most ${MAX_ACTIVE_GOALS} active goals.`)
      }
      await tx.$executeRaw`
        UPDATE health_goals SET title = ${body.title ?? g.title}, status = ${body.status ?? g.status},
          due_date = ${body.dueDate === undefined ? (g.due ? g.due.toISOString().slice(0, 10) : null) : body.dueDate}::date, updated_at = ${this.clock.now()} WHERE id = ${goalId}::uuid`
      await this.audit.record({ action: 'goal.updated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: g.subject, resourceType: 'goal', resourceId: goalId, scope: 'summary', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { status: body.status ?? null } }, tx)
      const [r] = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.id = ${goalId}::uuid`
      return (await this.views(tx, [r as GRow]))[0] as GoalView
    })
  }

  async checkIn(actorId: string, goalId: string, body: CheckInCreateBody, ctx: RequestContext): Promise<CheckInView> {
    return this.prisma.$transaction(async (tx) => {
      const g = await this.lockOwn(tx, actorId, goalId, ctx)
      if (g.status !== 'active') throw new AppError('INVALID_STATE_TRANSITION', 'Only an active goal takes check-ins.')
      const now = this.clock.now()
      const at = body.at ? new Date(body.at) : now
      if (at.getTime() > now.getTime() + 5 * 60_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'at', message: 'A check-in cannot be in the future' }] })
      if (at.getTime() < now.getTime() - BACKDATE_DAYS * 86_400_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'at', message: `At most ${BACKDATE_DAYS} days back` }] })
      const [r] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO goal_check_ins (goal_id, value, at, local_date) VALUES (${goalId}::uuid, ${body.value}, ${at}, ${localDateOf(at, g.tz)}::date) RETURNING id::text`
      await this.audit.record({ action: 'goal.checkin.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: g.subject, resourceType: 'goal', resourceId: goalId, scope: 'summary', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return { id: (r as { id: string }).id, goalId, value: body.value, at: at.toISOString() }
    })
  }

  /** Per-goal progress over one local week (Mon–Sun): a daily goal is measured against 7× its daily target, a weekly one against its target. */
  async weeklySummary(actorId: string, subjectId: string, q: WeeklySummaryQuery, ctx: RequestContext): Promise<{ memberId: string; weekStart: string; goals: { goalId: string; title: string; progress: number }[] }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'goal' } as const
      const d = await this.policy.authorize(req, ctx, tx)
      const tz = await this.tzOf(tx, subjectId)
      const weekStart = q.weekStart ?? weekStartOf(localDateOf(this.clock.now(), tz))
      if (weekStartOf(weekStart) !== weekStart) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'weekStart', message: 'weekStart must be a Monday' }] })
      const rows = await tx.$queryRaw<GRow[]>`${SELECT} WHERE g.subject_user_id = ${subjectId}::uuid AND g.status IN ('active', 'achieved') ORDER BY g.created_at, g.id LIMIT 100`
      const sums = await this.sums(tx, rows.map((r) => r.id), weekStart, addDays(weekStart, 6))
      await this.policy.auditRead(req, d, ctx, tx)
      return {
        memberId: subjectId, weekStart,
        goals: rows.map((g) => ({ goalId: g.id, title: g.title, progress: Math.min(1, Math.round((((sums.get(g.id) ?? 0) / (Number(g.value) * (g.period === 'day' ? 7 : 1)))) * 1000) / 1000) })),
      }
    })
  }
}
