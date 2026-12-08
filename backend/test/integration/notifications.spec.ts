import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { createNotification, retryFailedDeliveries, type ChannelAdapter, type NewNotification } from '../../src/modules/notifications'
import { purgeEmergencyLocations, purgeNotifications } from '../../src/worker/maintenance'
import { startWorker } from '../../src/worker'
import { harness, PASSWORD, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 24 (3/3): the notification pipeline. Creation, delivery and acknowledgement are three separate facts, the inbox is persisted
 * independently of any queue, and an unavailable external channel is reported as such. Accounts and wording are synthetic.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)

/** Controllable stand-in for a provider that does not exist: fails while `failing`, otherwise "delivers". Test-only. */
class FlakyAdapter implements ChannelAdapter {
  failing = true
  calls = 0
  readonly perNotification = new Map<string, number>()
  constructor(readonly channel: 'push' | 'sms') {}
  async send(m: { notificationId: string }) { this.calls++; this.perNotification.set(m.notificationId, (this.perNotification.get(m.notificationId) ?? 0) + 1); if (this.failing) throw new Error('provider unreachable'); return { status: 'sent' as const, providerRef: `ref-${this.calls}` } }
}
const push = new FlakyAdapter('push')
const smsAdapter = new FlakyAdapter('sms')

let prisma: PrismaService
beforeAll(async () => {
  app = await startTestApp({ sms, env: { REFRESH_GRACE_SECONDS: 0 } })
  prisma = app.get(PrismaService)
})
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); push.failing = true; push.calls = 0; smsAdapter.failing = true; smsAdapter.calls = 0 })

const make = (userId: string, over: Partial<NewNotification> = {}, adapters: readonly ChannelAdapter[] = [push, smsAdapter], now = new Date()) =>
  prisma.$transaction((tx) => createNotification(tx, { recipientUserId: userId, templateCode: 'security.refresh_reuse', sourceKey: `t:${randomUUID()}`, ...over }, adapters, now))
