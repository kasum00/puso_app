import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import type { AppointmentCancelBody, AppointmentCreateBody, AppointmentListQuery, AppointmentRescheduleBody } from './schemas'

export interface AppointmentView {
  id: string; memberId: string; providerId: string; doctorId: string | null; department: string | null; startsAt: string; endsAt: string | null
  status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'completed' | 'no_show'; reason: string | null; bookedByUserId: string; createdAt: string; providerReference: string | null
}
export interface FollowUpView { appointmentId: string; source: 'provider' | 'user_entered' | 'none'; items: { kind: string; text: string; dueAt: string | null }[] }

interface Row {
  id: string; patient: string; provider_id: string; doctor_id: string | null; department: string | null; starts_at: Date; ends_at: Date | null
  status: AppointmentView['status']; reason: string | null; booked_by: string; created_at: Date; external_ref: string | null
}
const SELECT = Prisma.sql`SELECT a.id::text, a.patient_user_id::text AS patient, a.provider_id::text, a.doctor_id::text, a.department, a.starts_at, a.ends_at, a.status, a.reason, a.booked_by::text, a.created_at, a.external_ref FROM appointments a`
const ACTIVE = ['pending', 'confirmed']
const HORIZON_DAYS = 366

const view = (r: Row): AppointmentView => ({
  id: r.id, memberId: r.patient, providerId: r.provider_id, doctorId: r.doctor_id, department: r.department, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at?.toISOString() ?? null,
  status: r.status, reason: r.reason, bookedByUserId: r.booked_by, createdAt: r.created_at.toISOString(), providerReference: r.external_ref,
})
const uniqueViolation = (e: unknown): string | null => {
  const msg = e instanceof Error ? e.message : ''
  if (!/23505|duplicate key/i.test(msg)) return null
  return /appointments_no_double_booking/.test(msg) ? 'double' : /appointments_no_duplicate_request/.test(msg) ? 'duplicate' : 'other'
}

/**
 * Appointment REQUESTS (BD-65). Created `pending`; nothing in PUSO confirms, declines or completes one (the provider side is not built):
 * those transitions are made by staff tooling and are guarded by a database trigger. A double booking is refused by the DATABASE (partial
 * unique indexes), so two concurrent requests for the same doctor and instant give exactly one success and one `SLOT_TAKEN`.
 */
