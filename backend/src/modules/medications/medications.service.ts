import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import type { MedicationCreateBody, MedicationPatchBody } from './schemas'
import { addDays, isValidTimeZone, localDateOf, zonedInstant } from './tz'

/** `Medication` of the OpenAPI contract. `source` is `user_entered` for everything created through the API (BD-60). */
export interface MedicationView {
  id: string; memberId: string; name: string; dose: string | null; instructions: string | null; times: string[]
  startDate: string | null; endDate: string | null; active: boolean; source: 'user_entered' | 'verified_prescription'
}

interface MedRow {
  id: string; subject_user_id: string; name: string; dose_text: string | null; instructions: string | null; source: 'user_entered' | 'verified_prescription'
  active: boolean; started_on: Date | null; ended_on: Date | null; time_zone: string; revision: number; created_at: Date
}
const COLS = Prisma.sql`m.id::text, m.subject_user_id::text, m.name, m.dose_text, m.instructions, m.source, m.active, m.started_on, m.ended_on, m.time_zone, m.revision, m.created_at`
const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null)

/** Abuse bound, not a clinical limit. */
export const MAX_ACTIVE_MEDICATIONS = 50
/**
 * Phase 30 (BD-86): there is no backfill cap any more. A run generates from the last dose it already created for each schedule (minus one day of overlap,
 * ON CONFLICT DO NOTHING keeps it idempotent) — or from the schedule row's own `effective_from` when it has none — so a worker outage of any length is
 * recovered (the occurrences become `missed` through the normal sweep) and a steady-state run touches ~8 days instead of 21. History before
 * `effective_from` is still never invented.
 */

/**
 * Creates the dose occurrences of ONE medication that do not exist yet. Idempotent: `(medication_id, scheduled_for)` is unique and
 * every insert is `ON CONFLICT DO NOTHING`, so repeated runs, concurrent runs and schedule edits can never produce a duplicate.
 * It never creates an occurrence before the schedule row's own `effective_from` (no invented history), outside the medication's
 * start/end dates, or at/after the row's `effective_until` (a replaced schedule stops producing doses at the instant it was replaced).
 */
/** After a long worker outage, doses older than this are not created retroactively (bounds one transaction at ~90 days x times-per-day per schedule; Phase 31). Older gaps stay empty, never fabricated as taken. */
export const MAX_BACKFILL_DAYS = 90

export async function generateDoses(tx: Tx, medicationId: string, now: Date, horizonDays: number): Promise<number> {
  const [m] = await tx.$queryRaw<MedRow[]>`SELECT ${COLS} FROM medications m JOIN users u ON u.id = m.subject_user_id AND u.status = 'active' WHERE m.id = ${medicationId}::uuid AND m.active`
  if (!m) return 0
  const tz = isValidTimeZone(m.time_zone) ? m.time_zone : 'Asia/Ho_Chi_Minh'
  const schedules = await tx.$queryRaw<{ id: string; t: string; effective_from: Date; effective_until: Date | null; last: Date | null }[]>`
    SELECT s.id::text, to_char(s.time_of_day, 'HH24:MI:SS') AS t, s.effective_from, s.effective_until,
           (SELECT max(e.scheduled_for) FROM dose_events e WHERE e.medication_id = s.medication_id AND e.schedule_id = s.id) AS last
    FROM medication_schedules s
    WHERE s.medication_id = ${medicationId}::uuid
      AND (s.effective_until IS NULL OR s.effective_until > COALESCE((SELECT max(e.scheduled_for) FROM dose_events e WHERE e.medication_id = s.medication_id AND e.schedule_id = s.id), s.effective_from))`
  if (!schedules.length) return 0
  const startOn = ymd(m.started_on)
  const endOn = ymd(m.ended_on)
  const horizon = addDays(localDateOf(now, tz), horizonDays)
  const sched: string[] = []; const at: Date[] = []; const dates: string[] = []
  for (const s of schedules) {
    const from = new Date(Math.max(s.effective_from.getTime(), s.last ? s.last.getTime() - 86_400_000 : 0, now.getTime() - MAX_BACKFILL_DAYS * 86_400_000))
    for (let day = localDateOf(from, tz); day <= horizon; day = addDays(day, 1)) {
      if (startOn && day < startOn) continue
      if (endOn && day > endOn) break
      const instant = zonedInstant(day, s.t, tz)
      if (instant < s.effective_from || (s.effective_until && instant >= s.effective_until)) continue
      sched.push(s.id); at.push(instant); dates.push(day)
    }
  }
  if (!at.length) return 0
  const n = await tx.$executeRaw`
    INSERT INTO dose_events (medication_id, schedule_id, subject_user_id, scheduled_for, local_date)
    SELECT ${medicationId}::uuid, s, ${m.subject_user_id}::uuid, a, d::date FROM unnest(${sched}::uuid[], ${at}::timestamptz[], ${dates}::text[]) AS v(s, a, d)
    ON CONFLICT (medication_id, scheduled_for) DO NOTHING`
  return n
}

