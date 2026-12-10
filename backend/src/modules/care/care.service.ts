import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy, authorizeRequest, mayRequest } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { localDateOf, addDays, startOfLocalDay } from '../medications'
import { createNotification, NOTIFICATION_CHANNELS, type ChannelAdapter } from '../notifications'

import { MAX_NUDGES_PER_PAIR_PER_DAY, MAX_OPEN_TASKS_PER_PAIR, MAX_TASKS_PER_PAIR_PER_DAY, type CareTaskCreateBody, type CareTaskListQuery, type CareTaskPatchBody, type NudgeCreateBody } from './schemas'

export interface CareTaskView {
  id: string; memberId: string; memberName: string | null; requesterId: string; requesterName: string | null
  kind: string; dueAt: string | null; status: 'open' | 'done' | 'declined' | 'cancelled'; respondedAt: string | null; createdAt: string
}
interface Row { id: string; subject: string; requester: string; kind: string; due_at: Date | null; status: CareTaskView['status']; responded_at: Date | null; created_at: Date }
const TZ = 'Asia/Ho_Chi_Minh'
/** Seconds to wait: the cap is per local day, so 24 h is a safe upper bound (never 0). */
/** The daily caps reset at the next local midnight: Retry-After is the real number of seconds until then (at least 1), not a constant day. */
const untilNextDay = (now: Date): number => Math.max(1, Math.ceil((startOfLocalDay(addDays(localDateOf(now, TZ), 1), TZ).getTime() - now.getTime()) / 1000))

/**
 * Care tasks and nudges (Phase 35, BD-97/BD-102). A task is a REQUEST a relative sends to the subject: the subject answers with a fixed choice and
 * nothing about their health or feelings is recorded by answering. Read access never implies the right to ask: that needs the subject's explicit
 * `care_requests` grant + `lifestyle_family_checkin` consent, re-checked on every call. Notifications carry ids and codes only.
 */