const inbox = async (u: User, qs = '') => (await api.get(u, `/notifications${qs}`).expect(200)).body as { items: { id: string; type: string; read: boolean; priority: string }[]; page: { nextCursor: string | null } }
const deliveries = (notificationId: string) => migrator.notificationDelivery.findMany({ where: { notificationId }, orderBy: { channel: 'asc' } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('inbox', () => {
  it('is persisted without any queue: it survives the queue being emptied, and is gated per recipient', async () => {
    const [u, other] = [await signUp('Một'), await signUp('Hai')]
    const r = await make(u.userId)
    expect(r.created).toBe(true)
    // no worker runs in this suite until the security test: the inbox cannot depend on any queue
    expect((await inbox(u)).items).toHaveLength(1)
    expect((await inbox(other)).items).toEqual([])
    expect((await api.post(other, `/notifications/${r.notificationId}/read`)).status).toBe(404) // someone else's id: indistinguishable from a missing one
    expect((await inbox(u)).items[0]?.read).toBe(false)
  })

  it('pages newest-first with a stable cursor: no gaps, no duplicates; unread filter and counters agree', async () => {
    const u = await signUp('Một')
    const ids: string[] = []
    for (let i = 0; i < 5; i++) { ids.push((await make(u.userId)).notificationId as string); await sleep(5) }
    const p1 = await inbox(u, '?limit=2')
    const p2 = await inbox(u, `?limit=2&cursor=${encodeURIComponent(p1.page.nextCursor as string)}`)
    const p3 = await inbox(u, `?limit=2&cursor=${encodeURIComponent(p2.page.nextCursor as string)}`)
    expect([...p1.items, ...p2.items, ...p3.items].map((n) => n.id)).toEqual([...ids].reverse())
    expect(p3.page.nextCursor).toBeNull()
    await api.post(u, `/notifications/${ids[0]}/read`).expect(204)
    await api.post(u, `/notifications/${ids[0]}/read`).expect(204) // idempotent
    expect((await inbox(u, '?unread=true')).items).toHaveLength(4)
    expect((await api.get(u, '/notifications/unread-count').expect(200)).body.count).toBe(4)
    await api.post(u, '/notifications/read-all').expect(204)
    expect((await api.get(u, '/notifications/unread-count').expect(200)).body.count).toBe(0)
    expect((await inbox(u, '?unread=true')).items).toEqual([])
    expect((await api.get(u, '/notifications?limit=0')).status).toBe(422)
    expect((await api.get(u, '/notifications?cursor=garbage')).status).toBe(422)
  })

  it('read-all only touches the caller', async () => {
    const [a, b] = [await signUp('A'), await signUp('B')]
    await make(a.userId); await make(b.userId)
    await api.post(a, '/notifications/read-all').expect(204)
    expect((await api.get(b, '/notifications/unread-count').expect(200)).body.count).toBe(1)
  })

  it('stores no wording, no value and no location: only a template code and ids', async () => {
    const u = await signUp('Một')
    const r = await make(u.userId, { templateCode: 'emergency.sos_activated', aboutSubjectId: u.userId, aboutScope: undefined, params: { eventId: 'x' }, sourceKey: 'p:1' })
    const row = await migrator.notification.findUniqueOrThrow({ where: { id: r.notificationId as string } })
    expect(Object.keys(row).sort()).toEqual(['aboutScope', 'aboutSubjectId', 'category', 'createdAt', 'dedupKey', 'expiresAt', 'id', 'linkPath', 'params', 'priority', 'readAt', 'recipientUserId', 'sourceKey', 'templateCode'])
    expect(JSON.stringify(row.params)).not.toMatch(/title|body|lat|lng|phone/)
  })

  it('an unauthenticated caller gets 401 everywhere', async () => {
    for (const [m, p] of [['get', '/notifications'], ['get', '/notifications/unread-count'], ['post', '/notifications/read-all'], ['get', '/me/notification-preferences']] as const) {
      expect((await request(app.getHttpServer())[m](`/api/v1${p}`)).status).toBe(401)
    }
  })
})

describe('creation is idempotent', () => {
  it('the same source event never makes a second notification for the same recipient; different recipients are independent', async () => {
    const [a, b] = [await signUp('A'), await signUp('B')]
    const key = `dup:${randomUUID()}`
    expect((await make(a.userId, { sourceKey: key })).created).toBe(true)
    expect((await make(a.userId, { sourceKey: key })).created).toBe(false)
    expect((await make(b.userId, { sourceKey: key })).created).toBe(true)
    expect(await migrator.notification.count({ where: { sourceKey: key } })).toBe(2)
  })

  it('concurrent creation of one source event yields one notification', async () => {
    const u = await signUp('A')
    const key = `race:${randomUUID()}`
    const out = await Promise.all(Array.from({ length: 10 }, () => make(u.userId, { sourceKey: key })))
    expect(out.filter((r) => r.created)).toHaveLength(1)
    expect(await migrator.notification.count({ where: { sourceKey: key } })).toBe(1)
  })
})

describe('preferences', () => {
  it('defaults, validation and round-trip', async () => {
    const u = await signUp('A')
    expect((await api.get(u, '/me/notification-preferences').expect(200)).body).toEqual({ quietHours: null, channels: { inApp: true, push: false, sms: false } })
    const put = await api.put(u, '/me/notification-preferences', { quietHours: { start: '22:00', end: '06:30' }, channels: { inApp: true, push: true, sms: false } }).expect(200)
    expect(put.body).toEqual({ quietHours: { start: '22:00', end: '06:30' }, channels: { inApp: true, push: true, sms: false } })
    for (const bad of [{ quietHours: { start: '25:00', end: '06:00' }, channels: {} }, { quietHours: null, channels: { email: true } }, { channels: {} }, { quietHours: null, channels: { push: 'yes' } }]) {
      expect((await api.put(u, '/me/notification-preferences', bad)).status).toBe(422)
    }
    expect((await api.get(u, '/me/notification-preferences').expect(200)).body.channels.push).toBe(true)
  })

  it('turning the inbox off silences ordinary notices but never an SOS or a security notice', async () => {
    const u = await signUp('A')
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { inApp: false } }).expect(200)
    expect((await make(u.userId, { templateCode: 'alert.new', sourceKey: 'a:1', aboutSubjectId: u.userId, params: { alertId: 'x' } })).created).toBe(false)
    expect((await make(u.userId, { templateCode: 'security.refresh_reuse', sourceKey: 's:1' })).created).toBe(true)
    expect((await make(u.userId, { templateCode: 'emergency.sos_activated', sourceKey: 'e:1', aboutSubjectId: u.userId })).created).toBe(true)
  })

  it('there is no way to register a push token: the endpoint is not implemented', async () => {
    const u = await signUp('A')
    expect((await api.put(u, '/me/push-tokens/abc', { platform: 'ios' })).status).toBe(404)
  })
})

