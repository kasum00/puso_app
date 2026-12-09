import { Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { addDays, isValidTimeZone, localDateOf, zonedInstant } from '../medications'

import { createNotification, type ChannelAdapter } from '../notifications'
import { isSensitivePillar, type LifestyleReminderCreateBody, type LifestyleReminderPatchBody, type Pillar } from './schemas'

/** An abuse bound per person (not a clinical limit). */
export const MAX_REMINDERS = 12
/** A reminder older than this when the worker finally sees it (outage, restart) is skipped, not sent late: "time to log" 6 hours later is noise. */
export const MISSED_GRACE_MS = 3 * 3_600_000

export interface LifestyleReminderView { id: string; pillar: Pillar; localTime: string; weekdays: number[]; timeZone: string; enabled: boolean; nextDueAt: string | null }
interface RRow { id: string; pillar: Pillar; local_time: string; weekdays: number[]; time_zone: string; enabled: boolean; next_due_at: Date | null }
const SELECT = `SELECT id::text, pillar, local_time, weekdays::int[] AS weekdays, time_zone, enabled, next_due_at FROM lifestyle_reminders`
const view = (r: RRow): LifestyleReminderView => ({ id: r.id, pillar: r.pillar, localTime: r.local_time, weekdays: [...r.weekdays].sort((a, b) => a - b), timeZone: r.time_zone, enabled: r.enabled, nextDueAt: r.next_due_at ? r.next_due_at.toISOString() : null })
/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
const isoWeekday = (d: string): number => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1

/**
 * The first instant STRICTLY after `after` at which the wall clock of `tz` reads `localTime` on one of `weekdays`. Pure: the DST rules (gap → after the gap,
 * overlap → first occurrence) come from `zonedInstant`, so a daily reminder fires once per local day in every zone.
 */
export function nextOccurrence(after: Date, localTime: string, weekdays: readonly number[], tz: string): Date {
  const start = localDateOf(after, tz)
  for (let i = 0; i <= 8; i++) {
    const d = addDays(start, i)
    if (!weekdays.includes(isoWeekday(d))) continue
    const at = zonedInstant(d, localTime, tz)
    if (at.getTime() > after.getTime()) return at
  }
  throw new Error('unreachable: weekdays is non-empty') // a non-empty weekday set always matches within 7 days
}

/**
 * Lifestyle reminders (BD-103): the person's OWN recurring in-app prompts. No member id anywhere: the actor is the only subject, nobody else can read or change a
 * reminder, and no access scope is involved. Creating needs the current `lifestyle_self_report` consent, and the worker re-checks it every time it fires.
 */
@Injectable()
export class LifestyleRemindersService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly clock: Clock, private readonly consent: ConsentService) {}

  private async tzOf(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  async list(actorId: string): Promise<{ items: LifestyleReminderView[] }> {
    const rows = await this.prisma.$queryRawUnsafe<RRow[]>(`${SELECT} WHERE subject_user_id = $1::uuid ORDER BY created_at, id LIMIT 50`, actorId)
    return { items: rows.map(view) }
  }

  async create(actorId: string, body: LifestyleReminderCreateBody, ctx: RequestContext): Promise<LifestyleReminderView> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.consent.hasCurrent(actorId, 'lifestyle_self_report', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lifestyle_reminders:${actorId}`}))`
      const [n] = await tx.$queryRaw<{ n: bigint; dup: bigint }[]>`SELECT count(*) AS n, count(*) FILTER (WHERE pillar = ${body.pillar} AND local_time = ${body.localTime}) AS dup FROM lifestyle_reminders WHERE subject_user_id = ${actorId}::uuid`
      if (Number(n?.dup ?? 0) > 0) throw new AppError('CONFLICT', 'Đã có nhắc nhở cùng trụ cột và giờ này')
      if (Number(n?.n ?? 0) >= MAX_REMINDERS) throw new AppError('LIMIT_REACHED', `At most ${MAX_REMINDERS} reminders.`)
      const tz = await this.tzOf(tx, actorId)
      const next = nextOccurrence(this.clock.now(), body.localTime, body.weekdays, tz)
      const [r] = await tx.$queryRaw<RRow[]>`INSERT INTO lifestyle_reminders (subject_user_id, pillar, local_time, weekdays, time_zone, next_due_at)
        VALUES (${actorId}::uuid, ${body.pillar}, ${body.localTime}, ${body.weekdays}::smallint[], ${tz}, ${next}) RETURNING id::text, pillar, local_time, weekdays::int[] AS weekdays, time_zone, enabled, next_due_at`
      await this.record(tx, 'lifestyle.reminder.created', actorId, (r as RRow).id, body.pillar, ctx)
      return view(r as RRow)
    })
  }

  async patch(actorId: string, id: string, body: LifestyleReminderPatchBody, ctx: RequestContext): Promise<LifestyleReminderView> {
    return this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<RRow[]>`SELECT id::text, pillar, local_time, weekdays::int[] AS weekdays, time_zone, enabled, next_due_at FROM lifestyle_reminders WHERE id = ${id}::uuid AND subject_user_id = ${actorId}::uuid FOR UPDATE`
      if (!r) throw notFound() // somebody else's id looks exactly like a missing one
      const localTime = body.localTime ?? r.local_time
      const weekdays = body.weekdays ?? r.weekdays
      const enabled = body.enabled ?? r.enabled
      if (enabled && !(await this.consent.hasCurrent(actorId, 'lifestyle_self_report', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
      if (localTime !== r.local_time) {
        const [d] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM lifestyle_reminders WHERE subject_user_id = ${actorId}::uuid AND pillar = ${r.pillar} AND local_time = ${localTime} AND id <> ${id}::uuid`
        if (Number(d?.n ?? 0) > 0) throw new AppError('CONFLICT', 'Đã có nhắc nhở cùng trụ cột và giờ này')
      }
      const tz = await this.tzOf(tx, actorId) // a schedule change re-reads the person's CURRENT time zone
      const next = enabled ? nextOccurrence(this.clock.now(), localTime, weekdays, tz) : null
      await tx.$executeRaw`UPDATE lifestyle_reminders SET local_time = ${localTime}, weekdays = ${weekdays}::smallint[], time_zone = ${tz}, enabled = ${enabled}, next_due_at = ${next}, updated_at = ${this.clock.now()} WHERE id = ${id}::uuid`
      await this.record(tx, 'lifestyle.reminder.updated', actorId, id, r.pillar, ctx)
      const [out] = await tx.$queryRaw<RRow[]>`SELECT id::text, pillar, local_time, weekdays::int[] AS weekdays, time_zone, enabled, next_due_at FROM lifestyle_reminders WHERE id = ${id}::uuid`
      return view(out as RRow)
    })
  }

  async remove(actorId: string, id: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<{ pillar: Pillar }[]>`DELETE FROM lifestyle_reminders WHERE id = ${id}::uuid AND subject_user_id = ${actorId}::uuid RETURNING pillar`
      if (!r) throw notFound()
      await this.record(tx, 'lifestyle.reminder.deleted', actorId, id, r.pillar, ctx)
    })
  }

  /** Audit names no pillar for sensitive ones: the log is readable by others in some views, and "has a stress reminder" is itself sensitive. */
  private async record(tx: Tx, action: string, actorId: string, id: string, pillar: Pillar, ctx: RequestContext): Promise<void> {
    await this.audit.record({ action, outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'lifestyle_reminder', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, ...(isSensitivePillar(pillar) ? {} : { details: { pillar } }) }, tx)
  }
}

export interface ReminderJobDeps { prisma: PrismaService; adapters: readonly ChannelAdapter[]; now: () => Date; enabled?: boolean }

/**
 * Fires due reminders. Every row is handled in ONE transaction that both creates the notification and moves `next_due_at` forward, with `FOR UPDATE SKIP LOCKED`,
 * so a second worker or a retry cannot send twice (and `source_key` = reminder + local date is a second guard). Rules:
 *  - the user must be active and hold the CURRENT `lifestyle_self_report` consent, otherwise nothing is sent (the schedule still advances);
 *  - a reminder more than 3 hours overdue (outage/restart) is skipped, never sent late; `next_due_at` jumps to the next FUTURE occurrence (one missed run, not a burst);
 *  - the person's current time zone wins: a changed zone moves the schedule instead of firing at the old wall-clock time.
 * Nothing here claims delivery beyond the in-app inbox.
 */
export async function sendLifestyleReminders(d: ReminderJobDeps, batch = 200): Promise<number> {
  if (d.enabled === false) return 0
  const now = d.now()
  return d.prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<(RRow & { subject: string; user_tz: string; consented: boolean })[]>`
      SELECT r.id::text, r.subject_user_id::text AS subject, r.pillar, r.local_time, r.weekdays::int[] AS weekdays, r.time_zone, r.enabled, r.next_due_at, u.time_zone AS user_tz,
             COALESCE((SELECT c.granted AND (c.expires_at IS NULL OR c.expires_at > ${now}) FROM consent_records c WHERE c.user_id = r.subject_user_id AND c.purpose = 'lifestyle_self_report' ORDER BY c.recorded_at DESC, c.id DESC LIMIT 1), false) AS consented
        FROM lifestyle_reminders r JOIN users u ON u.id = r.subject_user_id AND u.status = 'active'
       WHERE r.enabled AND r.next_due_at <= ${now} ORDER BY r.next_due_at LIMIT ${batch} FOR UPDATE OF r SKIP LOCKED`
    let sent = 0
    for (const r of due) {
      const tz = isValidTimeZone(r.user_tz) ? r.user_tz : r.time_zone
      const dueAt = r.next_due_at as Date
      const next = nextOccurrence(now, r.local_time, r.weekdays, tz)
      const fresh = now.getTime() - dueAt.getTime() <= MISSED_GRACE_MS
      let fired = false
      if (fresh && r.consented) {
        const sensitive = isSensitivePillar(r.pillar)
        const res = await createNotification(tx, {
          recipientUserId: r.subject, templateCode: 'lifestyle.reminder', params: sensitive ? {} : { pillar: r.pillar }, aboutSubjectId: r.subject,
          linkPath: sensitive ? '/lifestyle' : `/lifestyle/${r.pillar}/log`, sourceKey: `lifestyle-reminder:${r.id}:${localDateOf(dueAt, tz)}`, dedupKey: `lifestyle-reminder:${r.id}`,
        }, d.adapters, now)
        fired = res.created
      }
      await tx.$executeRaw`UPDATE lifestyle_reminders SET next_due_at = ${next}, time_zone = ${tz}, last_fired_on = CASE WHEN ${fired} THEN ${localDateOf(dueAt, tz)}::date ELSE last_fired_on END WHERE id = ${r.id}::uuid`
      if (fired) sent++
    }
    return sent
  })
}
