import type { Job } from 'bullmq'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import type { DomainEventJob } from '../../infra/queue/queues'
import { createNotification, type ChannelAdapter } from '../notifications'

export interface EmergencyWorkerDeps { prisma: PrismaService; adapters: readonly ChannelAdapter[]; now: () => Date }

/**
 * `emergency.event.activated` → one in-app notification per recipient snapshotted at activation, and the truth on the timeline.
 *
 * Idempotent and crash-safe: everything happens in ONE transaction under a row lock on the event, and each notification has the
 * source key `em:<event>:activated`, so a redelivered job, a retry after a crash, or two workers can never notify anyone twice or
 * write a timeline line twice. If the person already cancelled/resolved before the worker ran, nobody is told about an SOS that is over.
 *
 * Recipients are re-checked when they READ (the notification's about_scope), not here: this only decides who gets a row.
 * Registered contacts that are not PUSO accounts cannot be reached (no SMS provider): the timeline says so, it never says "sent".
 */
export async function onEmergencyActivated(deps: EmergencyWorkerDeps, job: Pick<Job<DomainEventJob>, 'data'>): Promise<void> {
  const { eventId, subjectId } = job.data.payload as { eventId: string; subjectId: string }
  await deps.prisma.$transaction(async (tx) => {
    const [ev] = await tx.$queryRaw<{ state: string }[]>`SELECT state FROM emergency_events WHERE id = ${eventId}::uuid FOR UPDATE`
    if (!ev || ev.state !== 'active') return
    const recipients = await tx.emergencyRecipient.findMany({ where: { eventId }, orderBy: { userId: 'asc' } })
    for (const r of recipients) {
      const res = await createNotification(tx, {
        recipientUserId: r.userId, templateCode: 'emergency.sos_activated', aboutSubjectId: subjectId, aboutScope: r.source === 'grant' ? 'sos' : 'emergency_contact',
        linkPath: `/emergency/events/${eventId}`, sourceKey: `em:${eventId}:activated`, priority: 'emergency',
      }, deps.adapters, deps.now())
      if (res.created) await tx.emergencyTimelineEntry.create({ data: { eventId, kind: 'contact_notified', targetUserId: r.userId, detail: 'in_app' } })
    }
    const already = await tx.emergencyTimelineEntry.count({ where: { eventId, kind: 'contact_notify_failed' } })
    if (already === 0) {
      const external = await tx.emergencyContact.count({ where: { userId: subjectId, contactUserId: null } })
      if (external > 0) await tx.emergencyTimelineEntry.create({ data: { eventId, kind: 'contact_notify_failed', detail: 'sms_not_supported' } })
    }
  })
}

/** `emergency.event.ended` → tell only those who were told about the SOS (an ended notice without a start would only confuse). */
export async function onEmergencyEnded(deps: EmergencyWorkerDeps, job: Pick<Job<DomainEventJob>, 'data'>): Promise<void> {
  const { eventId, subjectId, outcome } = job.data.payload as { eventId: string; subjectId: string; outcome: 'cancelled' | 'resolved' }
  const template = outcome === 'cancelled' ? 'emergency.sos_cancelled' : 'emergency.sos_resolved'
  await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM emergency_events WHERE id = ${eventId}::uuid FOR UPDATE`
    const recipients = await tx.emergencyRecipient.findMany({ where: { eventId }, orderBy: { userId: 'asc' } })
    for (const r of recipients) {
      const told = await tx.notification.findUnique({ where: { recipientUserId_sourceKey: { recipientUserId: r.userId, sourceKey: `em:${eventId}:activated` } }, select: { id: true } })
      if (!told) continue
      await createNotification(tx, {
        recipientUserId: r.userId, templateCode: template, aboutSubjectId: subjectId, aboutScope: r.source === 'grant' ? 'sos' : 'emergency_contact',
        linkPath: `/emergency/events/${eventId}`, sourceKey: `em:${eventId}:${outcome}`,
      }, deps.adapters, deps.now())
    }
  })
}
