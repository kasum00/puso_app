import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { onEmergencyActivated } from '../../src/modules/emergency'
import { UnavailableChannelAdapter } from '../../src/modules/notifications/channels'
import { startWorker } from '../../src/worker'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 24 (2/3): the SOS lifecycle, end to end, with the REAL outbox relay, the REAL emergency queue and the REAL worker handlers.
 * Accounts are synthetic. What this proves is local and in-app only: no SMS/push provider exists and nothing contacts emergency
 * services, so the staging criterion "real delivery to a second phone" is NOT met by these tests.
 */
let app: NestExpressApplication
let worker: Awaited<ReturnType<typeof startWorker>>
const sms = new CapturingSmsSender()
const workerSms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)
const revoke = async (subject: User, viewer: User) => { const items = (await api.get(subject, '/me/grants').expect(200)).body.items as { id: string; granteeUserId: string | null }[]; for (const g of items.filter((x) => x.granteeUserId === viewer.userId)) await api.del(subject, `/me/grants/${g.id}`).expect(204) }
const shared = async (...a: Parameters<typeof share>) => { expect((await share(...a)).status).toBe(200) }

beforeAll(async () => {
  app = await startTestApp({ sms })
  const base = loadEnv()
  worker = await startWorker({ ...base, QUEUE_PREFIX: `${base.QUEUE_PREFIX}-sos`, WORKER_HEALTH_PORT: 3903 }, undefined, workerSms)
})
afterAll(async () => { await worker.stop(); await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(fn: () => Promise<T | null | false>, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await sleep(100)
  }
}
const inbox = async (u: User) => (await api.get(u, '/notifications').expect(200)).body.items as { id: string; type: string; title: string; body: string; link: string | null; memberId: string | null; priority: string; read: boolean }[]
const waitInbox = (u: User, n: number) => until(async () => { const i = await inbox(u); return i.length >= n ? i : null }, `inbox of ${u.name}`)
const create = (u: User, body: object = { countdownSeconds: 0 }, key: string = randomUUID()) => api.keyed(u, '/emergency/events', body, key)
const activate = (u: User, id: string, key: string = randomUUID()) => api.keyed(u, `/emergency/events/${id}/activate`, {}, key)
const timeline = (ev: { timeline: { type: string }[] }) => ev.timeline.map((t) => t.type)
const rows = <T>(q: Promise<T>) => q
const openEvents = (userId: string) => migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM emergency_events WHERE subject_user_id = ${userId}::uuid AND state IN ('countdown','active')`.then((r) => Number(r[0]?.n))
void rows

/** A (subject), B (family with an `sos` grant), D (registered contact, NO grant), C (unrelated). */
async function cast() {
  const [A, B, D, C] = [await signUp('Bà An'), await signUp('Con Bình'), await signUp('Dì Dung'), await signUp('Chị Cúc (lạ)')]
  await relate(B, A, 'Con')
  await relate(D, A, 'Dì')
  await shared(A, B, ['sos'])
  await api.put(A, '/me/emergency-contacts', { items: [{ name: 'Dì Dung', phone: D.phone, relation: 'Dì', linkedUserId: D.userId }, { name: 'Người ngoài', phone: '+84900000999', relation: 'Bạn' }] }).expect(200)
  return { A, B, D, C }
}

describe('two-account SOS (A activates, B is told, C is not)', () => {
  it('runs the whole lifecycle with exactly-once delivery and no false claims', async () => {
    const { A, B, D, C } = await cast()

    // activation: one open event, countdown first
    const made = await create(A).expect(201)
    const id = made.body.id as string
    expect(made.body).toMatchObject({ status: 'countdown', dispatchStatus: 'not_supported', memberId: A.userId })
    expect((await create(A)).status).toBe(409) // a second one is refused: exactly one open event
    expect(await openEvents(A.userId)).toBe(1)
    expect((await api.get(A, '/emergency/events/current').expect(200)).body.id).toBe(id)
    expect((await api.get(B, `/emergency/events/${id}`)).status).toBe(404) // not announced yet: nobody else can see a countdown
    expect(await inbox(B)).toEqual([])

    const active = await activate(A, id).expect(200)
    expect(active.body.status).toBe('active')
    expect(timeline(active.body)).toEqual(['created', 'activated', 'dispatch_not_supported'])
    expect((await activate(A, id)).status).toBe(409) // double activation is an invalid transition, not a second event

    // the worker delivers in-app notifications to the grant holder and to the registered contact
    const [bInbox, dInbox] = [await waitInbox(B, 1), await waitInbox(D, 1)]
    for (const n of [bInbox[0], dInbox[0]]) {
      expect(n).toMatchObject({ type: 'emergency.sos_activated', priority: 'emergency', memberId: A.userId, link: `/emergency/events/${id}`, read: false })
      expect(n?.title).toContain('Bà An')
      expect(`${n?.title} ${n?.body}`).not.toMatch(/\+84|\d{6}|lat|lng|10\.\d/) // no phone, no coordinates
      expect(n?.body).toContain('PUSO không tự gọi cấp cứu')
    }
    expect(await inbox(C)).toEqual([])
    expect(await inbox(A)).toEqual([]) // the subject is not notified about their own SOS

    // C cannot reach the event by any route
    expect((await api.get(C, `/emergency/events/${id}`)).status).toBe(404)
    expect((await api.get(C, `/emergency/events/current?memberId=${A.userId}`)).status).toBe(404)
    expect((await api.post(C, `/emergency/events/${id}/acknowledge`)).status).toBe(404)
    expect((await api.post(C, `/emergency/events/${id}/cancel`)).status).toBe(404)
    expect((await api.post(C, `/emergency/events/${id}/resolve`, {})).status).toBe(404)
    expect((await api.get(C, `/members/${A.userId}/medical-card`)).status).toBe(404)
    expect((await api.post(C, `/notifications/${bInbox[0]?.id}/read`)).status).toBe(404) // B's notification id is useless to C

    // B and D can read it (limited for D) but not change it
    const seenByB = (await api.get(B, `/emergency/events/${id}`).expect(200)).body
    expect(seenByB.recipients).toEqual([])
    expect(seenByB.timeline.every((t: { detail: string | null }) => t.detail === null)).toBe(true)
    await api.get(D, `/emergency/events/${id}`).expect(200)
    expect((await api.post(B, `/emergency/events/${id}/cancel`)).status).toBe(403) // a grantee never acts for the subject (BD-46): the missing right is named
    expect((await api.post(B, `/emergency/events/${id}/resolve`, {})).status).toBe(403)
    expect((await api.put(B, `/emergency/events/${id}/location`, { lat: 10.1, lng: 106.1, at: new Date().toISOString() })).status).toBe(403)

    // B acknowledges (idempotent); the subject's timeline shows it
    await api.post(B, `/emergency/events/${id}/acknowledge`).expect(200)
    await api.post(B, `/emergency/events/${id}/acknowledge`).expect(200)
    const mine = (await api.get(A, `/emergency/events/${id}`).expect(200)).body
    expect(timeline(mine).filter((t) => t === 'contact_acknowledged')).toHaveLength(1)
    expect(timeline(mine).filter((t) => t === 'contact_notified')).toHaveLength(2) // B and D, in-app
    const failed = mine.timeline.find((t: { type: string }) => t.type === 'contact_notify_failed')
    expect(failed).toMatchObject({ detail: 'sms_not_supported' }) // the external number could NOT be reached; the timeline says so
    expect(mine.recipients).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Người ngoài', deliveryStatus: 'failed', channels: [{ channel: 'sms', status: 'not_supported' }] })]))
    expect(mine.recipients.filter((r: { deliveryStatus: string }) => r.deliveryStatus === 'sent')).toHaveLength(2)

    // redelivery of the same event (at-least-once queue) creates nothing new
    const deps = { prisma: app.get(PrismaService), adapters: worker.deps.adapters, now: () => new Date() }
    await onEmergencyActivated(deps, { data: { outboxId: '0', type: 'emergency.event.activated', payload: { eventId: id, subjectId: A.userId }, createdAt: new Date().toISOString() } })
    expect(await inbox(B)).toHaveLength(1)
    expect(timeline((await api.get(A, `/emergency/events/${id}`).expect(200)).body).filter((t) => t === 'contact_notified')).toHaveLength(2)

    // truthful channels: only the inbox was used; nothing was "sent" by SMS/push, and the SMS sender saw no SOS
    const deliveries = await migrator.$queryRaw<{ channel: string; status: string }[]>`
      SELECT d.channel, d.status FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.source_key = ${`em:${id}:activated`}`
    expect(deliveries.every((d) => d.channel === 'in_app' && d.status === 'sent')).toBe(true)
    expect(workerSms.sent.filter((m) => /SOS/i.test(JSON.stringify(m)))).toEqual([])

    // A resolves; the recipients who were told are told it is over; the event is final
    const resolved = await api.post(A, `/emergency/events/${id}/resolve`, { outcome: 'safe', note: 'ổn rồi' }).expect(200)
    expect(resolved.body).toMatchObject({ status: 'resolved', dispatchStatus: 'not_supported' })
    expect(timeline(resolved.body).at(-1)).toBe('resolved')
    const after = await waitInbox(B, 2)
    expect(after.map((n) => n.type)).toEqual(expect.arrayContaining(['emergency.sos_activated', 'emergency.sos_resolved']))
    expect((await api.post(A, `/emergency/events/${id}/cancel`)).status).toBe(409)
    expect((await api.post(A, `/emergency/events/${id}/resolve`, {})).status).toBe(409)
    expect((await api.post(B, `/emergency/events/${id}/acknowledge`)).status).toBe(409)
    expect(await openEvents(A.userId)).toBe(0)
    expect((await api.get(A, '/emergency/events/current')).status).toBe(404)

    // the resolution note is the subject's own text: it is not in the audit trail or the notifications
    const audits = await migrator.auditLog.findMany({ where: { resourceId: id } })
    expect(JSON.stringify(audits, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('ổn rồi')
    expect(JSON.stringify(await inbox(B))).not.toContain('ổn rồi')

    // read / unread belongs to the recipient
    expect((await api.get(B, '/notifications/unread-count').expect(200)).body.count).toBe(2)
    await api.post(B, `/notifications/${after[0]?.id}/read`).expect(204)
    expect((await api.get(B, '/notifications/unread-count').expect(200)).body.count).toBe(1)
    expect((await api.get(D, '/notifications/unread-count').expect(200)).body.count).toBe(2)
  })

  it('cancelling from the countdown tells nobody; cancelling an announced SOS tells those who were told', async () => {
    const { A, B } = await cast()
    const first = (await create(A).expect(201)).body.id as string
    expect((await api.post(A, `/emergency/events/${first}/cancel`).expect(200)).body.status).toBe('cancelled')
    await sleep(800)
    expect(await inbox(B)).toEqual([]) // never active, never announced

    const second = (await create(A).expect(201)).body.id as string // a new event can start once the old one ended
    await activate(A, second).expect(200)
    await waitInbox(B, 1)
    const c = await api.post(A, `/emergency/events/${second}/cancel`).expect(200)
    expect(timeline(c.body)).toEqual(expect.arrayContaining(['cancelled']))
    const items = await waitInbox(B, 2)
    expect(items.map((n) => n.type)).toEqual(expect.arrayContaining(['emergency.sos_cancelled']))
  })

  it('simultaneous activation attempts create exactly one open event', async () => {
    const { A } = await cast()
    const out = await Promise.all(Array.from({ length: 8 }, () => create(A)))
    expect(out.filter((r) => r.status === 201)).toHaveLength(1)
    expect(out.filter((r) => r.status === 409)).toHaveLength(7)
    expect(await openEvents(A.userId)).toBe(1)
    const id = out.find((r) => r.status === 201)?.body.id as string
    const acts = await Promise.all(Array.from({ length: 6 }, () => activate(A, id)))
    expect(acts.filter((r) => r.status === 200)).toHaveLength(1)
    expect(acts.filter((r) => r.status === 409)).toHaveLength(5)
    const recs = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM emergency_timeline_entries WHERE event_id = ${id}::uuid AND kind = 'activated'`
    expect(Number(recs[0]?.n)).toBe(1)
  })

  it('the same Idempotency-Key replays the response instead of creating a second event', async () => {
    const { A } = await cast()
    const key = randomUUID()
    const a = await create(A, { countdownSeconds: 5 }, key).expect(201)
    const b = await create(A, { countdownSeconds: 5 }, key).expect(201)
    expect(b.body.id).toBe(a.body.id)
    expect(b.headers['idempotent-replayed']).toBe('true')
    expect(await openEvents(A.userId)).toBe(1)
  })
})