describe('external channels are an adapter boundary, not a claim', () => {
  it('disabled by default: only the inbox row exists', async () => {
    const u = await signUp('A')
    const r = await make(u.userId)
    expect((await deliveries(r.notificationId as string)).map((d) => `${d.channel}:${d.status}`)).toEqual(['in_app:sent'])
    expect(push.calls + smsAdapter.calls).toBe(0)
  })

  it('a failing provider is recorded as failed and never undoes the persisted notification; the sweep retries then gives up at 3 attempts', async () => {
    const u = await signUp('A')
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { push: true } }).expect(200)
    const r = await make(u.userId)
    expect(r.created).toBe(true)
    expect((await inbox(u)).items).toHaveLength(1)
    let d = await deliveries(r.notificationId as string)
    expect(d.map((x) => [x.channel, x.status, x.attempts])).toEqual([['in_app', 'sent', 1], ['push', 'failed', 1]])
    expect(d[1]?.lastErrorCode).toBe('Error') // class name only: never the provider's message
    await prisma.$transaction((tx) => retryFailedDeliveries(tx, [push]))
    await prisma.$transaction((tx) => retryFailedDeliveries(tx, [push]))
    await prisma.$transaction((tx) => retryFailedDeliveries(tx, [push])) // already at 3: not attempted again
    d = await deliveries(r.notificationId as string)
    expect(d.find((x) => x.channel === 'push')).toMatchObject({ status: 'failed', attempts: 3 })
    expect(push.perNotification.get(r.notificationId as string)).toBe(3) // one at creation, two sweeps; the third sweep skipped it (the sweep also retries other users' failed rows, so the total is not asserted)
  })

  it('a recovered provider completes the delivery and records its reference; in_app was never touched', async () => {
    const u = await signUp('A')
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { push: true } }).expect(200)
    const r = await make(u.userId)
    push.failing = false
    await prisma.$transaction((tx) => retryFailedDeliveries(tx, [push]))
    const d = await deliveries(r.notificationId as string)
    expect(d.find((x) => x.channel === 'push')).toMatchObject({ status: 'sent', attempts: 2, providerRef: expect.stringMatching(/^ref-/) })
    expect(d.find((x) => x.channel === 'in_app')).toMatchObject({ status: 'sent', attempts: 1 })
  })

  it('no adapter at all (production today) is stored as not_supported with zero attempts, and the sweep ignores it', async () => {
    const u = await signUp('A')
    await api.put(u, '/me/notification-preferences', { quietHours: null, channels: { push: true, sms: true } }).expect(200)
    const r = await make(u.userId, {}, [])
    expect((await deliveries(r.notificationId as string)).map((d) => `${d.channel}:${d.status}:${d.attempts}`)).toEqual(['in_app:sent:1', 'push:not_supported:0', 'sms:not_supported:0'])
    expect(await prisma.$transaction((tx) => retryFailedDeliveries(tx, [push, smsAdapter]))).toBe(0)
  })

  it('quiet hours suppress ordinary external delivery but never an emergency', async () => {
    const u = await signUp('A')
    await api.put(u, '/me/notification-preferences', { quietHours: { start: '22:00', end: '06:00' }, channels: { push: true } }).expect(200)
    const night = new Date('2026-12-06T16:00:00Z') // 23:00 in Asia/Ho_Chi_Minh, the default time zone
    const ordinary = await make(u.userId, {}, [push, smsAdapter], night)
    const sos = await make(u.userId, { templateCode: 'emergency.sos_activated', sourceKey: `q:${randomUUID()}`, aboutSubjectId: u.userId }, [push, smsAdapter], night)
    expect((await deliveries(ordinary.notificationId as string)).find((d) => d.channel === 'push')?.status).toBe('suppressed')
    expect((await deliveries(sos.notificationId as string)).find((d) => d.channel === 'push')?.status).toBe('failed') // attempted (and the test provider is down)
    expect(push.calls).toBe(1)
  })
})

