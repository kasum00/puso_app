import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import type { DoseEventPatchBody, DoseEventsQuery } from './schemas'
import { addDays, isValidTimeZone, localDateOf, startOfLocalDay } from './tz'

/**
 * `DoseEvent` of the OpenAPI contract. Vocabulary (exactly the contract's): `scheduled | taken | skipped | missed`.
 *  - "not yet due" is NOT a stored state: it is `scheduled` with `scheduledAt` in the future.
 *  - `missed` means "no confirmation was recorded within the window". It is NOT evidence that the medication was not taken: the
 *    person can still confirm (`taken`) or `skipped` afterwards, which is a recorded correction, never a silent overwrite.
 */
export interface DoseEventView {
  id: string; medicationId: string; medicationName: string; scheduledAt: string
  status: 'scheduled' | 'taken' | 'skipped' | 'missed'; recordedAt: string | null; recordedByUserId: string | null
}

interface DoseRow {
  id: string; medication_id: string; subject_user_id: string; scheduled_for: Date; status: DoseEventView['status']
  recorded_at: Date | null; recorded_by: string | null; taken_at: Date | null; revision: number; name: string
}
const COLS = Prisma.sql`d.id::text, d.medication_id::text, d.subject_user_id::text, d.scheduled_for, d.status, d.recorded_at, d.recorded_by::text, d.taken_at, d.revision, m.name`

export const toDoseView = (r: DoseRow): DoseEventView => ({
  id: r.id, medicationId: r.medication_id, medicationName: r.name, scheduledAt: r.scheduled_for.toISOString(), status: r.status,
  recordedAt: r.recorded_at ? r.recorded_at.toISOString() : null, recordedByUserId: r.recorded_by,
})

const MAX_RANGE_DAYS = 92
const MAX_ROWS = 2000
/** Skew tolerated between the client's "taken at" and the server clock. */
const FUTURE_SKEW_MS = 5 * 60_000

