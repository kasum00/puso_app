import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { decodeCursor, toPage, type Page } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import type { AlertListQuery, AlertPatchBody } from './schemas'

/**
 * Alert state machine (API_DESIGN / DATABASE_DESIGN §3.7): forward only, `resolved` is final.
 *   new → acknowledged | follow_up | resolved ;  acknowledged → follow_up | resolved ;  follow_up → resolved
 */
export const ALERT_TRANSITIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  new: ['acknowledged', 'follow_up', 'resolved'],
  acknowledged: ['follow_up', 'resolved'],
  follow_up: ['resolved'],
  resolved: [],
})

/** Contract severities are coarser than the rule registry's five levels. */
const SEVERITY_TO_API: Record<string, 'info' | 'attention' | 'urgent'> = { monitor: 'info', attention: 'attention', recommended_checkup: 'attention', urgent: 'urgent', emergency: 'urgent' }
const API_TO_SEVERITIES: Record<string, string[]> = { info: ['monitor'], attention: ['attention', 'recommended_checkup'], urgent: ['urgent', 'emergency'] }

export interface AlertView {
  id: string; memberId: string; kind: 'clinical_rule' | 'technical'; ruleCode: string; ruleVersion: string; severity: 'info' | 'attention' | 'urgent'
  title: string; body: string; metric: string | null; windowFrom: string | null; windowTo: string | null
  state: string; read: boolean; createdAt: string; suggestedActions: { code: string; label: string }[]
}

interface Row {
  id: string; subject_id: string; kind: 'clinical' | 'technical'; code: string; version: number; severity: string; wording: unknown; evidence: unknown
  wf: Date | null; wt: Date | null; state: string; triggered_at: Date; read: boolean | null
}

const SELECT = (me: string) => Prisma.sql`
  SELECT a.id::text, a.subject_user_id::text AS subject_id, r.kind, r.code, r.version, a.severity, r.approved_wording AS wording, a.evidence,
         lower(a.data_window) AS wf, upper(a.data_window) AS wt, a.state, a.triggered_at,
         (SELECT ar.read_at IS NOT NULL FROM alert_recipients ar WHERE ar.alert_id = a.id AND ar.user_id = ${me}::uuid) AS read
  FROM health_alerts a JOIN alert_rules r ON r.id = a.rule_id`

