import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { MeasurementsService } from '../health-data'
import { addDays, isValidTimeZone, localDateOf } from '../medications'
import { startOfLocalDay } from '../medications'
import { HABIT_FIELDS, PILLARS, WRITABLE_PILLARS, type LifestyleEntryCreateBody, type LifestyleEntryListQuery, type LifestyleEntryPatchBody, type LifestyleSummaryQuery, type Pillar } from './schemas'

type Kind = 'workout' | 'sleep_diary' | 'meal' | 'diet_habit'
/** Entries per pillar per local day: a bound on abuse, not a clinical limit. */
export const MAX_ENTRIES_PER_DAY = 20

export interface LifestyleEntryView {
  id: string; memberId: string; pillar: Pillar; kind: Kind; localDate: string; occurredAt: string
  /** Always `self_report` in this release: no sensor-derived value exists (Phase 23 is deferred). */
  source: 'self_report'
  steps: number | null; activeMinutes: number | null; workoutType: string | null
  /** Nutrition (Phase 33): labels the person applied. `null` = not reported — never 0. */
  mealType: string | null; foodGroups: string[]; description: string | null; portion: string | null
  vegetableTimes: number | null; fruitTimes: number | null; sugaryDrinkTimes: number | null; saltyFoodTimes: number | null
  sleepMinutes: number | null; bedtime: string | null; wakeTime: string | null; awakenings: number | null
  note: string | null; createdAt: string
}

type SourceLabel = 'self_report' | 'device'
export interface PillarOverview { pillar: Pillar; status: 'available' | 'no_data' | 'not_available'; daysWithData7d: number | null; lastRecordedAt: string | null; sources: SourceLabel[] }
export interface LifestyleOverview { memberId: string; generatedAt: string; pillars: PillarOverview[] }

export interface LifestyleSummary {
  memberId: string; pillar: 'nutrition' | 'activity' | 'sleep'; from: string; to: string; days: number; status: 'available' | 'no_data'
  daysWithData: number; sources: SourceLabel[]
  activity: { totalSteps: number | null; totalActiveMinutes: number | null; workouts: number } | null
  sleep: { nights: number; averageSleepMinutes: number | null; diaryNights: number; averageAwakenings: number | null } | null
  /** Nutrition (Phase 33): counts and sums of what the person reported. `daysReported` ≠ days with a 0: `daysNone` counts explicit "none". */
  nutrition: {
    mealsLogged: number; daysWithMeals: number; byMealType: Record<string, number>; mealsWithGroup: Record<string, number>
    habits: Record<string, { daysReported: number; total: number; daysNone: number }>
  } | null
}

interface ERow {
  id: string; subject: string; pillar: Pillar; kind: Kind; local_date: Date; occurred_at: Date; data: Record<string, unknown>; measurement_ids: string[]; created_at: Date
}
const METRICS: Record<'nutrition' | 'activity' | 'sleep', string[]> = { nutrition: [], activity: ['steps', 'active_minutes'], sleep: ['sleep_duration'] }
const labelOf = (src: string): SourceLabel => (src === 'manual' ? 'self_report' : 'device')

/**
 * Self-reported lifestyle entries (Phase 32, BD-95/BD-96). Numbers (steps, minutes, sleep duration) live ONLY in `health_measurements` — the entry
 * keeps the tag/diary data and the ids of its measurements, and both are written (and deleted) in ONE transaction. Summaries are plain arithmetic
 * on what the person recorded: no score, no threshold, no comparison, no judgement. Only the subject writes; relatives with `lifestyle` read.
 */