describe('refresh-token reuse notification (deferred M-4 from Phase 19)', () => {
  let worker: Awaited<ReturnType<typeof startWorker>>
  beforeAll(async () => {
    const base = loadEnv()
    worker = await startWorker({ ...base, QUEUE_PREFIX: `${base.QUEUE_PREFIX}-ntf`, WORKER_HEALTH_PORT: 3904 }, undefined, new CapturingSmsSender())
  })
  afterAll(async () => { await worker.stop() })
  const XRW = { 'X-Requested-With': 'puso' }
  const cookieOf = (res: request.Response) => ((([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('__Host-puso_rt=')) as string).split(';')[0] as string).slice('__Host-puso_rt='.length)

  it('tells the account owner exactly once, with no token and no session detail, and never anyone else', async () => {
    const http = app.getHttpServer()
    const other = await signUp('Người khác')
    const p = `+849${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
    const reg = await request(http).post('/api/v1/auth/register').send({ fullName: 'Chủ tài khoản', phone: p, password: PASSWORD }).expect(202)
    const verified = await request(http).post('/api/v1/auth/otp/verify').send({ challengeId: reg.body.challengeId, code: await sms.codeFor(p) }).expect(200)
    const userId = verified.body.user.id as string
    const stolen = cookieOf(verified)
    await request(http).post('/api/v1/auth/refresh').set({ Cookie: `__Host-puso_rt=${stolen}`, ...XRW }).expect(200) // legitimate rotation
    for (let i = 0; i < 3; i++) await request(http).post('/api/v1/auth/refresh').set({ Cookie: `__Host-puso_rt=${stolen}`, ...XRW }) // replays of the old token
    const login = await request(http).post('/api/v1/auth/login').send({ login: p, password: PASSWORD }).expect(200)
    const me: User = { phone: p, access: login.body.accessToken, userId, name: 'Chủ tài khoản' }
    const items = await (async () => { for (let i = 0; i < 100; i++) { const r = (await inbox(me)).items; if (r.length) return r; await sleep(100) } return [] })()
    await sleep(500) // would expose a duplicate
    expect((await inbox(me)).items).toHaveLength(1)
    expect(items[0]).toMatchObject({ type: 'security.refresh_reuse', priority: 'high' })
    const raw = JSON.stringify(await migrator.notification.findMany({ where: { recipientUserId: userId } }))
    expect(raw).not.toContain(stolen)
    expect(raw).not.toMatch(/token|sessionId/i)
    expect((await inbox(other)).items).toEqual([])
    const events = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM outbox_events WHERE type = 'security.session.reuse_detected' AND payload->>'userId' = ${userId}`
    expect(Number(events[0]?.n)).toBe(1) // one revocation, one event, however many replays
  })
})

describe('retention', () => {
  it('purges notifications older than 180 days (deliveries with them) and keeps the rest', async () => {
    const u = await signUp('A')
    const old = (await make(u.userId)).notificationId as string
    const fresh = (await make(u.userId)).notificationId as string
    await migrator.$executeRaw`UPDATE notifications SET created_at = now() - interval '181 days' WHERE id = ${old}::uuid`
    expect(await purgeNotifications(prisma)).toBeGreaterThanOrEqual(1)
    expect(await migrator.notification.count({ where: { id: old } })).toBe(0)
    expect(await migrator.notificationDelivery.count({ where: { notificationId: old } })).toBe(0)
    expect(await migrator.notification.count({ where: { id: fresh } })).toBe(1)
  })

  it('clears the coordinates of an SOS that ended more than 30 days ago, and only those', async () => {
    const u = await signUp('A')
    const mk = (ended: string) => migrator.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO emergency_events (subject_user_id, trigger_source, state, started_at, activated_at, cancelled_at, location_lat, location_lng, location_accuracy_m, location_captured_at)
       VALUES ('${u.userId}', 'app_confirm', 'cancelled', now() - interval '${ended} days', now() - interval '${ended} days', now() - interval '${ended} days', 10.1, 106.1, 5, now() - interval '${ended} days') RETURNING id::text`,
    ).then((r) => (r[0] as { id: string }).id)
    const [oldId, recentId] = [await mk('31'), await mk('2')]
    await purgeEmergencyLocations(prisma)
    const rows = await migrator.$queryRaw<{ id: string; lat: string | null }[]>`SELECT id::text, location_lat::text AS lat FROM emergency_events WHERE id IN (${oldId}::uuid, ${recentId}::uuid)`
    expect(rows.find((r) => r.id === oldId)?.lat).toBeNull()
    expect(rows.find((r) => r.id === recentId)?.lat).not.toBeNull()
  })
})
