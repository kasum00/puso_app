import type { AuditService } from '../../common/audit/audit.service'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import { createNotification, type ChannelAdapter } from '../notifications'
import { generateDoses } from './medications.service'
import { reminderKey } from './doses.service'

export interface MedicationJobDeps {
  prisma: PrismaService
  audit?: AuditService
  adapters: readonly ChannelAdapter[]
  now: () => Date
  generateDays: number
  missedAfterMinutes: number
  reminders: boolean
}

/** Tops up the next days of occurrences for every active medication. Idempotent (see `generateDoses`); safe to run twice at once. */
export async function generateAllDoses(d: MedicationJobDeps): Promise<number> {
  const meds = await d.prisma.$queryRaw<{ id: string }[]>`SELECT m.id::text FROM medications m JOIN users u ON u.id = m.subject_user_id AND u.status = 'active'
    WHERE m.active
      AND (m.ended_on IS NULL OR m.ended_on >= (${d.now()}::timestamptz AT TIME ZONE m.time_zone)::date - 1)
      AND (m.started_on IS NULL OR m.started_on <= (${d.now()}::timestamptz AT TIME ZONE m.time_zone)::date + ${d.generateDays}::int)
      -- only medications whose generated horizon is behind (new, edited, or after an outage): an up-to-date one has a dose on/after the horizon edge
      AND COALESCE((SELECT max(e.scheduled_for) FROM dose_events e WHERE e.medication_id = m.id), '-infinity'::timestamptz) < ${new Date(d.now().getTime() + (d.generateDays - 1) * 86_400_000)}
    ORDER BY m.id`
  let created = 0
  for (const m of meds) created += await d.prisma.$transaction((tx) => generateDoses(tx, m.id, d.now(), d.generateDays))
  return created
}

/**
 * In-app reminders for doses that are due and still unconfirmed. One notification per dose, ever: `source_key` is unique per
 * recipient, and `reminded_at` is set in the same transaction, so a retry or a second worker cannot remind twice. A reminder only
 * exists in the inbox; no push/SMS provider exists, so nothing here says the person was reached.
 * A dose that is already `taken`/`skipped`/`missed`, or deleted by a schedule change, is not reminded (the query only selects `scheduled`).
 */
export async function sendDoseReminders(d: MedicationJobDeps, batch = 200): Promise<number> {
  if (!d.reminders) return 0
  const now = d.now()
  return d.prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string; medication_id: string; subject: string }[]>`
      SELECT e.id::text, e.medication_id::text, e.subject_user_id::text AS subject
      FROM dose_events e JOIN users u ON u.id = e.subject_user_id AND u.status = 'active' JOIN medications m ON m.id = e.medication_id AND m.active
      WHERE e.status = 'scheduled' AND e.reminded_at IS NULL AND e.scheduled_for <= ${now} AND e.scheduled_for > ${new Date(now.getTime() - d.missedAfterMinutes * 60_000)}
      ORDER BY e.scheduled_for LIMIT ${batch} FOR UPDATE OF e SKIP LOCKED`
    for (const e of due) {
      await createNotification(tx, {
        recipientUserId: e.subject, templateCode: 'medication.reminder', params: { medicationId: e.medication_id, doseEventId: e.id },
        aboutSubjectId: e.subject, linkPath: '/medications', sourceKey: reminderKey(e.id), dedupKey: `medication:${e.medication_id}`,
      }, d.adapters, now)
    }
    if (due.length) await tx.$executeRaw`UPDATE dose_events SET reminded_at = ${now} WHERE id = ANY(${due.map((x) => x.id)}::uuid[])`
    return due.length
  })
}