@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly clock: Clock) {}

  private view(r: Row): AlertView {
    const w = (r.wording ?? {}) as { title?: string; body?: string; actions?: { code: string; label: string }[] }
    const ev = (r.evidence ?? {}) as { metric?: unknown }
    return {
      id: r.id, memberId: r.subject_id, kind: r.kind === 'clinical' ? 'clinical_rule' : 'technical', ruleCode: r.code, ruleVersion: String(r.version),
      severity: SEVERITY_TO_API[r.severity] ?? 'attention', title: w.title ?? '', body: w.body ?? '', metric: typeof ev.metric === 'string' ? ev.metric : null,
      windowFrom: r.wf ? r.wf.toISOString() : null, windowTo: r.wt ? r.wt.toISOString() : null, state: r.state, read: r.read === true, createdAt: r.triggered_at.toISOString(),
      suggestedActions: Array.isArray(w.actions) ? w.actions : [],
    }
  }

  /** Subjects whose alerts this user may list NOW: themselves plus everyone who granted them `alerts`. */
  private async visibleSubjects(userId: string, tx: Tx): Promise<string[]> {
    const access = await this.policy.effectiveAccess(userId, undefined, tx)
    return [userId, ...access.filter((a) => a.scopes.includes('alerts')).map((a) => a.subjectId)]
  }

  async list(userId: string, q: AlertListQuery, ctx: RequestContext): Promise<Page<AlertView>> {
    return this.prisma.$transaction(async (tx) => {
      let subjects = await this.visibleSubjects(userId, tx)
      if (q.memberId) {
        const target = q.memberId === 'me' ? userId : q.memberId.toLowerCase()
        // Asking for a specific member goes through the PEP so the answer (404 / 403 / list) and the audit are the standard ones.
        const d = await this.policy.authorize({ actorId: userId, subjectId: target, action: 'read', resourceType: 'alert' }, ctx, tx)
        await this.policy.auditRead({ actorId: userId, subjectId: target, action: 'read', resourceType: 'alert' }, d, ctx, tx)
        subjects = [target]
      }
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const rows = await tx.$queryRaw<Row[]>`${SELECT(userId)}
        WHERE a.subject_user_id = ANY(${subjects}::uuid[])
          ${q.state ? Prisma.sql`AND a.state = ${q.state}` : Prisma.empty}
          ${q.severity ? Prisma.sql`AND a.severity = ANY(${API_TO_SEVERITIES[q.severity] ?? []}::text[])` : Prisma.empty}
          ${cur ? Prisma.sql`AND (a.triggered_at, a.id) < (${new Date(cur.sort)}, ${cur.id}::uuid)` : Prisma.empty}
        ORDER BY a.triggered_at DESC, a.id DESC LIMIT ${q.limit + 1}`
      return toPage(rows.map((r) => this.view(r)), q.limit, (v) => ({ sort: v.createdAt, id: v.id }))
    })
  }

  private async load(tx: Tx, userId: string, id: string): Promise<Row> {
    const [row] = await tx.$queryRaw<Row[]>`${SELECT(userId)} WHERE a.id = ${id}::uuid`
    if (!row) throw notFound()
    return row
  }

  async get(userId: string, id: string, ctx: RequestContext): Promise<AlertView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.load(tx, userId, id)
      // The alert's subject decides: the id never selects an owner. Unrelated users get the same 404 as a missing alert.
      const req = { actorId: userId, subjectId: row.subject_id, action: 'read', resourceType: 'alert', resourceId: id } as const
      const d = await this.policy.authorize(req, ctx, tx)
      await this.policy.auditRead(req, d, ctx, tx)
      return this.view(row)
    })
  }

  async patch(userId: string, id: string, body: AlertPatchBody, ctx: RequestContext): Promise<AlertView> {
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ subject_id: string; state: string }[]>`SELECT subject_user_id::text AS subject_id, state FROM health_alerts WHERE id = ${id}::uuid FOR UPDATE`
      if (!locked) throw notFound()
      // Handling an alert is the subject's own act (a relative's read_write grant never authorizes it: BD-46).
      await this.policy.authorize({ actorId: userId, subjectId: locked.subject_id, action: 'write', resourceType: 'alert', resourceId: id }, ctx, tx)
      if (!(ALERT_TRANSITIONS[locked.state] ?? []).includes(body.state)) throw new AppError('INVALID_STATE_TRANSITION', `An alert in state ${locked.state} cannot move to ${body.state}.`)
      const now = this.clock.now()
      await tx.$executeRaw`UPDATE health_alerts SET state = ${body.state}, resolved_at = ${body.state === 'resolved' ? now : null} WHERE id = ${id}::uuid`
      await tx.alertEvent.create({ data: { alertId: id, fromState: locked.state, toState: body.state, actorUserId: userId, note: body.note ?? null } })
      await this.audit.record({ action: 'alerts.alert.state_changed', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: locked.subject_id, resourceType: 'health_alert', resourceId: id, scope: 'alerts', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { from: locked.state, to: body.state } }, tx)
      return this.view(await this.load(tx, userId, id))
    })
  }

  /**
   * Per-recipient "read". Authorization is decided first (AccessPolicy, today), then the read mark is recorded for the caller — also
   * for someone granted access after the alert was created, who has no recipient row yet. Read state never opens anything.
   */
  async markRead(userId: string, id: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.load(tx, userId, id)
      await this.policy.authorize({ actorId: userId, subjectId: row.subject_id, action: 'read', resourceType: 'alert', resourceId: id }, ctx, tx)
      await tx.$executeRaw`
        INSERT INTO alert_recipients (alert_id, user_id, read_at) VALUES (${id}::uuid, ${userId}::uuid, ${this.clock.now()})
        ON CONFLICT (alert_id, user_id) DO UPDATE SET read_at = COALESCE(alert_recipients.read_at, EXCLUDED.read_at)`
    })
  }
}