describe('activation inputs', () => {
  it('a device-triggered SOS is refused (no device integration exists) and creates nothing; bad bodies are 422', async () => {
    const A = await signUp('Chủ')
    const r = await create(A, { trigger: 'device' })
    expect(r.status).toBe(422)
    expect(JSON.stringify(r.body)).toContain('Phase 23')
    for (const bad of [{ countdownSeconds: 99 }, { trigger: 'voice' }, { surprise: true }]) expect((await create(A, bad)).status).toBe(422)
    expect(await openEvents(A.userId)).toBe(0)
    expect((await create(A, { trigger: 'manual', countdownSeconds: 3 })).status).toBe(201)
  })

  it('the API never reports a dispatch other than not_supported, whatever is stored', async () => {
    const A = await signUp('Chủ')
    const id = (await create(A).expect(201)).body.id as string
    await migrator.$executeRaw`UPDATE emergency_events SET dispatch_status = 'dispatched' WHERE id = ${id}::uuid`
    expect((await api.get(A, `/emergency/events/${id}`).expect(200)).body.dispatchStatus).toBe('not_supported')
  })

  it('unauthenticated callers get 401 on every emergency route', async () => {
    const http = app.getHttpServer()
    const id = randomUUID()
    for (const [m, p] of [['post', '/emergency/events'], ['get', '/emergency/events/current'], ['get', `/emergency/events/${id}`], ['post', `/emergency/events/${id}/activate`], ['post', `/emergency/events/${id}/cancel`], ['post', `/emergency/events/${id}/resolve`], ['post', `/emergency/events/${id}/acknowledge`], ['put', `/emergency/events/${id}/location`], ['get', `/members/${id}/medical-card`], ['get', '/me/emergency-contacts'], ['put', '/me/emergency-contacts']] as const) {
      expect([m, p, (await request(http)[m](`/api/v1${p}`)).status]).toEqual([m, p, 401])
    }
  })
})