@Injectable()
export class MedicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async timesOf(tx: Tx, ids: string[]): Promise<Map<string, string[]>> {
    if (!ids.length) return new Map()
    const rows = await tx.$queryRaw<{ medication_id: string; t: string }[]>`
      SELECT medication_id::text, to_char(time_of_day, 'HH24:MI') AS t FROM medication_schedules WHERE medication_id = ANY(${ids}::uuid[]) AND effective_until IS NULL ORDER BY time_of_day`
    const out = new Map<string, string[]>()
    for (const r of rows) out.set(r.medication_id, [...(out.get(r.medication_id) ?? []), r.t])
    return out
  }

  private view(r: MedRow, times: string[]): MedicationView {
    return { id: r.id, memberId: r.subject_user_id, name: r.name, dose: r.dose_text, instructions: r.instructions, times, startDate: ymd(r.started_on), endDate: ymd(r.ended_on), active: r.active, source: r.source }
  }

  async list(actorId: string, subjectId: string, active: boolean | undefined, ctx: RequestContext): Promise<{ items: MedicationView[] }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'medication' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const rows = await tx.$queryRaw<MedRow[]>`
        SELECT ${COLS} FROM medications m WHERE m.subject_user_id = ${subjectId}::uuid ${active === undefined ? Prisma.empty : Prisma.sql`AND m.active = ${active}`}
        ORDER BY m.created_at DESC, m.id DESC LIMIT 200`
      const times = await this.timesOf(tx, rows.map((r) => r.id))
      await this.policy.auditRead({ ...req, resourceId: undefined }, decision, ctx, tx)
      return { items: rows.map((r) => this.view(r, times.get(r.id) ?? [])) }
    })
  }

  async create(actorId: string, subjectId: string, body: MedicationCreateBody, ctx: RequestContext): Promise<MedicationView> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'medication' }, ctx, tx)
      const now = this.clock.now()
      const user = await tx.user.findUnique({ where: { id: subjectId }, select: { timeZone: true } })
      const tz = user && isValidTimeZone(user.timeZone) ? user.timeZone : 'Asia/Ho_Chi_Minh'
      const counted = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM medications WHERE subject_user_id = ${subjectId}::uuid AND active`
      if ((counted[0]?.n ?? 0) >=MAX_ACTIVE_MEDICATIONS) throw new AppError('LIMIT_REACHED', `At most ${MAX_ACTIVE_MEDICATIONS} active medications.`)
      const [m] = await tx.$queryRaw<MedRow[]>`
        INSERT INTO medications (subject_user_id, name, dose_text, instructions, source, started_on, ended_on, time_zone, created_by)
        VALUES (${subjectId}::uuid, ${body.name}, ${body.dose ?? null}, ${body.instructions ?? null}, 'user_entered', ${body.startDate ?? null}::date, ${body.endDate ?? null}::date, ${tz}, ${actorId}::uuid)
        RETURNING id::text, subject_user_id::text, name, dose_text, instructions, source, active, started_on, ended_on, time_zone, revision, created_at`
      const med = m as MedRow
      for (const t of body.times) await tx.$executeRaw`INSERT INTO medication_schedules (medication_id, time_of_day, effective_from) VALUES (${med.id}::uuid, ${t}::time, ${now})`
      await tx.$executeRaw`INSERT INTO medication_revisions (medication_id, revision, actor_user_id, changed_fields) VALUES (${med.id}::uuid, 1, ${actorId}::uuid, ${['created']}::text[])`
      await generateDoses(tx, med.id, now, this.env.MEDICATION_GENERATE_DAYS)
      // No name, dose or instruction text in the audit trail: only that a medication was created and how many daily times it has.
      await this.audit.record({ action: 'medication.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'medication', resourceId: med.id, scope: 'meds', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { dailyTimes: body.times.length } }, tx)
      return this.view(med, [...body.times].sort())
    })
  }

  async patch(actorId: string, medicationId: string, body: MedicationPatchBody, ctx: RequestContext): Promise<MedicationView> {
    return this.prisma.$transaction(async (tx) => {
      const [owner] = await tx.$queryRaw<{ s: string }[]>`SELECT subject_user_id::text AS s FROM medications WHERE id = ${medicationId}::uuid`
      if (!owner) throw notFound()
      await this.policy.authorize({ actorId, subjectId: owner.s, action: 'write', resourceType: 'medication', resourceId: medicationId }, ctx, tx)
      const [m] = await tx.$queryRaw<MedRow[]>`SELECT ${COLS} FROM medications m WHERE m.id = ${medicationId}::uuid FOR UPDATE`
      const med = m as MedRow
      const now = this.clock.now()
      const changed: string[] = []

      const currentTimes = [...((await this.timesOf(tx, [med.id])).get(med.id) ?? [])]
      const reactivating = body.active === true && !med.active
      const discontinuing = body.active === false && med.active
      if (body.times !== undefined && !med.active && !reactivating) throw new AppError('INVALID_STATE_TRANSITION', 'A discontinued medication must be reactivated before its schedule changes.')

      const newEnd = body.endDate === undefined ? ymd(med.ended_on) : body.endDate
      if (newEnd && med.started_on && newEnd < (ymd(med.started_on) as string)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'endDate', message: 'endDate must not be before startDate' }] })

      if (body.name !== undefined && body.name !== med.name) changed.push('name')
      if (body.dose !== undefined && body.dose !== med.dose_text) changed.push('dose')
      if (body.instructions !== undefined && body.instructions !== med.instructions) changed.push('instructions')
      if (body.endDate !== undefined && newEnd !== ymd(med.ended_on)) changed.push('endDate')
      if (discontinuing) changed.push('active')
      if (reactivating) changed.push('active')

      let times = currentTimes
      if (body.times !== undefined) times = [...body.times].sort()
      else if (reactivating) {
        const last = await tx.$queryRaw<{ t: string }[]>`
          SELECT DISTINCT to_char(time_of_day, 'HH24:MI') AS t FROM medication_schedules
          WHERE medication_id = ${med.id}::uuid AND effective_until = (SELECT max(effective_until) FROM medication_schedules WHERE medication_id = ${med.id}::uuid) ORDER BY 1`
        times = last.map((r) => r.t)
      }
      const timesChanged = (body.times !== undefined && times.join() !== currentTimes.join()) || reactivating
      if (body.times !== undefined && times.join() !== currentTimes.join() && !reactivating) changed.push('times')

      if (changed.length === 0 && !timesChanged) return this.view(med, currentTimes) // nothing to change: no revision, no churn

      if (discontinuing || timesChanged) {
        // The replaced schedule stops at THIS instant. Doses already due, recorded or not, stay exactly as they were.
        await tx.$executeRaw`UPDATE medication_schedules SET effective_until = ${now} WHERE medication_id = ${med.id}::uuid AND effective_until IS NULL`
        await this.dropFutureUnrecorded(tx, med.id, now, null)
      }
      if (newEnd !== ymd(med.ended_on) && newEnd) await this.dropFutureUnrecorded(tx, med.id, now, newEnd)
      if (!discontinuing && timesChanged) for (const t of times) await tx.$executeRaw`INSERT INTO medication_schedules (medication_id, time_of_day, effective_from) VALUES (${med.id}::uuid, ${t}::time, ${now})`

      const active = discontinuing ? false : reactivating ? true : med.active
      const discontinuedAt = discontinuing ? Prisma.sql`${now}::timestamptz` : reactivating ? Prisma.sql`NULL` : Prisma.sql`discontinued_at`
      await tx.$executeRaw`
        UPDATE medications SET name = ${body.name ?? med.name}, dose_text = ${body.dose ?? med.dose_text}, instructions = ${body.instructions ?? med.instructions},
          ended_on = ${newEnd}::date, active = ${active}, discontinued_at = ${discontinuedAt},
          revision = revision + 1, updated_at = ${now} WHERE id = ${med.id}::uuid`
      await tx.$executeRaw`INSERT INTO medication_revisions (medication_id, revision, actor_user_id, changed_fields) VALUES (${med.id}::uuid, ${med.revision + 1}, ${actorId}::uuid, ${changed.length ? changed : ['times']}::text[])`
      await generateDoses(tx, med.id, now, this.env.MEDICATION_GENERATE_DAYS)
      await this.audit.record({ action: 'medication.updated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: med.subject_user_id, resourceType: 'medication', resourceId: med.id, scope: 'meds', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { fields: (changed.length ? changed : ['times']).join(',') } }, tx)
      const [after] = await tx.$queryRaw<MedRow[]>`SELECT ${COLS} FROM medications m WHERE m.id = ${med.id}::uuid`
      const t2 = (await this.timesOf(tx, [med.id])).get(med.id) ?? []
      return this.view(after as MedRow, t2)
    })
  }

  /**
   * Removes occurrences that have not happened and that nobody has touched (status `scheduled`, no history). Anything the person
   * recorded, anything already past, and anything with a revision trail is history and is never deleted or rewritten.
   */
  private async dropFutureUnrecorded(tx: Tx, medicationId: string, now: Date, afterLocalDate: string | null): Promise<void> {
    await tx.$executeRaw`
      DELETE FROM dose_events d WHERE d.medication_id = ${medicationId}::uuid AND d.status = 'scheduled' AND d.scheduled_for >= ${now}
        AND NOT EXISTS (SELECT 1 FROM dose_event_revisions r WHERE r.dose_event_id = d.id)
        ${afterLocalDate ? Prisma.sql`AND d.local_date > ${afterLocalDate}::date` : Prisma.empty}`
  }
}
