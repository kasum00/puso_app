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
import { HABIT_FIELDS, PILLARS, SUBSTANCES, WRITABLE_PILLARS, isSensitivePillar, type LifestyleEntryCreateBody, type LifestyleEntryListQuery, type LifestyleEntryPatchBody, type LifestyleSummaryQuery, type Pillar } from './schemas'

type Kind = 'workout' | 'sleep_diary' | 'meal' | 'diet_habit' | 'stress_checkin' | 'relaxation' | 'substance_log' | 'social_contact'
type Resource = 'lifestyle_entry' | 'lifestyle_sensitive_entry'
export const resourceOf = (pillar: string): Resource => (isSensitivePillar(pillar) ? 'lifestyle_sensitive_entry' : 'lifestyle_entry')
export const scopeOf = (pillar: string): 'lifestyle' | 'lifestyle_sensitive' => (isSensitivePillar(pillar) ? 'lifestyle_sensitive' : 'lifestyle')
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
  /** Stress / substances (Phase 34, sensitive): what the person typed. `null` = not reported; 0 only when the person reported 0. */
  stressLevel: number | null; mood: number | null; triggers: string[]; relaxationType: string | null; relaxationMinutes: number | null; substance: string | null; substanceCount: number | null
  /** Social (Phase 35, sensitive): labels and numbers the person typed. Never inferred from messages, contacts or location. */
  socialType: string | null; socialWith: string | null; socialMinutes: number | null; supportLevel: number | null
  sleepMinutes: number | null; bedtime: string | null; wakeTime: string | null; awakenings: number | null
  note: string | null; createdAt: string
}

type SourceLabel = 'self_report' | 'device'
export interface PillarOverview { pillar: Pillar; status: 'available' | 'no_data' | 'not_available'; daysWithData7d: number | null; lastRecordedAt: string | null; sources: SourceLabel[] }
export interface LifestyleOverview { memberId: string; generatedAt: string; pillars: PillarOverview[] }

export interface LifestyleSummary {
  memberId: string; pillar: 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social'; from: string; to: string; days: number; status: 'available' | 'no_data'
  daysWithData: number; sources: SourceLabel[]
  activity: { totalSteps: number | null; totalActiveMinutes: number | null; workouts: number } | null
  sleep: { nights: number; averageSleepMinutes: number | null; diaryNights: number; averageAwakenings: number | null } | null
  /** Nutrition (Phase 33): counts and sums of what the person reported. `daysReported` ≠ days with a 0: `daysNone` counts explicit "none". */
  nutrition: {
    mealsLogged: number; daysWithMeals: number; byMealType: Record<string, number>; mealsWithGroup: Record<string, number>
    habits: Record<string, { daysReported: number; total: number; daysNone: number }>
  } | null
  /** Phase 34 (sensitive): counts, sums and plain averages of the labels/numbers the person typed. No score, no category, no comparison. */
  stress: {
    checkins: number; daysWithCheckins: number; stressLevel: { reports: number; average: number | null }; mood: { reports: number; average: number | null }
    triggerCounts: Record<string, number>; relaxation: { sessions: number; minutesReported: number; totalMinutes: number | null; byType: Record<string, number> }
  } | null
  substances: { entries: number; bySubstance: Record<string, { daysReported: number; total: number; daysNone: number }> } | null
  /** Phase 35 (sensitive): counts, sums and a plain average of what the person logged. No isolation/loneliness score, no comparison. */
  social: { contacts: number; daysWithContact: number; byType: Record<string, number>; byWith: Record<string, number>; minutesReported: number; totalMinutes: number | null; support: { reports: number; average: number | null } } | null
}