describe('recipients are decided from permissions, not assumed', () => {
  it('a relative without an sos grant and not a contact is never notified; a contact without a grant is, but sees no location', async () => {
    const [A, rel, contact] = [await signUp('Chủ'), await signUp('Người thân'), await signUp('Liên hệ')]
    await relate(rel, A)
    await relate(contact, A)
    await shared(A, rel, ['vitals']) // a different scope: does not make them an SOS recipient
    await api.put(A, '/me/emergency-contacts', { items: [{ name: 'Liên hệ', phone: contact.phone, linkedUserId: contact.userId }] }).expect(200)
    await consent(A, 'emergency_location').expect(200)
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await api.put(A, `/emergency/events/${id}/location`, { lat: 10.7769, lng: 106.7009, accuracyM: 12, at: new Date().toISOString() }).expect(204)
    await waitInbox(contact, 1)
    await sleep(500)
    expect(await inbox(rel)).toEqual([])
    expect((await api.get(rel, `/emergency/events/${id}`)).status).toBe(404) // id lookups never reveal an event the caller may not see
    const asContact = (await api.get(contact, `/emergency/events/${id}`).expect(200)).body
    expect(asContact.location).toBeNull()
    const asSubject = (await api.get(A, `/emergency/events/${id}`).expect(200)).body
    expect(asSubject.location).toMatchObject({ lat: 10.7769, lng: 106.7009, accuracyM: 12 })
  })

  it('revoking the grant after activation hides the event and its notification at once, and ends the right to acknowledge', async () => {
    const { A, B } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await waitInbox(B, 1)
    await revoke(A, B)
    expect((await api.get(B, `/emergency/events/${id}`)).status).toBe(404)
    expect((await inbox(B))).toEqual([]) // authorization is re-checked on every read
    expect((await api.post(B, `/emergency/events/${id}/acknowledge`)).status).toBe(404)
    await shared(A, B, ['sos'])
    expect(await inbox(B)).toHaveLength(1) // a new grant shows it again: the row was never deleted, only gated
  })

  it('removing a contact, or ending the relationship, stops the contact reading the event', async () => {
    const { A, D } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await waitInbox(D, 1)
    await api.get(D, `/emergency/events/${id}`).expect(200)
    await api.put(A, '/me/emergency-contacts', { items: [] }).expect(200)
    expect((await api.get(D, `/emergency/events/${id}`)).status).toBe(404)
    expect(await inbox(D)).toEqual([])
  })

  it('a suspended recipient is not notified and cannot read; deletion_pending likewise', async () => {
    const { A, B, D } = await cast()
    await migrator.user.update({ where: { id: B.userId }, data: { status: 'suspended' } })
    await migrator.user.update({ where: { id: D.userId }, data: { status: 'deletion_pending' } })
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await sleep(1000)
    const recs = await migrator.emergencyRecipient.findMany({ where: { eventId: id } })
    expect(recs).toEqual([])
    const notified = await migrator.notification.count({ where: { sourceKey: `em:${id}:activated` } })
    expect(notified).toBe(0)
    expect([401, 403, 404]).toContain((await api.get(B, `/emergency/events/${id}`)).status)
    // the subject's own timeline is truthful: nobody could be told in-app
    const mine = (await api.get(A, `/emergency/events/${id}`).expect(200)).body
    expect(timeline(mine)).not.toContain('contact_notified')
    await migrator.user.updateMany({ where: { id: { in: [B.userId, D.userId] } }, data: { status: 'active' } })
  })

  it('a suspended or deletion_pending SUBJECT cannot start an SOS through the API', async () => {
    const { A } = await cast()
    await migrator.user.update({ where: { id: A.userId }, data: { status: 'suspended' } })
    expect([401, 403]).toContain((await create(A)).status)
    await migrator.user.update({ where: { id: A.userId }, data: { status: 'active' } })
  })
})