@Injectable()
export class CareService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly consent: ConsentService, private readonly audit: AuditService, private readonly clock: Clock,
    @Inject(NOTIFICATION_CHANNELS) private readonly adapters: readonly ChannelAdapter[],
  ) {}

  private async names(tx: Tx, ids: string[]): Promise<Map<string, string>> {
    const found = ids.length ? await tx.userProfile.findMany({ where: { userId: { in: [...new Set(ids)] } }, select: { userId: true, fullName: true } }) : []
    return new Map(found.map((p) => [p.userId, p.fullName]))
  }
  private view(r: Row, names: Map<string, string>): CareTaskView {
    return { id: r.id, memberId: r.subject, memberName: names.get(r.subject) ?? null, requesterId: r.requester, requesterName: names.get(r.requester) ?? null, kind: r.kind, dueAt: r.due_at?.toISOString() ?? null, status: r.status, respondedAt: r.responded_at?.toISOString() ?? null, createdAt: r.created_at.toISOString() }
  }
  private static readonly SELECT = 'SELECT t.id::text, t.subject_user_id::text AS subject, t.requester_user_id::text AS requester, t.kind, t.due_at, t.status, t.responded_at, t.created_at FROM care_tasks t'

  private async lock(tx: Tx, a: string, b: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`care:${a}:${b}`}))` // serializes the limit checks of one pair
  }

  async create(actorId: string, body: CareTaskCreateBody, ctx: RequestContext): Promise<CareTaskView> {
    return this.prisma.$transaction(async (tx) => {
      const subjectId = body.memberId
      if (subjectId === actorId) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'memberId', message: 'Không thể giao việc cho chính mình' }] })
      await authorizeRequest(this.policy, this.consent, actorId, subjectId, ctx, tx)
      const now = this.clock.now()
      if (body.dueAt !== undefined) {
        const due = Date.parse(body.dueAt)
        if (due <= now.getTime() || due > now.getTime() + 30 * 86_400_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'dueAt', message: 'Hạn phải trong 30 ngày tới' }] })
      }
      await this.lock(tx, actorId, subjectId)
      const [open] = await tx.$queryRaw<{ n: bigint; dup: bigint }[]>`SELECT count(*) AS n, count(*) FILTER (WHERE kind = ${body.kind}) AS dup FROM care_tasks WHERE requester_user_id = ${actorId}::uuid AND subject_user_id = ${subjectId}::uuid AND status = 'open'`
      if (Number(open?.dup ?? 0) > 0) throw new AppError('CONFLICT', 'Việc này đã được gửi và đang chờ trả lời')
      if (Number(open?.n ?? 0) >= MAX_OPEN_TASKS_PER_PAIR) throw new AppError('LIMIT_REACHED', 'Đã đạt số việc đang chờ tối đa')
      const today = localDateOf(now, TZ)
      const [made] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM care_tasks WHERE requester_user_id = ${actorId}::uuid AND subject_user_id = ${subjectId}::uuid AND (created_at AT TIME ZONE ${TZ})::date = ${today}::date`
      if (Number(made?.n ?? 0) >= MAX_TASKS_PER_PAIR_PER_DAY) throw new AppError('RATE_LIMITED', 'Đã gửi quá nhiều việc trong ngày', { retryAfter: untilNextDay(now) })
      const [row] = await tx.$queryRaw<Row[]>`INSERT INTO care_tasks (subject_user_id, requester_user_id, kind, due_at) VALUES (${subjectId}::uuid, ${actorId}::uuid, ${body.kind}, ${body.dueAt ? new Date(body.dueAt) : null})
        RETURNING id::text, subject_user_id::text AS subject, requester_user_id::text AS requester, kind, due_at, status, responded_at, created_at`
      const task = row as Row
      await createNotification(tx, { recipientUserId: subjectId, templateCode: 'care.task_requested', params: { kind: body.kind }, aboutSubjectId: actorId, linkPath: '/family/tasks', sourceKey: `care:task:${task.id}` }, this.adapters, now)
      await this.audit.record({ action: 'care.task.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'care_request', resourceId: task.id, scope: 'care_requests', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: body.kind } }, tx)
      return this.view(task, await this.names(tx, [actorId, subjectId]))
    })
  }

  /** `received` = what relatives asked of ME; `sent` = what I asked. A row is listed only while the requester may still ask (grant + consent), so revocation is immediate. */
  async list(actorId: string, q: CareTaskListQuery): Promise<{ items: CareTaskView[] }> {
    return this.prisma.$transaction(async (tx) => {
      const received = q.role === 'received'
      const rows = await tx.$queryRawUnsafe<Row[]>(
        `${CareService.SELECT} WHERE ${received ? 't.subject_user_id' : 't.requester_user_id'} = $1::uuid ${q.status ? 'AND t.status = $3' : ''} ORDER BY t.created_at DESC, t.id DESC LIMIT $2`,
        ...(q.status ? [actorId, q.limit * 3, q.status] : [actorId, q.limit * 3]),
      )
      const ok = new Map<string, boolean>()
      const keep: Row[] = []
      for (const r of rows) {
        const key = received ? r.requester : r.subject
        if (!ok.has(key)) ok.set(key, received ? await mayRequest(this.policy, this.consent, key, actorId, tx) : await mayRequest(this.policy, this.consent, actorId, key, tx))
        if (ok.get(key)) keep.push(r)
        if (keep.length === q.limit) break
      }
      const names = await this.names(tx, keep.flatMap((r) => [r.subject, r.requester]))
      return { items: keep.map((r) => this.view(r, names)) }
    })
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [r] = await tx.$queryRawUnsafe<Row[]>(`${CareService.SELECT} WHERE t.id = $1::uuid FOR UPDATE`, id)
    if (!r) throw notFound()
    return r
  }

  /** Only the subject answers, with `done` or `declined`. Anyone else (including the requester) gets 404: the id never selects an owner. */
  async answer(actorId: string, id: string, body: CareTaskPatchBody, ctx: RequestContext): Promise<CareTaskView> {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.load(tx, id)
      if (r.subject !== actorId) throw notFound()
      if (!(await mayRequest(this.policy, this.consent, r.requester, actorId, tx))) throw notFound() // the requester no longer holds the grant: the request is gone for the subject too
      if (r.status !== 'open') throw new AppError('CONFLICT', 'Việc này đã được trả lời hoặc đã hủy')
      const now = this.clock.now()
      await tx.$executeRaw`UPDATE care_tasks SET status = ${body.status}, responded_at = ${now} WHERE id = ${id}::uuid`
      await createNotification(tx, { recipientUserId: r.requester, templateCode: 'care.task_answered', params: { kind: r.kind, status: body.status }, aboutSubjectId: actorId, aboutScope: 'care_requests', linkPath: '/family/tasks', sourceKey: `care:task:${id}:answer` }, this.adapters, now)
      await this.audit.record({ action: 'care.task.answered', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'care_request', resourceId: id, scope: 'care_requests', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: r.kind, status: body.status } }, tx)
      const [after] = await tx.$queryRawUnsafe<Row[]>(`${CareService.SELECT} WHERE t.id = $1::uuid`, id)
      return this.view(after as Row, await this.names(tx, [r.subject, r.requester]))
    })
  }

  /** The requester withdraws an OPEN request of theirs. Not the subject, not a stranger: 404. */
  async cancel(actorId: string, id: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.load(tx, id)
      if (r.requester !== actorId) throw notFound()
      if (r.status !== 'open') throw new AppError('CONFLICT', 'Việc này đã được trả lời hoặc đã hủy')
      await tx.$executeRaw`UPDATE care_tasks SET status = 'cancelled', responded_at = ${this.clock.now()} WHERE id = ${id}::uuid`
      await this.audit.record({ action: 'care.task.cancelled', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: r.subject, resourceType: 'care_request', resourceId: id, scope: 'care_requests', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: r.kind } }, tx)
    })
  }

  /**
   * An in-app nudge (BD-97): no SMS/push claim, at most 3 a day per sender→recipient pair. A recipient who turned the inbox off still gets a normal
   * 202 — the sender cannot learn the recipient's preferences.
   */
  async nudge(actorId: string, memberId: string, body: NudgeCreateBody, ctx: RequestContext): Promise<{ id: string; sentAt: string }> {
    return this.prisma.$transaction(async (tx) => {
      if (memberId === 'me' || memberId === actorId) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'memberId', message: 'Không thể nhắc chính mình' }] })
      await authorizeRequest(this.policy, this.consent, actorId, memberId, ctx, tx)
      await this.lock(tx, actorId, memberId)
      const now = this.clock.now()
      const today = localDateOf(now, TZ)
      const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM care_nudges WHERE sender_user_id = ${actorId}::uuid AND recipient_user_id = ${memberId}::uuid AND local_date = ${today}::date`
      if (Number(n?.n ?? 0) >= MAX_NUDGES_PER_PAIR_PER_DAY) throw new AppError('RATE_LIMITED', 'Đã nhắc quá số lần cho phép trong ngày', { retryAfter: untilNextDay(now) })
      const [row] = await tx.$queryRaw<{ id: string; created_at: Date }[]>`INSERT INTO care_nudges (sender_user_id, recipient_user_id, kind, local_date) VALUES (${actorId}::uuid, ${memberId}::uuid, ${body.kind}, ${today}::date) RETURNING id::text, created_at`
      const nudge = row as { id: string; created_at: Date }
      await createNotification(tx, { recipientUserId: memberId, templateCode: 'care.nudge', params: { kind: body.kind }, aboutSubjectId: actorId, linkPath: '/family/tasks', sourceKey: `care:nudge:${nudge.id}` }, this.adapters, now)
      await this.audit.record({ action: 'care.nudge.sent', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: memberId, resourceType: 'care_request', resourceId: nudge.id, scope: 'care_requests', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: body.kind } }, tx)
      return { id: nudge.id, sentAt: nudge.created_at.toISOString() }
    })
  }
}