interface ERow {
  id: string; subject: string; pillar: Pillar; kind: Kind; local_date: Date; occurred_at: Date; data: Record<string, unknown>; measurement_ids: string[]; created_at: Date
}
const METRICS: Record<'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social', string[]> = { nutrition: [], stress: [], substances: [], social: [], activity: ['steps', 'active_minutes'], sleep: ['sleep_duration'] }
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

  async tzOf(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  /**
   * `resource` = what the CALLER asked for. Mixed reads (overview, list without a pillar) authorize the ordinary resource and then decide — without
   * throwing — whether the sensitive pillars may be included: `lifestyle` alone never opens them and never reveals that they exist (BD-95).
   */
  async guardedRead<T>(actorId: string, subjectId: string, ctx: RequestContext, resource: Resource, body: (tx: Tx, sensitive: boolean) => Promise<T>, mixed = false): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: resource } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      let sensitive = resource === 'lifestyle_sensitive_entry'
      let extra: Extract<Awaited<ReturnType<AccessPolicy['decide']>>, { effect: 'allow' }> | null = null
      if (mixed) {
        const sreq = { actorId, subjectId, action: 'read', resourceType: 'lifestyle_sensitive_entry' } as const
        const d = await this.policy.decide(sreq, tx)
        if (d.effect === 'allow') { sensitive = true; extra = d }
      }
      const out = await body(tx, sensitive)
      await this.policy.auditRead(req, decision, ctx, tx)
      if (extra) await this.policy.auditRead({ actorId, subjectId, action: 'read', resourceType: 'lifestyle_sensitive_entry' }, extra, ctx, tx)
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
        stressLevel: num('stressLevel'), mood: num('mood'), triggers: Array.isArray(d.triggers) ? (d.triggers as unknown[]).filter((x): x is string => typeof x === 'string') : [], relaxationType: str('relaxationType'), relaxationMinutes: num('relaxationMinutes'), substance: str('substance'), substanceCount: num('substanceCount'),
        socialType: str('socialType'), socialWith: str('socialWith'), socialMinutes: num('socialMinutes'), supportLevel: num('supportLevel'),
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
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: resourceOf(body.pillar) }, ctx, tx)
      if (!(await this.consent.hasCurrent(subjectId, 'lifestyle_self_report', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
      const tz = await this.tzOf(tx, subjectId)
      const publicId = randomUUID()
      const now = this.clock.now()
      let occurred: Date
      let kind: Kind
      let localDate: string
      if (body.pillar === 'activity') { occurred = new Date(body.occurredAt); kind = 'workout'; localDate = localDateOf(occurred, tz) }
      else if (body.pillar === 'sleep') { occurred = new Date(body.wakeTime); kind = 'sleep_diary'; localDate = localDateOf(occurred, tz) }
      else if (body.kind === 'meal' || body.kind === 'stress_checkin' || body.kind === 'relaxation' || body.kind === 'social_contact') { occurred = new Date(body.occurredAt); kind = body.kind; this.checkInstant(occurred, now, 'occurredAt'); localDate = localDateOf(occurred, tz) }
      else { kind = body.kind; localDate = body.date; this.checkDate(body.date, localDateOf(now, tz), 'date'); occurred = startOfLocalDay(body.date, tz) }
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
      } else if (body.kind === 'diet_habit') {
        for (const f of HABIT_FIELDS) if (body[f] !== undefined) data[f] = body[f] as number // 0 is a real answer ("none"); an absent field stays absent
      } else if (body.kind === 'stress_checkin') {
        if (body.stressLevel !== undefined) data.stressLevel = body.stressLevel
        if (body.mood !== undefined) data.mood = body.mood
        if (body.triggers && body.triggers.length > 0) data.triggers = body.triggers
      } else if (body.kind === 'relaxation') {
        data.relaxationType = body.relaxationType
        if (body.relaxationMinutes !== undefined) data.relaxationMinutes = body.relaxationMinutes
      } else if (body.kind === 'social_contact') {
        data.socialType = body.socialType
        if (body.socialWith) data.socialWith = body.socialWith
        if (body.socialMinutes !== undefined) data.socialMinutes = body.socialMinutes
        if (body.supportLevel !== undefined) data.supportLevel = body.supportLevel
      } else {
        data.substance = body.substance
        data.substanceCount = body.substanceCount // 0 is an explicit "none"
      }
      if ('note' in body && body.note) data.note = body.note

      await tx.$executeRaw`INSERT INTO lifestyle_entries (id, subject_user_id, pillar, kind, local_date, occurred_at, time_zone, data, measurement_ids, created_by)
        VALUES (${publicId}::uuid, ${subjectId}::uuid, ${body.pillar}, ${kind}, ${localDate}::date, ${occurred}, ${tz}, ${JSON.stringify(data)}::jsonb, ${measurementIds}::uuid[], ${actorId}::uuid)`
      await this.audit.record({ action: 'lifestyle.entry.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: resourceOf(body.pillar), resourceId: publicId, scope: scopeOf(body.pillar), requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: body.pillar, kind, source: 'self_report' } }, tx)
      const [row] = await tx.$queryRaw<ERow[]>`${LifestyleService.SELECT} WHERE e.id = ${publicId}::uuid`
      return (await this.views(tx, [row as ERow]))[0] as LifestyleEntryView
    })
  }

  async list(actorId: string, subjectId: string, q: LifestyleEntryListQuery, ctx: RequestContext): Promise<{ items: LifestyleEntryView[]; page: { nextCursor: string | null } }> {
    return this.guardedRead(actorId, subjectId, ctx, q.pillar ? resourceOf(q.pillar) : 'lifestyle_entry', async (tx, sensitive) => {
      const conds: Prisma.Sql[] = [Prisma.sql`e.subject_user_id = ${subjectId}::uuid`, Prisma.sql`e.deleted_at IS NULL`]
      if (q.pillar) conds.push(Prisma.sql`e.pillar = ${q.pillar}`)
      else if (!sensitive) conds.push(Prisma.sql`e.pillar NOT IN ('stress', 'substances', 'social')`)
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
    }, !q.pillar)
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
        stress_checkin: ['occurredAt', 'stressLevel', 'mood', 'triggers', 'note'], relaxation: ['occurredAt', 'relaxationType', 'relaxationMinutes', 'note'], substance_log: ['substance', 'substanceCount', 'note'], social_contact: ['occurredAt', 'socialType', 'socialWith', 'socialMinutes', 'supportLevel', 'note'],
      }
      for (const k of Object.keys(body)) if (!(allowed[row.kind] as string[]).includes(k)) bad(k, 'Không áp dụng cho loại ghi nhận này')
      set('workoutType', body.workoutType); set('awakenings', body.awakenings); set('note', body.note)
      let occurredSql = this.clock.now(); let localSql: string | null = null; let touchTime = false
      if (row.kind === 'meal') {
        set('mealType', body.mealType); set('foodGroups', body.foodGroups); set('description', body.description); set('portion', body.portion)
        if (!(Array.isArray(data.foodGroups) && data.foodGroups.length > 0) && !data.description) bad('foodGroups', 'Cần nhóm thực phẩm hoặc mô tả')
      }
      if (body.occurredAt !== undefined && (row.kind === 'meal' || row.kind === 'stress_checkin' || row.kind === 'relaxation' || row.kind === 'social_contact')) {
        occurredSql = new Date(body.occurredAt); this.checkInstant(occurredSql, this.clock.now(), 'occurredAt')
        localSql = localDateOf(occurredSql, row.time_zone); touchTime = true
      }
      if (row.kind === 'stress_checkin') {
        set('stressLevel', body.stressLevel); set('mood', body.mood)
        if (body.triggers !== undefined) { if (body.triggers.length === 0) delete data.triggers; else data.triggers = body.triggers }
        if (typeof data.stressLevel !== 'number' && typeof data.mood !== 'number' && !(Array.isArray(data.triggers) && data.triggers.length > 0)) bad('stressLevel', 'Cần mức căng thẳng, tâm trạng hoặc tác nhân')
      }
      if (row.kind === 'relaxation') { set('relaxationType', body.relaxationType); set('relaxationMinutes', body.relaxationMinutes) }
      if (row.kind === 'substance_log') { set('substance', body.substance); set('substanceCount', body.substanceCount) }
      if (row.kind === 'social_contact') { set('socialType', body.socialType); set('socialWith', body.socialWith); set('socialMinutes', body.socialMinutes); set('supportLevel', body.supportLevel) }
      if (row.kind === 'diet_habit') {
        for (const h of HABIT_FIELDS) set(h, body[h])
        if (!HABIT_FIELDS.some((h) => typeof data[h] === 'number')) bad('vegetableTimes', 'Cần ít nhất một mục')
      }
      if (touchTime) await tx.$executeRaw`UPDATE lifestyle_entries SET occurred_at = ${occurredSql}, local_date = ${localSql}::date WHERE id = ${entryId}::uuid`
      await tx.$executeRaw`UPDATE lifestyle_entries SET data = ${JSON.stringify(data)}::jsonb, updated_at = ${this.clock.now()} WHERE id = ${entryId}::uuid`
      await this.audit.record({ action: 'lifestyle.entry.updated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: resourceOf(row.pillar), resourceId: entryId, scope: scopeOf(row.pillar), requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: row.pillar } }, tx)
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
      await this.audit.record({ action: 'lifestyle.entry.deleted', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: resourceOf(row.pillar), resourceId: entryId, scope: scopeOf(row.pillar), requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { pillar: row.pillar } }, tx)
    })
  }

  /** `/lifestyle/entries/{id}`: an id never selects an owner. Somebody else's entry, an unknown id and an unrelated caller are all 404; a relative gets 403/404 from the policy. */
  private async ownRow(tx: Tx, actorId: string, entryId: string, ctx: RequestContext): Promise<ERow & { time_zone: string }> {
    const [r] = await tx.$queryRaw<(ERow & { time_zone: string })[]>`SELECT e.id::text, e.subject_user_id::text AS subject, e.pillar, e.kind, e.local_date, e.occurred_at, e.data, e.measurement_ids::text[] AS measurement_ids, e.created_at, e.time_zone
      FROM lifestyle_entries e WHERE e.id = ${entryId}::uuid AND e.deleted_at IS NULL FOR UPDATE`
    if (!r) throw notFound()
    await this.policy.authorize({ actorId, subjectId: r.subject, action: 'write', resourceType: resourceOf(r.pillar), resourceId: entryId }, ctx, tx) // throws unless actor === subject
    if (r.subject !== actorId) throw notFound()
    return r
  }

  /** Per-pillar state for the dashboard. Pillars not released yet say so; a released pillar without data says `no_data`. No score, no colour judgement. */
  async overview(actorId: string, subjectId: string, ctx: RequestContext): Promise<LifestyleOverview> {
    return this.guardedRead(actorId, subjectId, ctx, 'lifestyle_entry', async (tx, sensitive) => {
      const tz = await this.tzOf(tx, subjectId)
      const now = this.clock.now()
      const to = localDateOf(now, tz)
      const from = addDays(to, -6)
      const pillars: PillarOverview[] = []
      for (const pillar of PILLARS) {
        // A viewer without `lifestyle_sensitive` sees these pillars exactly as unreleased ones: no counts, no dates — nothing that says data exists.
        if (!(WRITABLE_PILLARS as readonly string[]).includes(pillar) || (isSensitivePillar(pillar) && !sensitive)) { pillars.push({ pillar, status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] }); continue }
        const p = pillar as 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social'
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
    }, true)
  }

  async summary(actorId: string, subjectId: string, q: LifestyleSummaryQuery, ctx: RequestContext): Promise<LifestyleSummary> {
    return this.guardedRead(actorId, subjectId, ctx, resourceOf(q.pillar), async (tx) => {
      const tz = await this.tzOf(tx, subjectId)
      const to = localDateOf(this.clock.now(), tz)
      return this.summarize(tx, subjectId, q.pillar, addDays(to, -(q.days - 1)), to, q.days)
    })
  }

  /** Plain arithmetic over [from, to] local dates. Callers authorize FIRST; goals reuse it so a goal and the summary can never disagree. */
  async summarize(tx: Tx, subjectId: string, pillar: Pillar, from: string, to: string, windowDays: number): Promise<LifestyleSummary> {
    const tz = await this.tzOf(tx, subjectId)
    const rows = await tx.$queryRaw<{ d: Date; metric: string; v: number; src: string }[]>`
      SELECT (m.measured_at AT TIME ZONE ${tz})::date AS d, m.metric, m.value::float8 AS v, m.source AS src FROM health_measurements m
       WHERE m.subject_user_id = ${subjectId}::uuid AND m.metric = ANY (${METRICS[pillar]}) AND m.deleted_at IS NULL
         AND m.measured_at >= ${from}::date - 1 AND (m.measured_at AT TIME ZONE ${tz})::date BETWEEN ${from}::date AND ${to}::date`
    const entries = await tx.$queryRaw<{ kind: string; data: Record<string, unknown>; d: Date }[]>`SELECT e.kind, e.data, e.local_date AS d FROM lifestyle_entries e WHERE e.subject_user_id = ${subjectId}::uuid AND e.pillar = ${pillar} AND e.deleted_at IS NULL AND e.local_date BETWEEN ${from}::date AND ${to}::date ORDER BY e.created_at, e.id`
    const ymd = (d: Date): string => d.toISOString().slice(0, 10)
    const entryPillar = pillar === 'nutrition' || pillar === 'stress' || pillar === 'substances' || pillar === 'social'
    const days = new Set([...rows.map((r) => ymd(r.d)), ...(entryPillar ? entries.map((e) => ymd(e.d)) : [])])
    const sources = [...new Set(rows.map((r) => labelOf(r.src)))].sort()
    const base = { memberId: subjectId, pillar, from, to, days: windowDays, daysWithData: days.size, sources }
    const none = { activity: null, sleep: null, nutrition: null, stress: null, substances: null, social: null }
    if (rows.length === 0 && entries.length === 0) return { ...base, ...none, status: 'no_data' as const }
    const avg = (xs: number[]): number | null => (xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10)
    const nums = (k: string, kind?: string): number[] => entries.filter((e) => !kind || e.kind === kind).map((e) => e.data[k]).filter((x): x is number => typeof x === 'number')
    const tally = (xs: string[]): Record<string, number> => xs.reduce<Record<string, number>>((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {})
    if (pillar === 'stress') {
      const checks = entries.filter((e) => e.kind === 'stress_checkin'); const relax = entries.filter((e) => e.kind === 'relaxation')
      const mins = nums('relaxationMinutes', 'relaxation')
      return { ...base, ...none, status: 'available' as const, stress: {
        checkins: checks.length, daysWithCheckins: new Set(checks.map((e) => ymd(e.d))).size,
        stressLevel: { reports: nums('stressLevel').length, average: avg(nums('stressLevel')) }, mood: { reports: nums('mood').length, average: avg(nums('mood')) },
        triggerCounts: tally(checks.flatMap((e) => (Array.isArray(e.data.triggers) ? (e.data.triggers as unknown[]).filter((x): x is string => typeof x === 'string') : []))),
        relaxation: { sessions: relax.length, minutesReported: mins.length, totalMinutes: mins.length === 0 ? null : mins.reduce((a, b) => a + b, 0), byType: tally(relax.map((e) => e.data.relaxationType).filter((x): x is string => typeof x === 'string')) },
      } }
    }
    if (pillar === 'social') {
      const mins = nums('socialMinutes'); const sup = nums('supportLevel')
      return { ...base, ...none, status: 'available' as const, social: {
        contacts: entries.length, daysWithContact: new Set(entries.map((e) => ymd(e.d))).size,
        byType: tally(entries.map((e) => e.data.socialType).filter((x): x is string => typeof x === 'string')), byWith: tally(entries.map((e) => e.data.socialWith).filter((x): x is string => typeof x === 'string')),
        minutesReported: mins.length, totalMinutes: mins.length === 0 ? null : mins.reduce((a, b) => a + b, 0), support: { reports: sup.length, average: avg(sup) },
      } }
    }
    if (pillar === 'substances') {
      // Per substance: entries of one day add up; a day counts as "none" only when every entry that day says 0. A substance never reported is absent (not 0).
      const bySubstance: Record<string, { daysReported: number; total: number; daysNone: number }> = {}
      for (const sub of SUBSTANCES) {
        const perDay = new Map<string, number>()
        for (const e of entries) if (e.data.substance === sub && typeof e.data.substanceCount === 'number') perDay.set(ymd(e.d), (perDay.get(ymd(e.d)) ?? 0) + e.data.substanceCount)
        const vs = [...perDay.values()]
        if (vs.length > 0) bySubstance[sub] = { daysReported: vs.length, total: vs.reduce((a, b) => a + b, 0), daysNone: vs.filter((v) => v === 0).length }
      }
      return { ...base, ...none, status: 'available' as const, substances: { entries: entries.length, bySubstance } }
    }
    if (pillar === 'nutrition') {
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
      return { ...base, ...none, status: 'available' as const, nutrition: { mealsLogged: meals.length, daysWithMeals: new Set(meals.map((m) => ymd(m.d))).size, byMealType, mealsWithGroup, habits } }
    }
    if (pillar === 'activity') {
      const sum = (m: string): number | null => { const xs = rows.filter((r) => r.metric === m); return xs.length === 0 ? null : xs.reduce((a, r) => a + r.v, 0) }
      return { ...base, ...none, status: 'available' as const, activity: { totalSteps: sum('steps'), totalActiveMinutes: sum('active_minutes'), workouts: entries.filter((e) => e.kind === 'workout').length } }
    }
    const perNight = new Map<string, number>()
    for (const r of rows) { const k = ymd(r.d); perNight.set(k, (perNight.get(k) ?? 0) + r.v) }
    const nights = [...perNight.values()]
    const aw = nums('awakenings')
    return { ...base, ...none, status: 'available' as const, sleep: { nights: nights.length, averageSleepMinutes: nights.length === 0 ? null : Math.round(nights.reduce((a, b) => a + b, 0) / nights.length), diaryNights: aw.length, averageAwakenings: avg(aw) } }
  }
}