describe('location (consent emergency_location)', () => {
  it('a missing location never blocks activation', async () => {
    const { A, B } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    const a = await activate(A, id).expect(200)
    expect(a.body.location).toBeNull()
    await waitInbox(B, 1)
    expect((await api.get(B, `/emergency/events/${id}`).expect(200)).body.location).toBeNull()
  })

  it('without consent the location is refused (403 CONSENT_REQUIRED) and nothing is stored; with consent it is validated and replaces the last point', async () => {
    const { A, B } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    const body = (lat = 10.5, lng = 106.5) => ({ lat, lng, accuracyM: 8, at: new Date().toISOString() })
    const denied = await api.put(A, `/emergency/events/${id}/location`, body())
    expect(denied.status).toBe(403)
    expect(denied.body.code).toBe('CONSENT_REQUIRED')
    expect((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM emergency_events WHERE id = ${id}::uuid AND location_lat IS NOT NULL`)[0]?.n).toBe(0n)

    await consent(A, 'emergency_location').expect(200)
    for (const bad of [body(91, 0), body(0, 181), { ...body(), at: new Date(Date.now() + 3_600_000).toISOString() }, { ...body(), at: 'not a date' }, { ...body(), accuracyM: -1 }, { lat: 1, lng: 1 }]) {
      expect((await api.put(A, `/emergency/events/${id}/location`, bad)).status).toBe(422)
    }
    await api.put(A, `/emergency/events/${id}/location`, body(10.5, 106.5)).expect(204)
    await api.put(A, `/emergency/events/${id}/location`, body(10.6, 106.6)).expect(204)
    const seen = (await api.get(B, `/emergency/events/${id}`).expect(200)).body
    expect(seen.location).toMatchObject({ lat: 10.6, lng: 106.6 })
    expect(seen.timeline.filter((t: { type: string }) => t.type === 'location_shared')).toHaveLength(1)

    // withdrawal: the coordinates disappear from the response AND from the database, and nothing more can be stored
    await consent(A, 'emergency_location', false).expect(200)
    expect((await api.get(B, `/emergency/events/${id}`).expect(200)).body.location).toBeNull()
    expect((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM emergency_events WHERE id = ${id}::uuid AND location_lat IS NOT NULL`)[0]?.n).toBe(0n)
    expect((await api.put(A, `/emergency/events/${id}/location`, body())).status).toBe(403)
  })

  it('a location can only be sent while the SOS is active, and only by its subject', async () => {
    const { A, B } = await cast()
    await consent(A, 'emergency_location').expect(200)
    const id = (await create(A).expect(201)).body.id as string
    const b = { lat: 10, lng: 106, at: new Date().toISOString() }
    expect((await api.put(A, `/emergency/events/${id}/location`, b)).status).toBe(409) // still counting down
    await activate(A, id).expect(200)
    expect((await api.put(B, `/emergency/events/${id}/location`, b)).status).toBe(403)
    await api.post(A, `/emergency/events/${id}/cancel`).expect(200)
    expect((await api.put(A, `/emergency/events/${id}/location`, b)).status).toBe(409)
  })

  it('coordinates never reach the audit trail', async () => {
    const { A } = await cast()
    await consent(A, 'emergency_location').expect(200)
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await api.put(A, `/emergency/events/${id}/location`, { lat: 21.028511, lng: 105.804817, at: new Date().toISOString() }).expect(204)
    const audits = await migrator.auditLog.findMany({ where: { resourceId: id } })
    expect(JSON.stringify(audits, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/21\.028|105\.804/)
  })
})

describe('worker robustness', () => {
  it('a crash in the middle of notifying leaves nothing half-done; the retry completes it exactly once', async () => {
    const { A, B, D } = await cast()
    const prisma = app.get(PrismaService)
    const id = (await create(A, { countdownSeconds: 0 }).expect(201)).body.id as string
    // Activate through SQL-level state so the live worker has not consumed an outbox row for this event.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE emergency_events SET state = 'active', activated_at = now() WHERE id = ${id}::uuid`
      await tx.emergencyRecipient.createMany({ data: [{ eventId: id, userId: B.userId, source: 'grant' }, { eventId: id, userId: D.userId, source: 'contact' }] })
    })
    const job = { data: { outboxId: '0', type: 'emergency.event.activated', payload: { eventId: id, subjectId: A.userId }, createdAt: new Date().toISOString() } }
    let calls = 0
    const crashing = { prisma, adapters: [], now: () => { if (++calls === 2) throw new Error('simulated crash'); return new Date() } }
    await expect(onEmergencyActivated(crashing, job)).rejects.toThrow('simulated crash')
    expect(await migrator.notification.count({ where: { sourceKey: `em:${id}:activated` } })).toBe(0) // rolled back as one unit
    expect(await migrator.emergencyTimelineEntry.count({ where: { eventId: id, kind: 'contact_notified' } })).toBe(0)
    const healthy = { prisma, adapters: [], now: () => new Date() }
    await onEmergencyActivated(healthy, job)
    await onEmergencyActivated(healthy, job)
    expect(await migrator.notification.count({ where: { sourceKey: `em:${id}:activated` } })).toBe(2)
    expect(await migrator.emergencyTimelineEntry.count({ where: { eventId: id, kind: 'contact_notified' } })).toBe(2)
  })

  it('an SOS cancelled before the worker ran is not announced', async () => {
    const { A, B } = await cast()
    const prisma = app.get(PrismaService)
    const id = (await create(A).expect(201)).body.id as string
    await prisma.$executeRaw`UPDATE emergency_events SET state = 'cancelled', cancelled_at = now() WHERE id = ${id}::uuid`
    await prisma.emergencyRecipient.create({ data: { eventId: id, userId: B.userId, source: 'grant' } })
    await onEmergencyActivated({ prisma, adapters: [], now: () => new Date() }, { data: { outboxId: '0', type: 'emergency.event.activated', payload: { eventId: id, subjectId: A.userId }, createdAt: new Date().toISOString() } })
    expect(await migrator.notification.count({ where: { sourceKey: `em:${id}:activated` } })).toBe(0)
  })

  it('enabled push/sms are attempted through the adapter boundary and reported as not_supported, never as sent', async () => {
    const { A, B } = await cast()
    await api.put(B, '/me/notification-preferences', { quietHours: null, channels: { inApp: true, push: true, sms: true } }).expect(200)
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await waitInbox(B, 1)
    const d = await migrator.$queryRaw<{ channel: string; status: string; attempts: number }[]>`
      SELECT d.channel, d.status, d.attempts FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.source_key = ${`em:${id}:activated`} AND n.recipient_user_id = ${B.userId}::uuid ORDER BY d.channel`
    expect(d).toEqual([{ channel: 'in_app', status: 'sent', attempts: 1 }, { channel: 'push', status: 'not_supported', attempts: 0 }, { channel: 'sms', status: 'not_supported', attempts: 0 }])
    expect(workerSms.sent).toEqual([])
    void UnavailableChannelAdapter
  })
})