@Injectable()
export class DosesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(actorId: string, subjectId: string, q: DoseEventsQuery, ctx: RequestContext): Promise<{ items: DoseEventView[] }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'dose_event' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const now = this.clock.now()
      const user = await tx.user.findUnique({ where: { id: subjectId }, select: { timeZone: true } })
      const tz = user && isValidTimeZone(user.timeZone) ? user.timeZone : 'Asia/Ho_Chi_Minh'
      let lo: Date; let hi: Date
      if (q.from || q.to) {
        lo = new Date(q.from ?? addDays(localDateOf(now, tz), -1)); hi = new Date(q.to ?? now.getTime() + 86_400_000)
        if (lo >= hi) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'from', message: 'from must be before to' }] })
      } else {
        const day = q.date ?? localDateOf(now, tz)
        lo = startOfLocalDay(day, tz); hi = startOfLocalDay(addDays(day, 1), tz)
      }
      if (hi.getTime() - lo.getTime() > MAX_RANGE_DAYS * 86_400_000) throw new AppError('RANGE_TOO_LARGE', `At most ${MAX_RANGE_DAYS} days.`)
      const rows = await tx.$queryRaw<DoseRow[]>`
        SELECT ${COLS} FROM dose_events d JOIN medications m ON m.id = d.medication_id
        WHERE d.subject_user_id = ${subjectId}::uuid AND d.scheduled_for >= ${lo} AND d.scheduled_for < ${hi}
        ORDER BY d.scheduled_for, d.id LIMIT ${MAX_ROWS}`
      await this.policy.auditRead({ ...req, resourceId: undefined }, decision, ctx, tx)
      return { items: rows.map(toDoseView) }
    })
  }

  /**
   * Records or corrects what the person did with ONE occurrence. Only the owner may (BD-46: a `read_write` grant does not let a
   * relative record a dose). The row is locked first, so two concurrent confirmations are applied one after the other against fresh
   * state; the second sees the first's result and is either an idempotent repeat (no new revision) or a recorded correction.
   *
   *   scheduled|missed|taken|skipped → taken|skipped   allowed once the dose is due (or up to MEDICATION_EARLY_CONFIRM_MINUTES before)
   *   taken|skipped|missed           → scheduled       allowed only while the missed sweep would not immediately mark it again
   *   anything                       → missed          never by a person (the contract does not allow it)
   */
  async patch(actorId: string, doseId: string, body: DoseEventPatchBody, ctx: RequestContext): Promise<DoseEventView> {
    return this.prisma.$transaction(async (tx) => {
      const [probe] = await tx.$queryRaw<{ s: string }[]>`SELECT subject_user_id::text AS s FROM dose_events WHERE id = ${doseId}::uuid`
      if (!probe) throw notFound()
      await this.policy.authorize({ actorId, subjectId: probe.s, action: 'write', resourceType: 'dose_event', resourceId: doseId }, ctx, tx)
      const [row] = await tx.$queryRaw<DoseRow[]>`SELECT ${COLS} FROM dose_events d JOIN medications m ON m.id = d.medication_id WHERE d.id = ${doseId}::uuid FOR UPDATE OF d`
      if (!row) throw notFound()
      const now = this.clock.now()
      const target = body.status
      const takenAt = body.takenAt ? new Date(body.takenAt) : null

      if (takenAt) {
        if (takenAt.getTime() > now.getTime() + FUTURE_SKEW_MS) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'takenAt', message: 'takenAt cannot be in the future' }] })
        if (takenAt.getTime() < row.scheduled_for.getTime() - 24 * 3_600_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'takenAt', message: 'takenAt is more than 24 hours before the scheduled time' }] })
      }
      // An exact repeat changes nothing and writes nothing.
      if (row.status === target && (target !== 'taken' || !takenAt || row.taken_at?.getTime() === takenAt.getTime())) return toDoseView(row)

      if (target === 'scheduled') {
        const stillOpen = row.scheduled_for.getTime() > now.getTime() - this.env.MEDICATION_MISSED_AFTER_MINUTES * 60_000
        if (!stillOpen) throw new AppError('INVALID_STATE_TRANSITION', 'This dose is past its confirmation window and cannot be put back to scheduled.')
      } else if (row.scheduled_for.getTime() > now.getTime() + this.env.MEDICATION_EARLY_CONFIRM_MINUTES * 60_000) {
        throw new AppError('INVALID_STATE_TRANSITION', 'This dose is not due yet.')
      }

      const recordedAt = target === 'scheduled' ? null : now
      const recordedBy = target === 'scheduled' ? null : actorId
      const taken = target === 'taken' ? (takenAt ?? now) : null
      await tx.$executeRaw`
        UPDATE dose_events SET status = ${target}, recorded_at = ${recordedAt}, recorded_by = ${recordedBy}::uuid, taken_at = ${taken}, revision = revision + 1
        WHERE id = ${doseId}::uuid`
      await tx.$executeRaw`
        INSERT INTO dose_event_revisions (dose_event_id, from_status, to_status, actor_kind, actor_user_id, taken_at)
        VALUES (${doseId}::uuid, ${row.status}, ${target}, 'user', ${actorId}::uuid, ${taken})`
      // A reminder for a dose that has been dealt with is acknowledged for the person: it must not keep nagging.
      if (target !== 'scheduled') await tx.$executeRaw`UPDATE notifications SET read_at = COALESCE(read_at, ${now}) WHERE recipient_user_id = ${row.subject_user_id}::uuid AND source_key = ${reminderKey(doseId)}`
      await this.audit.record({ action: 'dose.recorded', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: row.subject_user_id, resourceType: 'dose_event', resourceId: doseId, scope: 'meds', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { from: row.status, to: target } }, tx)
      await this.outbox.add(tx, 'medications.dose.recorded', { doseEventId: doseId, subjectId: row.subject_user_id, status: target })
      const [after] = await tx.$queryRaw<DoseRow[]>`SELECT ${COLS} FROM dose_events d JOIN medications m ON m.id = d.medication_id WHERE d.id = ${doseId}::uuid`
      return toDoseView(after as DoseRow)
    })
  }
}

export const reminderKey = (doseId: string): string => `dose:${doseId}:reminder`

/**
 * Marks as `missed` every occurrence that is past its confirmation window and still `scheduled`. One statement, so it is atomic and a
 * second worker running it at the same time (or a retry) finds nothing left to change. System-made: no actor, no taken time.
 */
export async function markMissedDoses(prisma: PrismaService, missedAfterMinutes: number, now: Date, batch = 500): Promise<number> {
  return prisma.$transaction(async (tx: Tx) => {
    const marked = await tx.$queryRaw<{ id: string; subject: string }[]>`
      WITH due AS (
        SELECT id FROM dose_events WHERE status = 'scheduled' AND scheduled_for <= ${new Date(now.getTime() - missedAfterMinutes * 60_000)}
        ORDER BY scheduled_for LIMIT ${batch} FOR UPDATE SKIP LOCKED)
      UPDATE dose_events d SET status = 'missed', recorded_at = ${now}, revision = revision + 1 FROM due WHERE d.id = due.id
      RETURNING d.id::text, d.subject_user_id::text AS subject`
    if (!marked.length) return 0
    await tx.$executeRaw`
      INSERT INTO dose_event_revisions (dose_event_id, from_status, to_status, actor_kind)
      SELECT x::uuid, 'scheduled', 'missed', 'system' FROM unnest(${marked.map((m) => m.id)}::text[]) AS x`
    const outbox = new OutboxService()
    for (const m of marked) await outbox.add(tx, 'medications.dose.missed', { doseEventId: m.id, subjectId: m.subject })
    return marked.length
  })
}
