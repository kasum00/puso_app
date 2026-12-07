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
import { ConsentService } from '../consent'
import { isLinkedContact, resolveRecipients } from './recipients'
import type { EmergencyCreateBody, EmergencyResolveBody, LocationUpdateBody } from './schemas'

/**
 * SOS state machine (DATABASE_DESIGN §3.8; every transition is the SUBJECT's own act):
 *
 *   (none) ──create──▶ countdown ──activate──▶ active ──resolve──▶ resolved
 *                          │                      │
 *                          └──────cancel──────────┴──▶ cancelled
 *
 * `cancelled` and `resolved` are final. At most one event per person is open (countdown|active): a partial unique index enforces it,
 * so two simultaneous requests can never create two events. `dispatchStatus` is always `not_supported`: PUSO does not contact
 * emergency services (BD-13) and nothing here says or implies that help was requested.
 */
export const DEFAULT_COUNTDOWN_SECONDS = 3
/** An ended event stays readable to its recipients for this long ("vừa kết thúc", AUTHORIZATION_MATRIX §4). */
/** Default of `EMERGENCY_READ_WINDOW_HOURS`: how long an ENDED SOS stays readable to its recipients (a configurable product proposal, BD-57 #6). */
export const RECENTLY_ENDED_MS = 24 * 3_600_000
const LOCATION_FUTURE_SKEW_MS = 5 * 60_000

type Kind = 'created' | 'activated' | 'cancelled' | 'location_captured' | 'contact_notified' | 'contact_notify_failed' | 'contact_acknowledged' | 'dispatch_not_supported' | 'resolved'
const TIMELINE_TYPE: Record<Kind, string> = {
  created: 'created', activated: 'activated', cancelled: 'cancelled', location_captured: 'location_shared', contact_notified: 'contact_notified',
  contact_notify_failed: 'contact_notify_failed', contact_acknowledged: 'contact_acknowledged', dispatch_not_supported: 'dispatch_not_supported', resolved: 'resolved',
}

interface EventRow {
  id: string; subject_id: string; state: 'countdown' | 'active' | 'cancelled' | 'resolved'; dispatch_status: 'not_supported'; countdown_ends_at: Date | null
  activated_at: Date | null; cancelled_at: Date | null; resolved_at: Date | null; lat: string | null; lng: string | null; acc: number | null; captured_at: Date | null
}

export interface EmergencyEventView {
  id: string; memberId: string; status: EventRow['state']; dispatchStatus: 'not_supported'
  countdownEndsAt: string | null; activatedAt: string | null; endedAt: string | null
  location: { lat: number; lng: number; accuracyM: number | null; at: string } | null
  timeline: { at: string; type: string; detail: string | null }[]
  recipients: { name: string; deliveryStatus: 'queued' | 'sent' | 'failed'; channels: { channel: string; status: string }[] }[]
}

type Viewer = 'subject' | 'grant' | 'contact'

const SELECT_EVENT = Prisma.sql`SELECT e.id::text, e.subject_user_id::text AS subject_id, e.state, e.dispatch_status, e.countdown_ends_at, e.activated_at, e.cancelled_at, e.resolved_at,
  e.location_lat::text AS lat, e.location_lng::text AS lng, e.location_accuracy_m AS acc, e.location_captured_at AS captured_at FROM emergency_events e`