describe('emergency contacts (own list only)', () => {
  it('stores up to 5 normalized contacts, replaces the list atomically, and returns them in priority order', async () => {
    const A = await signUp('Chủ')
    const items = [{ name: 'Một', phone: '0912345678', relation: 'Con' }, { name: 'Hai', phone: '+84912345679' }]
    const put = await api.put(A, '/me/emergency-contacts', { items }).expect(200)
    expect(put.body.items.map((c: { phone: string; priority: number }) => [c.phone, c.priority])).toEqual([['+84912345678', 1], ['+84912345679', 2]])
    expect((await api.get(A, '/me/emergency-contacts').expect(200)).body.items).toHaveLength(2)
    await api.put(A, '/me/emergency-contacts', { items: [items[1]] }).expect(200)
    expect((await api.get(A, '/me/emergency-contacts').expect(200)).body.items).toHaveLength(1)
  })

  it('rejects invalid lists and changes nothing', async () => {
    const A = await signUp('Chủ')
    await api.put(A, '/me/emergency-contacts', { items: [{ name: 'Ổn', phone: '0912345670' }] }).expect(200)
    const six = Array.from({ length: 6 }, (_v, i) => ({ name: `N${i}`, phone: `09123456${70 + i}` }))
    const bad = [
      { items: six }, { items: [{ name: 'X', phone: 'abc' }] }, { items: [{ name: '', phone: '0912345671' }] },
      { items: [{ name: 'A', phone: '0912345671' }, { name: 'B', phone: '+84912345671' }] }, // same number twice
      { items: [{ name: 'A', phone: A.phone }] }, // own number
      { items: [{ name: 'A', phone: '0912345671', priority: 1 }, { name: 'B', phone: '0912345672', priority: 1 }] },
      { items: [{ name: 'A', phone: '0912345671', extra: 1 }] },
    ]
    for (const b of bad) expect((await api.put(A, '/me/emergency-contacts', b)).status).toBe(422)
    expect((await api.get(A, '/me/emergency-contacts').expect(200)).body.items).toHaveLength(1)
  })

  it('linkedUserId is accepted only for an already-related active account, with one answer for every other case (no account oracle)', async () => {
    const [A, related, stranger] = [await signUp('Chủ'), await signUp('Người thân'), await signUp('Người lạ')]
    await relate(related, A)
    const link = (id: string) => api.put(A, '/me/emergency-contacts', { items: [{ name: 'X', phone: '0912345671', linkedUserId: id }] })
    await link(related.userId).expect(200)
    const msgs = await Promise.all([link(stranger.userId), link(randomUUID()), link(A.userId)])
    expect(msgs.map((r) => r.status)).toEqual([422, 422, 422])
    expect(msgs[0]?.body.errors?.[0]?.message).toBe(msgs[1]?.body.errors?.[0]?.message) // unknown id and an unrelated real account look the same
    await migrator.user.update({ where: { id: related.userId }, data: { status: 'suspended' } })
    expect((await link(related.userId)).status).toBe(422)
    await migrator.user.update({ where: { id: related.userId }, data: { status: 'active' } })
  })

  it('the list belongs to its owner: nobody else can read it, and foreign contact ids are not adopted', async () => {
    const [A, B] = [await signUp('A'), await signUp('B')]
    const a = (await api.put(A, '/me/emergency-contacts', { items: [{ name: 'Của A', phone: '0912345671' }] }).expect(200)).body.items[0]
    const b = await api.put(B, '/me/emergency-contacts', { items: [{ id: a.id, name: 'Của B', phone: '0912345672' }] }).expect(200)
    expect(b.body.items[0].id).not.toBe(a.id)
    expect((await api.get(A, '/me/emergency-contacts').expect(200)).body.items[0]).toMatchObject({ id: a.id, name: 'Của A' })
    expect((await api.get(B, '/me/emergency-contacts').expect(200)).body.items.map((c: { name: string }) => c.name)).toEqual(['Của B'])
  })

  it('a family member holding an sos grant gets the SOS, not the contact list', async () => {
    const { A, B } = await cast()
    expect((await api.get(B, '/me/emergency-contacts').expect(200)).body.items).toEqual([])
    const card = (await api.get(B, `/members/${A.userId}/medical-card`).expect(200)).body
    expect(card.emergencyContacts.length).toBe(2) // the card is the one place contacts are shown to an sos grantee (screen 13c)
  })
})

