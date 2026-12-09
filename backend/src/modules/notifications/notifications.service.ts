import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AppError, notFound } from '../../common/errors/app-error'
import { decodeCursor, toPage, type Page } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import { CARE_INBOUND_TEMPLATES, mayRequest } from '../access'
import { ConsentService } from '../consent'
import { DEFAULT_PREFS, loadPrefs } from './create'
import { TEMPLATES } from './templates'
import type { NotificationListQuery, NotificationPreferencesBody } from './schemas'

export interface NotificationView {
  id: string; type: string; title: string; body: string; link: string | null; memberId: string | null
  priority: 'normal' | 'high' | 'emergency'; read: boolean; createdAt: string
}

interface Row { id: string; template_code: string; params: unknown; link_path: string | null; about_subject_id: string | null; priority: string; read_at: Date | null; created_at: Date }

/** `low` is an internal level; the contract has three. */
const apiPriority = (p: string): NotificationView['priority'] => (p === 'emergency' ? 'emergency' : p === 'high' ? 'high' : 'normal')

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly clock: Clock, private readonly consent: ConsentService) {}

  /**
   * The inbox is filtered by what the recipient may see NOW, not by what they could see when the notification was written:
   * a notification about someone else's data stays visible only while the recipient still holds the scope it was created
   * under, or (emergency, limited) is still a registered emergency contact of that person. Revocation, expiry, consent
   * withdrawal and an inactive subject all remove it from every read, with no cleanup job involved.
   */
  private async visible(userId: string, tx: Tx): Promise<Prisma.Sql> {
    const access = await this.policy.effectiveAccess(userId, undefined, tx)
    const pairs = access.flatMap((a) => a.scopes.map((sc) => ({ s: a.subjectId, sc: String(sc) })))
    const contacts = await tx.$queryRaw<{ s: string }[]>`
      SELECT c.user_id::text AS s FROM emergency_contacts c JOIN users u ON u.id = c.user_id AND u.status = 'active'
      WHERE c.contact_user_id = ${userId}::uuid
        AND EXISTS (SELECT 1 FROM care_relationships r WHERE r.status = 'active'
                    AND ((r.viewer_user_id = c.user_id AND r.subject_user_id = c.contact_user_id) OR (r.viewer_user_id = c.contact_user_id AND r.subject_user_id = c.user_id)))`
    for (const c of contacts) pairs.push({ s: c.s, sc: 'emergency_contact' })
    // Requests/nudges FROM a relative (BD-102): visible only while that sender may STILL ask this user (grant + consent re-checked now), so a revocation or a withdrawal hides them at once.
    const senders = await tx.$queryRaw<{ s: string }[]>`SELECT DISTINCT n.about_subject_id::text AS s FROM notifications n WHERE n.recipient_user_id = ${userId}::uuid AND n.template_code = ANY(${[...CARE_INBOUND_TEMPLATES]}) AND n.about_subject_id IS NOT NULL`
    const allowed: string[] = []
    for (const x of senders) if (await mayRequest(this.policy, this.consent, x.s, userId, tx)) allowed.push(x.s)
    return Prisma.sql`n.recipient_user_id = ${userId}::uuid AND (n.expires_at IS NULL OR n.expires_at > ${this.clock.now()})
      AND (n.about_subject_id IS NULL OR n.about_subject_id = ${userId}::uuid
           OR (n.template_code = ANY(${[...CARE_INBOUND_TEMPLATES]}) AND n.about_subject_id = ANY(${allowed}::uuid[]))
           OR EXISTS (SELECT 1 FROM unnest(${pairs.map((p) => p.s)}::uuid[], ${pairs.map((p) => p.sc)}::text[]) v(s, sc) WHERE v.s = n.about_subject_id AND v.sc = n.about_scope))`
  }

  async list(userId: string, q: NotificationListQuery): Promise<Page<NotificationView>> {
    return this.prisma.$transaction(async (tx) => {
      const where = await this.visible(userId, tx)
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const rows = await tx.$queryRaw<Row[]>`
        SELECT n.id::text, n.template_code, n.params, n.link_path, n.about_subject_id::text, n.priority, n.read_at, n.created_at
        FROM notifications n
        WHERE ${where}
          ${q.unread === true ? Prisma.sql`AND n.read_at IS NULL` : q.unread === false ? Prisma.sql`AND n.read_at IS NOT NULL` : Prisma.empty}
          ${cur ? Prisma.sql`AND (n.created_at, n.id) < (${new Date(cur.sort)}, ${cur.id}::uuid)` : Prisma.empty}
        ORDER BY n.created_at DESC, n.id DESC LIMIT ${q.limit + 1}`
      const names = await this.names(tx, rows.map((r) => r.about_subject_id))
      const meds = await this.medicationNames(tx, userId, rows)
      return toPage(rows.map((r) => this.view(r, names, meds)), q.limit, (v) => ({ sort: v.createdAt, id: v.id }))
    })
  }

  private async names(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))]
    if (!uniq.length) return new Map()
    const profiles = await tx.userProfile.findMany({ where: { userId: { in: uniq } }, select: { userId: true, fullName: true } })
    return new Map(profiles.map((p) => [p.userId, p.fullName]))
  }

  /** Names of the recipient's OWN medications mentioned by reminder notifications (never anyone else's). */
  private async medicationNames(tx: Tx, userId: string, rows: Row[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.filter((r) => r.template_code === 'medication.reminder').map((r) => String((r.params as Record<string, unknown> | null)?.medicationId ?? '')).filter((x) => /^[0-9a-f-]{36}$/.test(x)))]
    if (!ids.length) return new Map()
    const found = await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id::text, name FROM medications WHERE subject_user_id = ${userId}::uuid AND id = ANY(${ids}::uuid[])`
    return new Map(found.map((m) => [m.id, m.name]))
  }

  private view(r: Row, names: Map<string, string>, meds: Map<string, string> = new Map()): NotificationView {
    const t = TEMPLATES[r.template_code]
    const medId = String((r.params as Record<string, unknown> | null)?.medicationId ?? '')
    const text = t ? t.render((r.params ?? {}) as Record<string, unknown>, { subjectName: r.about_subject_id ? names.get(r.about_subject_id) ?? null : null, medicationName: meds.get(medId) ?? null }) : { title: 'Thông báo', body: '' }
    return { id: r.id, type: r.template_code, title: text.title, body: text.body, link: r.link_path, memberId: r.about_subject_id, priority: apiPriority(r.priority), read: r.read_at !== null, createdAt: r.created_at.toISOString() }
  }

  async unreadCount(userId: string): Promise<{ count: number }> {
    return this.prisma.$transaction(async (tx) => {
      const where = await this.visible(userId, tx)
      const [r] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM notifications n WHERE ${where} AND n.read_at IS NULL`
      return { count: r?.n ?? 0 }
    })
  }

  /** Acknowledgement by the recipient. Reading one that is not visible to them is a plain 404 (it may not even be theirs). */
  async markRead(userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const where = await this.visible(userId, tx)
      const hit = await tx.$queryRaw<{ id: string }[]>`SELECT n.id::text FROM notifications n WHERE ${where} AND n.id = ${id}::uuid`
      if (!hit.length) throw notFound()
      await tx.$executeRaw`UPDATE notifications SET read_at = COALESCE(read_at, ${this.clock.now()}) WHERE id = ${id}::uuid AND recipient_user_id = ${userId}::uuid`
    })
  }

  async readAll(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const where = await this.visible(userId, tx)
      await tx.$executeRaw`UPDATE notifications n SET read_at = ${this.clock.now()} WHERE ${where} AND n.read_at IS NULL`
    })
  }

  async getPreferences(userId: string): Promise<NotificationPreferencesBody> {
    const p = await loadPrefs(this.prisma, userId)
    return { quietHours: p.quietFrom && p.quietTo ? { start: p.quietFrom, end: p.quietTo } : null, channels: { inApp: p.inApp, push: p.push, sms: p.sms } }
  }

  async putPreferences(userId: string, body: NotificationPreferencesBody): Promise<NotificationPreferencesBody> {
    const c = { inApp: body.channels.inApp ?? DEFAULT_PREFS.inApp, push: body.channels.push ?? false, sms: body.channels.sms ?? false }
    const from = body.quietHours ? new Date(`1970-01-01T${body.quietHours.start}:00Z`) : null
    const to = body.quietHours ? new Date(`1970-01-01T${body.quietHours.end}:00Z`) : null
    if (body.quietHours && body.quietHours.start === body.quietHours.end) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'quietHours', message: 'start and end must differ' }] })
    await this.prisma.notificationPreference.upsert({
      where: { userId }, create: { userId, quietFrom: from, quietTo: to, channels: c }, update: { quietFrom: from, quietTo: to, channels: c, updatedAt: this.clock.now() },
    })
    return this.getPreferences(userId)
  }
}