@Injectable()
export class EmergencyService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService,
    private readonly clock: Clock, private readonly consent: ConsentService, private readonly outbox: OutboxService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async entry(tx: Tx, eventId: string, kind: Kind, p: { actor?: string | null; target?: string | null; detail?: string | null } = {}): Promise<void> {
    await tx.emergencyTimelineEntry.create({ data: { eventId, kind, actorUserId: p.actor ?? null, targetUserId: p.target ?? null, detail: p.detail ?? null } })
  }

  private record(tx: Tx, action: string, actor: string, subject: string, id: string, ctx: RequestContext, details: Record<string, string | number | boolean | null> = {}) {
    return this.audit.record({ action, outcome: 'allowed', actorType: 'user', actorUserId: actor, subjectUserId: subject, resourceType: 'emergency_event', resourceId: id, scope: 'sos', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details }, tx)
  }

  /** Locks the event row and checks that `actor` is its subject (through the PEP, so account state and relationship rules apply). */
  private async lockOwn(tx: Tx, actor: string, eventId: string, ctx: RequestContext): Promise<EventRow> {
    const [row] = await tx.$queryRaw<EventRow[]>`${this.select()} WHERE e.id = ${eventId}::uuid FOR UPDATE OF e`
    if (!row) throw notFound()
    await this.policy.authorize({ actorId: actor, subjectId: row.subject_id, action: 'write', resourceType: 'sos_event', resourceId: eventId }, ctx, tx)
    return row
  }

  private select() {
    return SELECT_EVENT
  }

  // ------------------------------------------------------------------------------------------------------------------ commands

  async create(actor: string, body: EmergencyCreateBody, ctx: RequestContext): Promise<EmergencyEventView> {
    if (body.trigger === 'device') throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'trigger', message: 'Device-triggered SOS is unavailable: no device integration exists (Phase 23 is deferred). Use manual.' }] })
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId: actor, subjectId: actor, action: 'write', resourceType: 'sos_event' }, ctx, tx)
      const now = this.clock.now()
      const ends = new Date(now.getTime() + (body.countdownSeconds ?? DEFAULT_COUNTDOWN_SECONDS) * 1000)
      const ins = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO emergency_events (subject_user_id, trigger_source, state, started_at, countdown_ends_at)
        VALUES (${actor}::uuid, 'app_confirm', 'countdown', ${now}, ${ends}) ON CONFLICT DO NOTHING RETURNING id::text`
      const id = ins[0]?.id
      if (!id) throw new AppError('CONFLICT', 'An SOS event is already open for this account.')
      await this.entry(tx, id, 'created', { actor })
      await this.record(tx, 'emergency.event.created', actor, actor, id, ctx)
      return this.render(tx, id, 'subject')
    })
  }

  async activate(actor: string, eventId: string, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const ev = await this.lockOwn(tx, actor, eventId, ctx)
      if (ev.state !== 'countdown') throw new AppError('INVALID_STATE_TRANSITION', `An SOS in state ${ev.state} cannot be activated.`)
      const now = this.clock.now()
      await tx.$executeRaw`UPDATE emergency_events SET state = 'active', activated_at = ${now} WHERE id = ${eventId}::uuid`
      await this.entry(tx, eventId, 'activated', { actor })
      // Recorded because it is true and the user must be able to see it: nobody has been asked to dispatch help.
      await this.entry(tx, eventId, 'dispatch_not_supported')
      const recipients = await resolveRecipients(tx, this.policy, actor)
      if (recipients.length) await tx.emergencyRecipient.createMany({ data: recipients.map((r) => ({ eventId, userId: r.userId, source: r.source })), skipDuplicates: true })
      await this.outbox.add(tx, 'emergency.event.activated', { eventId, subjectId: actor })
      await this.record(tx, 'emergency.event.activated', actor, actor, eventId, ctx, { recipients: recipients.length })
      return this.render(tx, eventId, 'subject')
    })
  }

  async cancel(actor: string, eventId: string, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const ev = await this.lockOwn(tx, actor, eventId, ctx)
      if (ev.state !== 'countdown' && ev.state !== 'active') throw new AppError('INVALID_STATE_TRANSITION', `An SOS in state ${ev.state} cannot be cancelled.`)
      await tx.$executeRaw`UPDATE emergency_events SET state = 'cancelled', cancelled_at = ${this.clock.now()} WHERE id = ${eventId}::uuid`
      await this.entry(tx, eventId, 'cancelled', { actor })
      // Only an event that was announced needs an "ended" notice; a countdown cancelled in time never reached anyone.
      if (ev.state === 'active') await this.outbox.add(tx, 'emergency.event.ended', { eventId, subjectId: actor, outcome: 'cancelled' })
      await this.record(tx, 'emergency.event.cancelled', actor, actor, eventId, ctx, { from: ev.state })
      return this.render(tx, eventId, 'subject')
    })
  }

  async resolve(actor: string, eventId: string, body: EmergencyResolveBody, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const ev = await this.lockOwn(tx, actor, eventId, ctx)
      if (ev.state !== 'active') throw new AppError('INVALID_STATE_TRANSITION', `An SOS in state ${ev.state} cannot be resolved.`)
      await tx.$executeRaw`UPDATE emergency_events SET state = 'resolved', resolved_at = ${this.clock.now()}, resolution_outcome = ${body.outcome ?? null}, resolution_note = ${body.note ?? null} WHERE id = ${eventId}::uuid`
      await this.entry(tx, eventId, 'resolved', { actor, detail: body.outcome ?? null })
      await this.outbox.add(tx, 'emergency.event.ended', { eventId, subjectId: actor, outcome: 'resolved' })
      await this.record(tx, 'emergency.event.resolved', actor, actor, eventId, ctx, { outcome: body.outcome ?? null })
      return this.render(tx, eventId, 'subject')
    })
  }

  /**
   * Location is stored only while the event is active AND the subject's `emergency_location` consent is current. Nothing here
   * tracks anything: each call is one point the subject's app chose to send, and the previous point is replaced.
   */
  async updateLocation(actor: string, eventId: string, body: LocationUpdateBody, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const ev = await this.lockOwn(tx, actor, eventId, ctx)
      if (ev.state !== 'active') throw new AppError('INVALID_STATE_TRANSITION', 'Location can only be updated while the SOS is active.')
      if (!(await this.consent.hasCurrent(actor, 'emergency_location', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'emergency_location' })
      const at = new Date(body.at)
      const now = this.clock.now()
      if (at.getTime() > now.getTime() + LOCATION_FUTURE_SKEW_MS) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'at', message: 'The capture time is in the future.' }] })
      if (ev.activated_at && at.getTime() < ev.activated_at.getTime() - 60_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'at', message: 'The capture time is before the SOS started.' }] })
      const first = ev.lat === null
      await tx.$executeRaw`UPDATE emergency_events SET location_lat = ${body.lat}, location_lng = ${body.lng}, location_accuracy_m = ${body.accuracyM === undefined ? null : Math.round(body.accuracyM)}, location_captured_at = ${at} WHERE id = ${eventId}::uuid`
      if (first) await this.entry(tx, eventId, 'location_captured', { actor })
      // The coordinates are deliberately not written to the audit trail.
      await this.record(tx, 'emergency.event.location_updated', actor, actor, eventId, ctx)
    })
  }

  /** A recipient says "I have seen this". It records the fact; it does not change the event and opens no data. */
  async acknowledge(actor: string, eventId: string, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const [ev] = await tx.$queryRaw<EventRow[]>`${this.select()} WHERE e.id = ${eventId}::uuid FOR UPDATE OF e`
      const viewer = ev ? await this.viewerOf(tx, actor, ev, ctx) : null
      if (!ev || !viewer || viewer === 'subject') throw notFound()
      if (ev.state !== 'active') throw new AppError('INVALID_STATE_TRANSITION', `An SOS in state ${ev.state} cannot be acknowledged.`)
      const rec = await tx.emergencyRecipient.findUnique({ where: { eventId_userId: { eventId, userId: actor } } })
      if (!rec) throw notFound() // only someone who was told can acknowledge
      if (!rec.acknowledgedAt) {
        await tx.emergencyRecipient.update({ where: { eventId_userId: { eventId, userId: actor } }, data: { acknowledgedAt: this.clock.now() } })
        await this.entry(tx, eventId, 'contact_acknowledged', { actor, target: actor })
        await this.record(tx, 'emergency.event.acknowledged', actor, ev.subject_id, eventId, ctx, { via: viewer })
      }
      return this.render(tx, eventId, viewer)
    })
  }

  // ------------------------------------------------------------------------------------------------------------------- reads

  /** Which relationship (if any) lets `actor` read this event NOW. Evaluated on every read: nothing about it is cached or stored in a token. */
  private async viewerOf(tx: Tx, actor: string, ev: EventRow, ctx: RequestContext): Promise<Viewer | null> {
    if (ev.subject_id === actor) {
      await this.policy.authorize({ actorId: actor, subjectId: actor, action: 'read', resourceType: 'sos_event', resourceId: ev.id }, ctx, tx) // account state
      return 'subject'
    }
    // Others see an event only after it was announced, and an ended one only for a short while.
    if (ev.state === 'countdown') return null
    const ended = ev.cancelled_at ?? ev.resolved_at
    if (ended && this.clock.now().getTime() - ended.getTime() > this.env.EMERGENCY_READ_WINDOW_HOURS * 3_600_000) return null
    const d = await this.policy.decide({ actorId: actor, subjectId: ev.subject_id, action: 'read', resourceType: 'sos_event', resourceId: ev.id }, tx)
    if (d.effect === 'allow') {
      await this.policy.auditRead({ actorId: actor, subjectId: ev.subject_id, action: 'read', resourceType: 'sos_event', resourceId: ev.id }, d, ctx, tx)
      return 'grant'
    }
    if (await isLinkedContact(tx, ev.subject_id, actor)) {
      const was = await tx.emergencyRecipient.findUnique({ where: { eventId_userId: { eventId: ev.id, userId: actor } } })
      if (was) return 'contact'
    }
    return null
  }

  async get(actor: string, eventId: string, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const [ev] = await tx.$queryRaw<EventRow[]>`${this.select()} WHERE e.id = ${eventId}::uuid`
      const viewer = ev ? await this.viewerOf(tx, actor, ev, ctx) : null
      if (!ev || !viewer) throw notFound()
      return this.render(tx, eventId, viewer)
    })
  }

  async current(actor: string, memberId: string | undefined, ctx: RequestContext): Promise<EmergencyEventView> {
    return this.prisma.$transaction(async (tx) => {
      const subject = !memberId || memberId === 'me' ? actor : memberId.toLowerCase()
      const [ev] = await tx.$queryRaw<EventRow[]>`${this.select()} WHERE e.subject_user_id = ${subject}::uuid AND e.state IN ('countdown', 'active')`
      if (subject !== actor) await this.policy.authorize({ actorId: actor, subjectId: subject, action: 'read', resourceType: 'sos_event' }, ctx, tx)
      const viewer = ev ? await this.viewerOf(tx, actor, ev, ctx) : null
      if (!ev || !viewer) throw notFound()
      return this.render(tx, ev.id, viewer)
    })
  }

  private async render(tx: Tx, eventId: string, viewer: Viewer): Promise<EmergencyEventView> {
    const [ev] = await tx.$queryRaw<EventRow[]>`${this.select()} WHERE e.id = ${eventId}::uuid`
    if (!ev) throw notFound()
    const timeline = await tx.emergencyTimelineEntry.findMany({ where: { eventId }, orderBy: { id: 'asc' } })
    // Coordinates are shown only to the subject and to `sos` grant holders, only while the event is active, and only while the
    // subject's consent is still current. A contact (no grant) never sees them.
    const locationOk = ev.lat !== null && ev.lng !== null && ev.captured_at !== null && ev.state === 'active' && viewer !== 'contact' && (await this.consent.hasCurrent(ev.subject_id, 'emergency_location', tx))
    let recipients: EmergencyEventView['recipients'] = []
    if (viewer === 'subject' && ev.activated_at) recipients = await this.recipientsView(tx, eventId, ev.subject_id)
    return {
      id: ev.id, memberId: ev.subject_id, status: ev.state, dispatchStatus: 'not_supported', // constant on purpose: no dispatch exists (BD-13), so no stored value may ever make the API claim one
      countdownEndsAt: ev.countdown_ends_at ? ev.countdown_ends_at.toISOString() : null, activatedAt: ev.activated_at ? ev.activated_at.toISOString() : null,
      endedAt: (ev.cancelled_at ?? ev.resolved_at)?.toISOString() ?? null,
      location: locationOk ? { lat: Number(ev.lat), lng: Number(ev.lng), accuracyM: ev.acc, at: (ev.captured_at as Date).toISOString() } : null,
      timeline: timeline.map((t) => ({ at: t.at.toISOString(), type: TIMELINE_TYPE[t.kind as Kind], detail: viewer === 'subject' ? t.detail : null })),
      recipients,
    }
  }

  /** What the SUBJECT sees about who was told and how: the in-app result is real; sms and push are shown as what they are. */
  private async recipientsView(tx: Tx, eventId: string, subjectId: string): Promise<EmergencyEventView['recipients']> {
    const recs = await tx.emergencyRecipient.findMany({ where: { eventId } })
    const contacts = await tx.emergencyContact.findMany({ where: { userId: subjectId }, orderBy: { priority: 'asc' } })
    const nameOf = async (userId: string): Promise<string> => contacts.find((c) => c.contactUserId === userId)?.name ?? (await tx.userProfile.findUnique({ where: { userId }, select: { fullName: true } }))?.fullName ?? 'Người thân'
    const out: EmergencyEventView['recipients'] = []
    for (const r of recs) {
      const n = await tx.notification.findUnique({ where: { recipientUserId_sourceKey: { recipientUserId: r.userId, sourceKey: `em:${eventId}:activated` } }, include: { deliveries: true } })
      const channels = [{ channel: 'in_app', status: n ? (n.deliveries.find((d) => d.channel === 'in_app')?.status ?? 'queued') : 'queued' }, ...(n?.deliveries.filter((d) => d.channel !== 'in_app').map((d) => ({ channel: d.channel, status: d.status })) ?? [])]
      const inApp = channels[0]?.status
      out.push({ name: await nameOf(r.userId), deliveryStatus: inApp === 'sent' ? 'sent' : inApp === 'failed' ? 'failed' : 'queued', channels })
    }
    // Registered contacts who are not PUSO accounts cannot be reached: there is no SMS provider. Say so instead of leaving them out.
    for (const c of contacts.filter((c) => !c.contactUserId)) out.push({ name: c.name, deliveryStatus: 'failed', channels: [{ channel: 'sms', status: 'not_supported' }] })
    return out
  }
}