describe('medical card', () => {
  it('shows only what the person entered, as self-reported; active medications appear only for those with the meds scope; the provider stays empty until its module exists', async () => {
    const A = await signUp('Bà An')
    const empty = (await api.get(A, '/members/me/medical-card').expect(200)).body
    expect(empty).toMatchObject({ memberId: A.userId, fullName: 'Bà An', birthDate: null, bloodType: null, conditions: [], allergies: [], medications: [], preferredProvider: null, medicalHistoryDeclaration: 'not_provided', redacted: [] })
    await api.put(A, '/me/health-profile', { bloodType: 'O+' }).expect(200)
    await api.put(A, '/me/medical-history', { items: [{ category: 'condition', label: 'Cao huyết áp' }, { category: 'allergy', label: 'Penicillin' }, { category: 'surgery', label: 'Cắt ruột thừa' }] }).expect(200)
    const card = (await api.get(A, '/members/me/medical-card').expect(200)).body
    expect(card).toMatchObject({ bloodType: 'O+', conditions: ['Cao huyết áp'], allergies: ['Penicillin'], medicalHistoryDeclaration: 'provided' })
    expect(JSON.stringify(card)).not.toMatch(/verified|xác minh/i)
    expect(JSON.stringify(card)).not.toContain('Cắt ruột thừa') // only approved fields
    await api.put(A, '/me/medical-history', { items: [], noKnownConditions: true }).expect(200)
    expect((await api.get(A, '/members/me/medical-card').expect(200)).body).toMatchObject({ conditions: [], medicalHistoryDeclaration: 'none_known' }) // "none" is declared, not inferred
  })

  it('is not public: sos grant opens the card but medical history needs records; a stranger, and a relative without sos, are refused', async () => {
    const [A, sosOnly, both, relOnly, stranger] = [await signUp('Bà An'), await signUp('Chỉ SOS'), await signUp('SOS và hồ sơ'), await signUp('Chỉ họ hàng'), await signUp('Lạ')]
    for (const u of [sosOnly, both, relOnly]) await relate(u, A)
    await api.put(A, '/me/medical-history', { items: [{ category: 'condition', label: 'Tiểu đường' }] }).expect(200)
    await shared(A, sosOnly, ['sos'])
    await shared(A, both, ['sos', 'records'])
    const a = (await api.get(sosOnly, `/members/${A.userId}/medical-card`).expect(200)).body
    expect(a).toMatchObject({ conditions: [], medications: [], redacted: ['records', 'meds'] })
    expect((await api.get(both, `/members/${A.userId}/medical-card`).expect(200)).body).toMatchObject({ conditions: ['Tiểu đường'], redacted: ['meds'] })
    expect((await api.get(relOnly, `/members/${A.userId}/medical-card`)).status).toBe(403)
    expect((await api.get(stranger, `/members/${A.userId}/medical-card`)).status).toBe(404)
    expect((await api.get(stranger, `/members/${randomUUID()}/medical-card`)).status).toBe(404)
    const logged = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, actorUserId: sosOnly.userId, resourceType: 'medical_card' } })
    expect(logged.length).toBeGreaterThan(0) // reading someone else's card is written to the subject's access log
  })
})