@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly outbox: OutboxService,
    private readonly clock: Clock, @Inject(ENV) private readonly env: Env,
  ) {}

  private visible(alias: string): Prisma.Sql { return this.env.CATALOG_FIXTURE_MODE ? Prisma.sql`TRUE` : Prisma.raw(`${alias}.source = 'puso_entered'`) }

  /** Everything that decides whether (doctor, instant) may be requested. Throws the documented 422 for a time nobody offered. */
  private async checkTarget(tx: Tx, providerId: string, doctorId: string | undefined, startsAt: Date, now: Date): Promise<{ endsAt: Date | null; department: string | null }> {
    const [prov] = await tx.$queryRaw<{ accepts: boolean }[]>`SELECT p.accepts_online_booking AS accepts FROM healthcare_providers p WHERE p.id = ${providerId}::uuid AND p.active AND ${this.visible('p')}`
    if (!prov) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'providerId', message: 'Unknown provider' }] })
    if (!prov.accepts) throw new AppError('SLOT_UNAVAILABLE', 'This provider does not accept booking requests through PUSO.')
    if (startsAt.getTime() <= now.getTime()) throw new AppError('SLOT_UNAVAILABLE', 'The requested time is in the past.')
    if (startsAt.getTime() > now.getTime() + HORIZON_DAYS * 86_400_000) throw new AppError('SLOT_UNAVAILABLE', 'The requested time is too far ahead.')
    if (!doctorId) return { endsAt: null, department: null }
    const [doc] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM doctors d WHERE d.id = ${doctorId}::uuid AND d.provider_id = ${providerId}::uuid AND d.active AND ${this.visible('d')}`
    if (!doc || Number(doc.n) === 0) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'doctorId', message: 'Unknown doctor for this provider' }] })
    // A doctor with entered slots can only be requested at one of them; with none there is no published availability (source: none) and
    // the person is asking for a time that the provider will answer.
    const [any] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM doctor_availability_slots WHERE doctor_id = ${doctorId}::uuid`
    if (Number(any?.n ?? 0) === 0) return { endsAt: null, department: null }
    const [slot] = await tx.$queryRaw<{ ends_at: Date }[]>`SELECT ends_at FROM doctor_availability_slots WHERE doctor_id = ${doctorId}::uuid AND starts_at = ${startsAt}`
    if (!slot) throw new AppError('SLOT_UNAVAILABLE', 'The doctor has no availability at that time.')
    return { endsAt: slot.ends_at, department: null }
  }

  async create(actorId: string, body: AppointmentCreateBody, ctx: RequestContext): Promise<AppointmentView> {
    const subjectId = body.memberId === 'me' ? actorId : body.memberId.toLowerCase()
    if (body.shareScopes && body.shareScopes.length > 0) {
      throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'shareScopes', message: 'Sharing data with a provider is not supported; use a provider data request.' }] })
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'appointment' }, ctx, tx)
        const now = this.clock.now()
        const startsAt = new Date(body.startsAt)
        const t = await this.checkTarget(tx, body.providerId, body.doctorId, startsAt, now)
        const [row] = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO appointments (patient_user_id, booked_by, provider_id, doctor_id, department, starts_at, ends_at, reason)
          VALUES (${subjectId}::uuid, ${actorId}::uuid, ${body.providerId}::uuid, ${body.doctorId ?? null}::uuid, ${body.department ?? null}, ${startsAt}, ${t.endsAt}, ${body.reason ?? null})
          RETURNING id::text`
        const id = (row as { id: string }).id
        await tx.$executeRaw`INSERT INTO appointment_events (appointment_id, kind, actor_user_id) VALUES (${id}::uuid, 'requested', ${actorId}::uuid)`
        await this.outbox.add(tx, 'appointments.appointment.requested', { appointmentId: id, subjectId })
        // Ids only: no reason text, no provider or doctor name.
        await this.audit.record({ action: 'appointment.requested', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'appointment', resourceId: id, scope: 'appointments', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
        return this.one(tx, id)
      })
    } catch (e) {
      const u = uniqueViolation(e)
      if (u === 'duplicate') throw new AppError('CONFLICT', 'You already have an active request for this provider and time.')
      if (u) throw new AppError('SLOT_TAKEN')
      throw e
    }
  }

  private async one(tx: Tx, id: string): Promise<AppointmentView> {
    const [r] = await tx.$queryRaw<Row[]>`${SELECT} WHERE a.id = ${id}::uuid`
    return view(r as Row)
  }

  async get(actorId: string, id: string, ctx: RequestContext): Promise<AppointmentView> {
    return this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<Row[]>`${SELECT} WHERE a.id = ${id}::uuid`
      if (!r) throw notFound()
      const req = { actorId, subjectId: r.patient, action: 'read', resourceType: 'appointment', resourceId: id } as const
      const d = await this.policy.authorize(req, ctx, tx) // a stranger gets the same 404 as a missing id
      await this.policy.auditRead(req, d, ctx, tx)
      return view(r)
    })
  }

  async list(actorId: string, q: AppointmentListQuery, ctx: RequestContext): Promise<{ items: AppointmentView[]; page: { nextCursor: string | null } }> {
    return this.prisma.$transaction(async (tx) => {
      let subjects: string[]
      if (q.memberId && q.memberId !== 'me' && q.memberId.toLowerCase() !== actorId) {
        const m = q.memberId.toLowerCase()
        const req = { actorId, subjectId: m, action: 'read', resourceType: 'appointment' } as const
        await this.policy.auditRead(req, await this.policy.authorize(req, ctx, tx), ctx, tx)
        subjects = [m]
      } else if (q.memberId) {
        subjects = [actorId]
      } else {
        // Me plus everyone whose `appointments` scope I currently hold — decided by the same policy as a single read.
        const access = await this.policy.effectiveAccess(actorId, undefined, tx)
        const visible = access.filter((a) => a.scopes.includes('appointments'))
        subjects = [actorId, ...visible.map((a) => a.subjectId)]
        for (const a of visible) await this.policy.auditRead({ actorId, subjectId: a.subjectId, action: 'read', resourceType: 'appointment' }, { effect: 'allow', basis: 'grant', scope: 'appointments', level: a.level, grantSetIds: a.grantSetIds, expiresAt: a.expiresAt }, ctx, tx)
      }
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const curAt = cur ? new Date(cur.sort) : null
      if (cur && (Number.isNaN((curAt as Date).getTime()) || !/^[0-9a-f-]{36}$/.test(cur.id))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
      const rows = await tx.$queryRaw<Row[]>`
        ${SELECT} WHERE a.patient_user_id = ANY (${subjects}::uuid[])
          ${q.status ? Prisma.sql`AND a.status = ${q.status}` : Prisma.empty}
          ${q.from ? Prisma.sql`AND a.starts_at >= ${new Date(q.from)}` : Prisma.empty}
          ${q.to ? Prisma.sql`AND a.starts_at < ${new Date(q.to)}` : Prisma.empty}
          ${cur && curAt ? Prisma.sql`AND (a.starts_at, a.id) < (${curAt}, ${cur.id}::uuid)` : Prisma.empty}
        ORDER BY a.starts_at DESC, a.id DESC LIMIT ${q.limit + 1}`
      const more = rows.length > q.limit
      const page = more ? rows.slice(0, q.limit) : rows
      const last = page[page.length - 1]
      return { items: page.map(view), page: { nextCursor: more && last ? encodeCursor({ sort: last.starts_at.toISOString(), id: last.id }) : null } }
    })
  }

  /** Locks the row, then authorizes as the owner (only the subject writes, BD-46). A stranger and a missing id are both 404. */
  private async lockOwn(tx: Tx, actorId: string, id: string, ctx: RequestContext): Promise<Row> {
    const [r] = await tx.$queryRaw<Row[]>`${SELECT} WHERE a.id = ${id}::uuid FOR UPDATE OF a`
    if (!r) throw notFound()
    await this.policy.authorize({ actorId, subjectId: r.patient, action: 'write', resourceType: 'appointment', resourceId: id }, ctx, tx)
    return r
  }

  async reschedule(actorId: string, id: string, body: AppointmentRescheduleBody, ctx: RequestContext): Promise<AppointmentView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await this.lockOwn(tx, actorId, id, ctx)
        if (!ACTIVE.includes(r.status)) throw new AppError('INVALID_STATE_TRANSITION', `A ${r.status} appointment cannot be rescheduled.`)
        const now = this.clock.now()
        const startsAt = new Date(body.startsAt)
        const doctorId = body.doctorId ?? r.doctor_id ?? undefined
        if (startsAt.getTime() === r.starts_at.getTime() && doctorId === (r.doctor_id ?? undefined)) return view(r) // same request again: nothing changes
        const t = await this.checkTarget(tx, r.provider_id, doctorId, startsAt, now)
        // A moved request must be answered again by the provider: a confirmed appointment goes back to pending.
        await tx.$executeRaw`UPDATE appointments SET starts_at = ${startsAt}, ends_at = ${t.endsAt}, doctor_id = ${doctorId ?? null}::uuid, status = 'pending', external_ref = NULL, updated_at = ${now} WHERE id = ${id}::uuid`
        await tx.$executeRaw`INSERT INTO appointment_events (appointment_id, kind, previous_starts_at, actor_user_id) VALUES (${id}::uuid, 'rescheduled', ${r.starts_at}, ${actorId}::uuid)`
        await this.outbox.add(tx, 'appointments.appointment.rescheduled', { appointmentId: id, subjectId: r.patient })
        await this.audit.record({ action: 'appointment.rescheduled', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: r.patient, resourceType: 'appointment', resourceId: id, scope: 'appointments', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
        return this.one(tx, id)
      })
    } catch (e) {
      const u = uniqueViolation(e)
      if (u === 'duplicate') throw new AppError('CONFLICT', 'You already have an active request for this provider and time.')
      if (u) throw new AppError('SLOT_TAKEN')
      throw e
    }
  }

  async cancel(actorId: string, id: string, _body: AppointmentCancelBody, ctx: RequestContext): Promise<AppointmentView> {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.lockOwn(tx, actorId, id, ctx)
      if (!ACTIVE.includes(r.status)) throw new AppError('INVALID_STATE_TRANSITION', `A ${r.status} appointment cannot be cancelled.`)
      await tx.$executeRaw`UPDATE appointments SET status = 'cancelled', updated_at = ${this.clock.now()} WHERE id = ${id}::uuid`
      await tx.$executeRaw`INSERT INTO appointment_events (appointment_id, kind, actor_user_id) VALUES (${id}::uuid, 'cancelled', ${actorId}::uuid)`
      await this.outbox.add(tx, 'appointments.appointment.cancelled', { appointmentId: id, subjectId: r.patient })
      await this.audit.record({ action: 'appointment.cancelled', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: r.patient, resourceType: 'appointment', resourceId: id, scope: 'appointments', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return this.one(tx, id)
    })
  }

  /** Instructions after a visit exist only if the PROVIDER side entered them; otherwise `source: none` (screen 75 says so). */
  async followUp(actorId: string, id: string, ctx: RequestContext): Promise<FollowUpView> {
    return this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<Row[]>`${SELECT} WHERE a.id = ${id}::uuid`
      if (!r) throw notFound()
      const req = { actorId, subjectId: r.patient, action: 'read', resourceType: 'appointment_followup', resourceId: id } as const
      const d = await this.policy.authorize(req, ctx, tx)
      const [f] = await tx.$queryRaw<{ items: unknown }[]>`SELECT items FROM follow_up_instructions WHERE appointment_id = ${id}::uuid ORDER BY created_at DESC, id DESC LIMIT 1`
      await this.policy.auditRead(req, d, ctx, tx)
      if (!f || !Array.isArray(f.items)) return { appointmentId: id, source: 'none', items: [] }
      const KINDS = ['instruction', 'medication', 'test', 'revisit']
      const items = (f.items as { kind?: unknown; text?: unknown; dueAt?: unknown }[])
        .filter((i) => typeof i.text === 'string' && typeof i.kind === 'string' && KINDS.includes(i.kind))
        .map((i) => ({ kind: i.kind as string, text: i.text as string, dueAt: typeof i.dueAt === 'string' ? i.dueAt : null }))
      return { appointmentId: id, source: 'provider', items }
    })
  }
}
