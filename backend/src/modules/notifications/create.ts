import type { Tx } from '../../infra/prisma/prisma.service'
import { type ChannelAdapter, type ExternalChannel, type Priority } from './channels'
import { TEMPLATES } from './templates'

export interface NewNotification {
  recipientUserId: string
  templateCode: string
  /** Only ids and codes: never a measurement, a note or a location. */
  params?: Record<string, string | number | boolean | null>
  aboutSubjectId?: string
  /** Scope the recipient must STILL hold on the subject to see this notification; `emergency_contact` = still a registered contact of the subject. */
  aboutScope?: string
  linkPath?: string
  dedupKey?: string
  /** Idempotency of creation: the same source event can never produce a second notification for the same recipient. */
  sourceKey: string
  priority?: Priority
}

export interface Prefs { inApp: boolean; push: boolean; sms: boolean; quietFrom: string | null; quietTo: string | null }
export const DEFAULT_PREFS: Prefs = { inApp: true, push: false, sms: false, quietFrom: null, quietTo: null }

const hhmm = (d: Date | null): string | null => (d ? d.toISOString().slice(11, 16) : null)

export async function loadPrefs(tx: Tx, userId: string): Promise<Prefs> {
  const p = await tx.notificationPreference.findUnique({ where: { userId } })
  if (!p) return DEFAULT_PREFS
  const c = (p.channels ?? {}) as Partial<Record<'inApp' | 'push' | 'sms', boolean>>
  return { inApp: c.inApp ?? true, push: c.push ?? false, sms: c.sms ?? false, quietFrom: hhmm(p.quietFrom), quietTo: hhmm(p.quietTo) }
}

/** Quiet hours are wall-clock times in the recipient's own time zone and may wrap midnight. */
export function inQuietHours(prefs: Prefs, now: Date, timeZone: string): boolean {
  if (!prefs.quietFrom || !prefs.quietTo) return false
  const local = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const [from, to] = [prefs.quietFrom, prefs.quietTo]
  return from <= to ? local >= from && local < to : local >= from || local < to
}

export interface CreateResult { created: boolean; notificationId: string | null }

/**
 * Creates ONE notification and plans its channels, inside the caller's transaction (so it commits with, or rolls back with,
 * the business change that caused it).
 *
 *  - Creation, delivery and acknowledgement are three different facts: the `notifications` row is creation, the
 *    `notification_deliveries` rows are delivery, `read_at` is the recipient's acknowledgement.
 *  - In-app is delivered by being persisted ('sent', 1 attempt). It cannot be disabled for an emergency.
 *  - push/sms are only planned when the recipient enabled them; with no provider the adapter answers `not_supported` and that
 *    is what is stored. A failing adapter is recorded as `failed` and never undoes the persisted notification.
 */
export async function createNotification(tx: Tx, input: NewNotification, adapters: readonly ChannelAdapter[], now: Date): Promise<CreateResult> {
  const t = TEMPLATES[input.templateCode]
  if (!t) throw new Error(`Unknown notification template ${input.templateCode}`)
  const priority = input.priority ?? t.priority
  const prefs = await loadPrefs(tx, input.recipientUserId)
  // A recipient may turn the inbox off for ordinary notifications; emergencies and security notices always arrive.
  if (!prefs.inApp && priority !== 'emergency' && t.category !== 'system') return { created: false, notificationId: null }
  const inserted = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO notifications (recipient_user_id, category, priority, template_code, params, about_subject_id, about_scope, link_path, dedup_key, source_key)
    VALUES (${input.recipientUserId}::uuid, ${t.category}, ${priority}, ${input.templateCode}, ${JSON.stringify(input.params ?? {})}::jsonb,
            ${input.aboutSubjectId ?? null}::uuid, ${input.aboutScope ?? null}, ${input.linkPath ?? null}, ${input.dedupKey ?? null}, ${input.sourceKey})
    ON CONFLICT DO NOTHING RETURNING id::text`
  const row = inserted[0]
  if (!row) return { created: false, notificationId: null } // a retry or a duplicate source event: nothing is created twice
  await tx.notificationDelivery.create({ data: { notificationId: row.id, channel: 'in_app', status: 'sent', attempts: 1 } })

  const user = await tx.user.findUnique({ where: { id: input.recipientUserId }, select: { timeZone: true } })
  const quiet = priority !== 'emergency' && inQuietHours(prefs, now, user?.timeZone ?? 'UTC')
  for (const channel of ['push', 'sms'] as const) {
    if (!prefs[channel]) continue
    if (quiet) { await tx.notificationDelivery.create({ data: { notificationId: row.id, channel, status: 'suppressed' } }); continue }
    await attempt(tx, row.id, channel, adapters, { notificationId: row.id, recipientUserId: input.recipientUserId, templateCode: input.templateCode, priority }, 0)
  }
  return { created: true, notificationId: row.id }
}

async function attempt(tx: Tx, notificationId: string, channel: ExternalChannel, adapters: readonly ChannelAdapter[], message: Parameters<ChannelAdapter['send']>[0], priorAttempts: number): Promise<void> {
  const adapter = adapters.find((a) => a.channel === channel)
  let status: 'sent' | 'failed' | 'not_supported' = 'not_supported'
  let providerRef: string | null = null
  let error: string | null = null
  if (adapter) {
    try {
      const r = await adapter.send(message)
      status = r.status
      if (r.status === 'sent') providerRef = r.providerRef ?? null
    } catch (e) {
      status = 'failed'
      error = (e instanceof Error ? e.name : 'Error').slice(0, 60)
    }
  }
  const attempts = status === 'not_supported' ? 0 : priorAttempts + 1
  await tx.notificationDelivery.upsert({
    where: { notificationId_channel: { notificationId, channel } },
    create: { notificationId, channel, status, attempts, providerRef, lastErrorCode: error },
    update: { status, attempts, providerRef, lastErrorCode: error, updatedAt: new Date() },
  })
}

export const MAX_DELIVERY_ATTEMPTS = 3

/** Worker sweep: re-attempts external deliveries that FAILED (never `not_supported`, never `suppressed`), up to MAX_DELIVERY_ATTEMPTS. */
export async function retryFailedDeliveries(tx: Tx, adapters: readonly ChannelAdapter[]): Promise<number> {
  const failed = await tx.notificationDelivery.findMany({ where: { status: 'failed', attempts: { lt: MAX_DELIVERY_ATTEMPTS }, channel: { in: ['push', 'sms'] } }, include: { notification: true }, take: 100, orderBy: { id: 'asc' } })
  for (const d of failed) {
    await attempt(tx, d.notificationId, d.channel as ExternalChannel, adapters, { notificationId: d.notificationId, recipientUserId: d.notification.recipientUserId, templateCode: d.notification.templateCode, priority: d.notification.priority as Priority }, d.attempts)
  }
  return failed.length
}