/**
 * Phase 25 review of the Phase 24 MVP decisions (BD-57 #1–#10), verified against the implementation rather than assumed.
 * Items already proven elsewhere in this file are not repeated: acknowledge exists and is contract-verified (#1), the 3 s default
 * countdown that the owner can cancel (#3), only the owner ends an SOS (#9).
 */
describe('BD-57 verification', () => {
  it('#2 a linked emergency contact WITHOUT a grant can be told about an SOS but cannot read the medical card', async () => {
    const { A, D } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await waitInbox(D, 1)
    expect((await api.get(D, `/emergency/events/${id}`).expect(200)).body.id).toBe(id) // limited event access as a contact
    expect((await api.get(D, `/members/${A.userId}/medical-card`)).status).toBe(403)
    expect((await api.get(D, `/members/${A.userId}/medications`)).status).toBe(403) // nor medications through any other route
  })

  it('#5/#10 an acknowledgement records receipt only: the SOS stays active and nothing says help was sent', async () => {
    const { A, B } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await waitInbox(B, 1)
    await api.post(B, `/emergency/events/${id}/acknowledge`).expect(200)
    const after = (await api.get(A, `/emergency/events/${id}`).expect(200)).body
    expect(after.status).toBe('active') // not resolved, not ended
    expect(after.dispatchStatus).toBe('not_supported')
    expect(await openEvents(A.userId)).toBe(1)
    expect(JSON.stringify(after)).not.toMatch(/rescue|dispatched|cứu hộ đã|đã gọi/i)
    await api.post(A, `/emergency/events/${id}/resolve`, { outcome: 'safe' }).expect(200) // only the owner ends it
  })

  it('#4 nothing cancels or activates a forgotten countdown by itself', async () => {
    const { A } = await cast()
    const id = (await create(A, {}).expect(201)).body.id as string
    await migrator.$executeRaw`UPDATE emergency_events SET started_at = now() - interval '2 days', countdown_ends_at = now() - interval '2 days' WHERE id = ${id}::uuid`
    await sleep(1200) // several relay and worker cycles
    const cur = (await api.get(A, '/emergency/events/current').expect(200)).body
    expect(cur).toMatchObject({ id, status: 'countdown' })
  })

  it('#6 the post-SOS read window is configuration (default 24 h), re-checked against the grant on every read', async () => {
    const { ENV } = await import('../../src/config/env')
    const { A, B } = await cast()
    const id = (await create(A).expect(201)).body.id as string
    await activate(A, id).expect(200)
    await api.post(A, `/emergency/events/${id}/cancel`).expect(200)
    await migrator.$executeRaw`UPDATE emergency_events SET cancelled_at = now() - interval '2 hours' WHERE id = ${id}::uuid`
    const env = app.get<{ EMERGENCY_READ_WINDOW_HOURS: number }>(ENV)
    expect(env.EMERGENCY_READ_WINDOW_HOURS).toBe(24)
    expect((await api.get(B, `/emergency/events/${id}`)).status).toBe(200) // 2 h after the end: inside the default window
    env.EMERGENCY_READ_WINDOW_HOURS = 1
    try { expect((await api.get(B, `/emergency/events/${id}`)).status).toBe(404) } finally { env.EMERGENCY_READ_WINDOW_HOURS = 24 } // outside a 1 h window
    await revoke(A, B)
    expect((await api.get(B, `/emergency/events/${id}`)).status).toBe(404) // inside the window but the grant is gone: current authorization wins
  })

  it('#7/#8 retention values are provisional configuration and the irreversible purges are OFF by default', async () => {
    const e = loadEnv()
    expect([e.NOTIFICATION_RETENTION_DAYS, e.EMERGENCY_LOCATION_RETENTION_DAYS, e.EMERGENCY_READ_WINDOW_HOURS]).toEqual([180, 30, 24])
    expect([e.PURGE_NOTIFICATIONS_ENABLED, e.PURGE_EMERGENCY_LOCATIONS_ENABLED]).toEqual([false, false])
    expect(loadEnv({ ...process.env, PURGE_NOTIFICATIONS_ENABLED: 'true', NOTIFICATION_RETENTION_DAYS: '365' }).NOTIFICATION_RETENTION_DAYS).toBe(365) // switching on is explicit, and the period is configurable
  })
})