@Injectable()
export class LifestyleService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly clock: Clock,
    private readonly consent: ConsentService, private readonly measurements: MeasurementsService,
  ) {}

  private async tzOf(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  private async guardedRead<T>(actorId: string, subjectId: string, ctx: RequestContext, body: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'lifestyle_entry' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const out = await body(tx)
      await this.policy.auditRead(req, decision, ctx, tx)
      return out
    })
  }

  private async views(tx: Tx, rows: ERow[]): Promise<LifestyleEntryView[]> {
    const ids = rows.flatMap((r) => r.measurement_ids)
    const vals = new Map<string, { metric: string; value: number }>()
    if (ids.length > 0) {
      const ms = await tx.$queryRaw<{ id: string; metric: string; value: number }[]>`SELECT public_id::text AS id, metric, value::float8 AS value FROM health_measurements WHERE public_id = ANY (${ids}::uuid[]) AND deleted_at IS NULL`
      for (const m of ms) vals.set(m.id, m)
    }
    return rows.map((r) => {
      const byMetric = (metric: string): number | null => {
        for (const id of r.measurement_ids) { const v = vals.get(id); if (v && v.metric === metric) return v.value }
        return null
      }
      const d = r.data
      const str = (k: string): string | null => (typeof d[k] === 'string' ? (d[k] as string) : null)
      const num = (k: string): number | null => (typeof d[k] === 'number' ? (d[k] as number) : null)
      return {
        id: r.id, memberId: r.subject, pillar: r.pillar, kind: r.kind, localDate: r.local_date.toISOString().slice(0, 10), occurredAt: r.occurred_at.toISOString(), source: 'self_report',
        steps: byMetric('steps'), activeMinutes: byMetric('active_minutes'), workoutType: str('workoutType'),
        mealType: str('mealType'), foodGroups: Array.isArray(d.foodGroups) ? (d.foodGroups as unknown[]).filter((x): x is string => typeof x === 'string') : [], description: str('description'), portion: str('portion'),
        vegetableTimes: num('vegetableTimes'), fruitTimes: num('fruitTimes'), sugaryDrinkTimes: num('sugaryDrinkTimes'), saltyFoodTimes: num('saltyFoodTimes'),
        sleepMinutes: byMetric('sleep_duration'), bedtime: str('bedtime'), wakeTime: str('wakeTime'), awakenings: typeof d.awakenings === 'number' ? d.awakenings : null,
        note: str('note'), createdAt: r.created_at.toISOString(),
      }
    })
  }

  private static readonly SELECT = Prisma.sql`SELECT e.id::text, e.subject_user_id::text AS subject, e.pillar, e.kind, e.local_date, e.occurred_at, e.data, e.measurement_ids::text[] AS measurement_ids, e.created_at FROM lifestyle_entries e`

  /** A meal time is what the person says, within the same window as manual measurements (90 days back, not in the future). */
  private checkInstant(at: Date, now: Date, path: string): void {
    const bad = (m: string) => new AppError('VALIDATION_FAILED', undefined, { errors: [{ path, message: m }] })
    if (at.getTime() > now.getTime() + 5 * 60_000) throw bad('TIMESTAMP_IN_FUTURE')
    if (at.getTime() < now.getTime() - 90 * 86_400_000) throw bad('TIMESTAMP_TOO_OLD')
  }

  private checkDate(date: string, today: string, path: string): void {
    const bad = (m: string) => new AppError('VALIDATION_FAILED', undefined, { errors: [{ path, message: m }] })
    if (date > today) throw bad('TIMESTAMP_IN_FUTURE')
    if (date < addDays(today, -90)) throw bad('TIMESTAMP_TOO_OLD')
  }

  async create(actorId: string, subjectId: string, body: LifestyleEntryCreateBody, idempotencyKey: string, ctx: RequestContext): Promise<LifestyleEntryView> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'lifestyle_entry' }, ctx, tx)
      if (!(await this.consent.hasCurrent(subjectId, 'lifestyle_self_report', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
      const tz = await this.tzOf(tx, subjectId)
      const publicId = randomUUID()
      const now = this.clock.now()
      let occurred: Date
      let kind: Kind
      let localDate: string
      if (body.pillar === 'activity') { occurred = new Date(body.occurredAt); kind = 'workout'; localDate = localDateOf(occurred, tz) }
      else if (body.pillar === 'sleep') { occurred = new Date(body.wakeTime); kind = 'sleep_diary'; localDate = localDateOf(occurred, tz) }
      else if (body.kind === 'meal') { occurred = new Date(body.occurredAt); kind = 'meal'; this.checkInstant(occurred, now, 'occurredAt'); localDate = localDateOf(occurred, tz) }
      else { kind = 'diet_habit'; localDate = body.date; this.checkDate(body.date, localDateOf(now, tz), 'date'); occurred = startOfLocalDay(body.date, tz) }
      const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = ${subjectId}::uuid AND pillar = ${body.pillar} AND local_date = ${localDate}::date AND deleted_at IS NULL`
      if (Number(n?.n ?? 0) >= MAX_ENTRIES_PER_DAY) throw new AppError('LIMIT_REACHED', 'Đã đạt số lần ghi tối đa trong ngày')

      const measurementIds: string[] = []
      const data: Record<string, string | number | string[]> = {}
      if (body.pillar === 'activity') {
        if (body.steps !== undefined) measurementIds.push((await this.measurements.createManualIn(tx, actorId, subjectId, { metric: 'steps', measuredAt: body.occurredAt, value: body.steps }, `${idempotencyKey}#steps`, ctx)).id)
        if (body.activeMinutes !== undefined) measurementIds.push((await this.measurements.createManualIn(tx, actorId, subjectId, { metric: 'active_minutes', measuredAt: body.occurredAt, value: body.activeMinutes }, `${idempotencyKey}#minutes`, ctx)).id)
        if (body.workoutType) data.workoutType = body.workoutType
      } else if (body.pillar === 'sleep') {
        const minutes = Math.round((Date.parse(body.wakeTime) - Date.parse(body.bedtime)) / 60_000) // arithmetic on what the person entered
        measurementIds.push((await this.measurements.createManualIn(tx, actorId, subjectId, { metric: 'sleep_duration', measuredAt: body.wakeTime, value: minutes }, `${idempotencyKey}#sleep`, ctx)).id)
        data.bedtime = new Date(body.bedtime).toISOString()
        data.wakeTime = occurred.toISOString()
        if (body.awakenings !== undefined) data.awakenings = body.awakenings
      } else if (body.kind === 'meal') {
        data.mealType = body.mealType
        data.foodGroups = body.foodGroups ?? []
        if (body.description) data.description = body.description
        if (body.portion) data.portion = body.portion
      } else {
        for (const f of HABIT_FIELDS) if (body[f] !== undefined) data[f] = body[f] as number // 0 is a real answer ("none"); an absent field stays absent
      }
      if ('note' in body && body.note) data.note = body.note

      await tx.$executeRaw`INSERT INTO lifestyle_entries (id, subject_user_id, pillar, kind, local_date, occurred_at, time_zone, data, measurement_ids, created_by)
        VALUES (${publicId}::uuid, ${subjectId}::uuid, ${body.pillar}, ${kind}, ${localDate}::date, ${occurred}, ${tz}, ${JSON.stringify(data)}::jsonb, ${measurementIds}::uuid[], ${actorId}::uuid)`
      await this.audit.record({ action: 'lifestyle.entry.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'lifestyle_entry', resourceId: publicId, scope: 'lifestyle', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: body.pillar, kind, source: 'self_report' } }, tx)
      const [row] = await tx.$queryRaw<ERow[]>`${LifestyleService.SELECT} WHERE e.id = ${publicId}::uuid`
      return (await this.views(tx, [row as ERow]))[0] as LifestyleEntryView
    })
  }

  async list(actorId: string, subjectId: string, q: LifestyleEntryListQuery, ctx: RequestContext): Promise<{ items: LifestyleEntryView[]; page: { nextCursor: string | null } }> {
    return this.guardedRead(actorId, subjectId, ctx, async (tx) => {
      const conds: Prisma.Sql[] = [Prisma.sql`e.subject_user_id = ${subjectId}::uuid`, Prisma.sql`e.deleted_at IS NULL`]
      if (q.pillar) conds.push(Prisma.sql`e.pillar = ${q.pillar}`)
      if (q.from) conds.push(Prisma.sql`e.local_date >= ${q.from}::date`)
      if (q.to) conds.push(Prisma.sql`e.local_date <= ${q.to}::date`)
      if (q.cursor) {
        const c = decodeCursor(q.cursor)
        const [d, ts] = c.sort.split('|')
        if (!d || !ts || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(ts))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
        conds.push(Prisma.sql`(e.local_date, e.created_at, e.id) < (${d}::date, ${ts}::timestamptz, ${c.id}::uuid)`)
      }
      const rows = await tx.$queryRaw<ERow[]>`${LifestyleService.SELECT} WHERE ${Prisma.join(conds, ' AND ')} ORDER BY e.local_date DESC, e.created_at DESC, e.id DESC LIMIT ${q.limit + 1}`
      const page = rows.slice(0, q.limit)
      const last = page[page.length - 1]
      const next = rows.length > q.limit && last ? encodeCursor({ sort: `${last.local_date.toISOString().slice(0, 10)}|${last.created_at.toISOString()}`, id: last.id }) : null
      return { items: await this.views(tx, page), page: { nextCursor: next } }
    })
  }

  async patch(actorId: string, entryId: string, body: LifestyleEntryPatchBody, ctx: RequestContext): Promise<LifestyleEntryView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.ownRow(tx, actorId, entryId, ctx)
      const data = { ...row.data } as Record<string, unknown>
      const set = (k: string, v: unknown): void => { if (v === null) delete data[k]; else if (v !== undefined) data[k] = v }
      const bad = (path: string, message: string): never => { throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path, message }] }) }
      const allowed: Record<string, string[]> = {
        workout: ['workoutType', 'note'], sleep_diary: ['awakenings', 'note'],
        meal: ['occurredAt', 'mealType', 'foodGroups', 'description', 'portion', 'note'], diet_habit: [...HABIT_FIELDS, 'note'],
      }
      for (const k of Object.keys(body)) if (!(allowed[row.kind] as string[]).includes(k)) bad(k, 'Không áp dụng cho loại ghi nhận này')
      set('workoutType', body.workoutType); set('awakenings', body.awakenings); set('note', body.note)
      let occurredSql = this.clock.now(); let localSql: string | null = null; let touchTime = false
      if (row.kind === 'meal') {
        set('mealType', body.mealType); set('foodGroups', body.foodGroups); set('description', body.description); set('portion', body.portion)
        if (!(Array.isArray(data.foodGroups) && data.foodGroups.length > 0) && !data.description) bad('foodGroups', 'Cần nhóm thực phẩm hoặc mô tả')
        if (body.occurredAt !== undefined) {
          occurredSql = new Date(body.occurredAt); this.checkInstant(occurredSql, this.clock.now(), 'occurredAt')
          localSql = localDateOf(occurredSql, row.time_zone); touchTime = true
        }
      }
      if (row.kind === 'diet_habit') {
        for (const h of HABIT_FIELDS) set(h, body[h])
        if (!HABIT_FIELDS.some((h) => typeof data[h] === 'number')) bad('vegetableTimes', 'Cần ít nhất một mục')
      }
      if (touchTime) await tx.$executeRaw`UPDATE lifestyle_entries SET occurred_at = ${occurredSql}, local_date = ${localSql}::date WHERE id = ${entryId}::uuid`
      await tx.$executeRaw`UPDATE lifestyle_entries SET data = ${JSON.stringify(data)}::jsonb, updated_at = ${this.clock.now()} WHERE id = ${entryId}::uuid`
      await this.audit.record({ action: 'lifestyle.entry.updated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'lifestyle_entry', resourceId: entryId, scope: 'lifestyle', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: row.pillar } }, tx)
      const [r] = await tx.$queryRaw<ERow[]>`${LifestyleService.SELECT} WHERE e.id = ${entryId}::uuid`
      return (await this.views(tx, [r as ERow]))[0] as LifestyleEntryView
    })
  }

  async remove(actorId: string, entryId: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.ownRow(tx, actorId, entryId, ctx)
      for (const id of row.measurement_ids) {
        try { await this.measurements.deleteManualIn(tx, actorId, id, ctx) } catch (e) { if (!(e instanceof AppError && e.code === 'NOT_FOUND')) throw e } // already removed elsewhere: nothing left to remove
      }
      await tx.$executeRaw`UPDATE lifestyle_entries SET deleted_at = ${this.clock.now()}, updated_at = ${this.clock.now()} WHERE id = ${entryId}::uuid`
      await this.audit.record({ action: 'lifestyle.entry.deleted', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'lifestyle_entry', resourceId: entryId, scope: 'lifestyle', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: row.pillar } }, tx)
    })
  }

  /** `/lifestyle/entries/{id}`: an id never selects an owner. Somebody else's entry, an unknown id and an unrelated caller are all 404; a relative gets 403/404 from the policy. */
  private async ownRow(tx: Tx, actorId: string, entryId: string, ctx: RequestContext): Promise<ERow & { time_zone: string }> {
    const [r] = await tx.$queryRaw<(ERow & { time_zone: string })[]>`SELECT e.id::text, e.subject_user_id::text AS subject, e.pillar, e.kind, e.local_date, e.occurred_at, e.data, e.measurement_ids::text[] AS measurement_ids, e.created_at, e.time_zone
      FROM lifestyle_entries e WHERE e.id = ${entryId}::uuid AND e.deleted_at IS NULL FOR UPDATE`
    if (!r) throw notFound()
    await this.policy.authorize({ actorId, subjectId: r.subject, action: 'write', resourceType: 'lifestyle_entry', resourceId: entryId }, ctx, tx) // throws unless actor === subject
    if (r.subject !== actorId) throw notFound()
    return r
  }

  /** Per-pillar state for the dashboard. Pillars not released yet say so; a released pillar without data says `no_data`. No score, no colour judgement. */
  async overview(actorId: string, subjectId: string, ctx: RequestContext): Promise<LifestyleOverview> {
    return this.guardedRead(actorId, subjectId, ctx, async (tx) => {
      const tz = await this.tzOf(tx, subjectId)
      const now = this.clock.now()
      const to = localDateOf(now, tz)
      const from = addDays(to, -6)
      const pillars: PillarOverview[] = []
      for (const pillar of PILLARS) {
        if (!(WRITABLE_PILLARS as readonly string[]).includes(pillar)) { pillars.push({ pillar, status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] }); continue }
        const p = pillar as 'nutrition' | 'activity' | 'sleep'
        const rows = await tx.$queryRaw<{ d: Date; at: Date; src: string }[]>`
          SELECT (m.measured_at AT TIME ZONE ${tz})::date AS d, m.measured_at AS at, m.source AS src FROM health_measurements m
           WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ANY (${METRICS[p]}) AND m.deleted_at IS NULL
             AND m.measured_at >= ${from}::date - 1 AND (m.measured_at AT TIME ZONE ${tz})::date BETWEEN ${from}::date AND ${to}::date
          UNION ALL
          SELECT e.local_date, e.occurred_at, 'manual' FROM lifestyle_entries e
           WHERE e.subject_user_id = ${subjectId}::uuid AND e.pillar = ${p} AND e.deleted_at IS NULL AND e.local_date BETWEEN ${from}::date AND ${to}::date`
        const days = new Set(rows.map((r) => r.d.toISOString().slice(0, 10)))
        const last = rows.reduce<Date | null>((a, r) => (a === null || r.at > a ? r.at : a), null)
        const sources = [...new Set(rows.map((r) => labelOf(r.src)))].sort()
        pillars.push({ pillar, status: days.size > 0 ? 'available' : 'no_data', daysWithData7d: days.size, lastRecordedAt: last ? last.toISOString() : null, sources })
      }
      return { memberId: subjectId, generatedAt: now.toISOString(), pillars }
    })
  }

  async summary(actorId: string, subjectId: string, q: LifestyleSummaryQuery, ctx: RequestContext): Promise<LifestyleSummary> {
    return this.guardedRead(actorId, subjectId, ctx, async (tx) => {
      const tz = await this.tzOf(tx, subjectId)
      const to = localDateOf(this.clock.now(), tz)
      const from = addDays(to, -(q.days - 1))
      const rows = await tx.$queryRaw<{ d: Date; metric: string; v: number; src: string }[]>`
        SELECT (m.measured_at AT TIME ZONE ${tz})::date AS d, m.metric, m.value::float8 AS v, m.source AS src FROM health_measurements m
         WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ANY (${METRICS[q.pillar]}) AND m.deleted_at IS NULL
           AND m.measured_at >= ${from}::date - 1 AND (m.measured_at AT TIME ZONE ${tz})::date BETWEEN ${from}::date AND ${to}::date`
      const entries = await tx.$queryRaw<{ kind: string; data: Record<string, unknown>; d: Date }[]>`SELECT e.kind, e.data, e.local_date AS d FROM lifestyle_entries e WHERE e.subject_user_id = ${subjectId}::uuid AND e.pillar = ${q.pillar} AND e.deleted_at IS NULL AND e.local_date BETWEEN ${from}::date AND ${to}::date ORDER BY e.created_at, e.id`
      const ymd = (d: Date): string => d.toISOString().slice(0, 10)
      const days = new Set([...rows.map((r) => ymd(r.d)), ...(q.pillar === 'nutrition' ? entries.map((e) => ymd(e.d)) : [])])
      const sources = [...new Set(rows.map((r) => labelOf(r.src)))].sort()
      const base = { memberId: subjectId, pillar: q.pillar, from, to, days: q.days, daysWithData: days.size, sources }
      if (rows.length === 0 && entries.length === 0) return { ...base, status: 'no_data' as const, activity: null, sleep: null, nutrition: null }
      if (q.pillar === 'nutrition') {
        const meals = entries.filter((e) => e.kind === 'meal')
        const byMealType: Record<string, number> = {}; const mealsWithGroup: Record<string, number> = {}
        for (const m of meals) {
          const t = m.data.mealType; if (typeof t === 'string') byMealType[t] = (byMealType[t] ?? 0) + 1
          const g = m.data.foodGroups; if (Array.isArray(g)) for (const x of g) if (typeof x === 'string') mealsWithGroup[x] = (mealsWithGroup[x] ?? 0) + 1
        }
        // Habit: per day, per field, the LAST value the person reported (entries are ordered by creation). Missing ≠ 0.
        const perDay = new Map<string, Map<string, number>>()
        for (const e of entries.filter((x) => x.kind === 'diet_habit')) {
          const k = ymd(e.d); const f = perDay.get(k) ?? new Map<string, number>(); perDay.set(k, f)
          for (const h of HABIT_FIELDS) { const v = e.data[h]; if (typeof v === 'number') f.set(h, v) }
        }
        const habits: Record<string, { daysReported: number; total: number; daysNone: number }> = {}
        for (const h of HABIT_FIELDS) {
          const vs = [...perDay.values()].map((f) => f.get(h)).filter((v): v is number => typeof v === 'number')
          if (vs.length > 0) habits[h] = { daysReported: vs.length, total: vs.reduce((a, b) => a + b, 0), daysNone: vs.filter((v) => v === 0).length }
        }
        return { ...base, status: 'available' as const, activity: null, sleep: null, nutrition: { mealsLogged: meals.length, daysWithMeals: new Set(meals.map((m) => ymd(m.d))).size, byMealType, mealsWithGroup, habits } }
      }
      if (q.pillar === 'activity') {
        const sum = (m: string): number | null => { const xs = rows.filter((r) => r.metric === m); return xs.length === 0 ? null : xs.reduce((a, r) => a + r.v, 0) }
        return { ...base, status: 'available' as const, activity: { totalSteps: sum('steps'), totalActiveMinutes: sum('active_minutes'), workouts: entries.filter((e) => e.kind === 'workout').length }, sleep: null, nutrition: null }
      }
      const perNight = new Map<string, number>()
      for (const r of rows) { const k = r.d.toISOString().slice(0, 10); perNight.set(k, (perNight.get(k) ?? 0) + r.v) }
      const nights = [...perNight.values()]
      const aw = entries.map((e) => e.data.awakenings).filter((x): x is number => typeof x === 'number')
      return {
        ...base, status: 'available' as const, activity: null, nutrition: null,
        sleep: { nights: nights.length, averageSleepMinutes: nights.length === 0 ? null : Math.round(nights.reduce((a, b) => a + b, 0) / nights.length), diaryNights: aw.length, averageAwakenings: aw.length === 0 ? null : Math.round((aw.reduce((a, b) => a + b, 0) / aw.length) * 10) / 10 },
      }
    })
  }
}
