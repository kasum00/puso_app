import { loadEnv } from '../../src/config/env'
import { ALERT_TRANSITIONS, PRODUCTION_EVALUATORS } from '../../src/modules/alerts'
import { EmergencyContactListSchema, EmergencyCreateSchema, EmergencyResolveSchema, LocationUpdateSchema } from '../../src/modules/emergency/schemas'
import { DEFAULT_COUNTDOWN_SECONDS } from '../../src/modules/emergency'
import { defaultChannelAdapters, UnavailableChannelAdapter } from '../../src/modules/notifications/channels'
import { DEFAULT_PREFS, inQuietHours } from '../../src/modules/notifications/create'
import { NotificationPreferencesSchema } from '../../src/modules/notifications/schemas'
import { TEMPLATES } from '../../src/modules/notifications/templates'
import { QUEUE_DOMAIN_EVENTS, QUEUE_EMERGENCY, queueForEvent } from '../../src/infra/queue/queues'
import { authEnv } from '../support/auth-secrets'

const base = { APP_ORIGIN: 'http://localhost:5173', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/puso', REDIS_URL: 'redis://127.0.0.1:6379' }

describe('Phase 22 carry-over: the production ingest lock', () => {
  it('fixture ingestion is refused by the environment in staging and production, and allowed only in development/test', () => {
    for (const NODE_ENV of ['staging', 'production']) {
      expect(() => loadEnv({ ...base, ...authEnv(), NODE_ENV, HEALTH_INGEST_FIXTURE_MODE: 'true' })).toThrow(/HEALTH_INGEST_FIXTURE_MODE/)
    }
    expect(loadEnv({ ...base, ...authEnv(), NODE_ENV: 'test', HEALTH_INGEST_FIXTURE_MODE: 'true' }).HEALTH_INGEST_FIXTURE_MODE).toBe(true)
    expect(loadEnv({ ...base, ...authEnv(), NODE_ENV: 'test' }).HEALTH_INGEST_FIXTURE_MODE).toBe(false) // default: locked
  })
})

describe('alerts', () => {
  it('production has no rule evaluator, so an approved rule can never fire without a reviewed implementation', () => {
    expect(PRODUCTION_EVALUATORS).toEqual([])
    expect(Object.isFrozen(PRODUCTION_EVALUATORS)).toBe(true)
  })

  it('the state machine only moves forward and resolved is final', () => {
    expect(ALERT_TRANSITIONS).toEqual({ new: ['acknowledged', 'follow_up', 'resolved'], acknowledged: ['follow_up', 'resolved'], follow_up: ['resolved'], resolved: [] })
    expect(Object.isFrozen(ALERT_TRANSITIONS)).toBe(true)
  })
})

describe('notification templates', () => {
  const ctx = { subjectName: 'Bà An' }
  it('every template renders non-empty text from ids only, and never a measurement, phone or coordinate', () => {
    for (const [code, t] of Object.entries(TEMPLATES)) {
      const { title, body } = t.render({ alertId: 'abc', eventId: 'def', value: 180, lat: 10.7, phone: '+84900000000' }, ctx)
      expect(title.length).toBeGreaterThan(0)
      expect(body.length).toBeGreaterThan(0)
      expect(`${title} ${body}`).not.toMatch(/180|10\.7|\+84|mmHg|bpm|SpO/i)
      expect(code).toMatch(/^(emergency|alert|security|medication|care|lifestyle)./)
    }
  })

  it('SOS wording never claims that help was called or sent', () => {
    for (const code of ['emergency.sos_activated', 'emergency.sos_cancelled', 'emergency.sos_resolved']) {
      const { title, body } = (TEMPLATES[code] as (typeof TEMPLATES)[string]).render({}, ctx)
      expect(`${title} ${body}`).not.toMatch(/đã gọi cấp cứu|đã báo|đang đến|đã gửi cứu hộ|115 đã/i)
    }
    expect((TEMPLATES['emergency.sos_activated'] as (typeof TEMPLATES)[string]).render({}, ctx).body).toContain('PUSO không tự gọi cấp cứu')
  })

  it('emergencies are the only emergency-priority notices', () => {
    expect(Object.entries(TEMPLATES).filter(([, t]) => t.priority === 'emergency').map(([c]) => c)).toEqual(['emergency.sos_activated'])
  })
})

describe('external channel boundary', () => {
  it('the default adapters answer not_supported and never "sent"', async () => {
    const adapters = defaultChannelAdapters()
    expect(adapters.map((a) => a.channel).sort()).toEqual(['push', 'sms'])
    for (const a of adapters) expect(await a.send({ notificationId: 'n', recipientUserId: 'u', templateCode: 'x', priority: 'emergency' })).toEqual({ status: 'not_supported' })
    expect(await new UnavailableChannelAdapter('sms').send()).toEqual({ status: 'not_supported' })
  })

  it('quiet hours: wall-clock, in the recipient time zone, and wrapping midnight', () => {
    const prefs = { ...DEFAULT_PREFS, quietFrom: '22:00', quietTo: '06:30' }
    const at = (iso: string) => inQuietHours(prefs, new Date(iso), 'Asia/Ho_Chi_Minh') // UTC+7
    expect(at('2026-12-06T16:30:00Z')).toBe(true) // 23:30 local
    expect(at('2026-12-06T21:00:00Z')).toBe(true) // 04:00 local
    expect(at('2026-12-06T05:00:00Z')).toBe(false) // 12:00 local
    expect(inQuietHours(DEFAULT_PREFS, new Date(), 'UTC')).toBe(false)
  })
})

describe('queue routing', () => {
  it('only emergency.* events use the emergency queue', () => {
    expect(queueForEvent('emergency.event.activated')).toBe(QUEUE_EMERGENCY)
    expect(queueForEvent('emergency.event.ended')).toBe(QUEUE_EMERGENCY)
    for (const t of ['health.measurements.changed', 'alert.alert.created', 'security.session.reuse_detected', 'family.invitation.created']) expect(queueForEvent(t)).toBe(QUEUE_DOMAIN_EVENTS)
  })
})

describe('request schemas', () => {
  it('SOS creation: defaults, bounds, no unknown keys', () => {
    expect(EmergencyCreateSchema.parse(undefined)).toEqual({})
    expect(EmergencyCreateSchema.parse({ countdownSeconds: 30 }).countdownSeconds).toBe(30)
    for (const bad of [{ countdownSeconds: 31 }, { countdownSeconds: -1 }, { countdownSeconds: 1.5 }, { trigger: 'voice' }, { x: 1 }]) expect(EmergencyCreateSchema.safeParse(bad).success).toBe(false)
    expect(DEFAULT_COUNTDOWN_SECONDS).toBe(3)
  })

  it('resolve: outcome enum, note ≤ 300', () => {
    expect(EmergencyResolveSchema.safeParse({ outcome: 'safe', note: 'a'.repeat(300) }).success).toBe(true)
    expect(EmergencyResolveSchema.safeParse({ outcome: 'safe', note: 'a'.repeat(301) }).success).toBe(false)
    expect(EmergencyResolveSchema.safeParse({ outcome: 'fine' }).success).toBe(false)
  })

  it('location: coordinate ranges, required capture time, no extras', () => {
    const ok = { lat: 10.5, lng: 106.5, at: '2026-12-06T10:00:00Z' }
    expect(LocationUpdateSchema.safeParse(ok).success).toBe(true)
    for (const bad of [{ ...ok, lat: 90.1 }, { ...ok, lng: -180.1 }, { ...ok, accuracyM: -1 }, { lat: 1, lng: 1 }, { ...ok, speed: 3 }, { ...ok, at: 'yesterday' }]) expect(LocationUpdateSchema.safeParse(bad).success).toBe(false)
  })

  it('contacts: at most 5, names and phones bounded', () => {
    const one = { name: 'A', phone: '0912345678' }
    expect(EmergencyContactListSchema.safeParse({ items: Array.from({ length: 5 }, () => one) }).success).toBe(true)
    expect(EmergencyContactListSchema.safeParse({ items: Array.from({ length: 6 }, () => one) }).success).toBe(false)
    expect(EmergencyContactListSchema.safeParse({ items: [{ ...one, name: 'x'.repeat(101) }] }).success).toBe(false)
    expect(EmergencyContactListSchema.safeParse({ items: [{ ...one, priority: 6 }] }).success).toBe(false)
  })

  it('notification preferences: HH:MM only, known channels only', () => {
    expect(NotificationPreferencesSchema.safeParse({ quietHours: { start: '22:00', end: '06:00' }, channels: { push: true } }).success).toBe(true)
    expect(NotificationPreferencesSchema.safeParse({ quietHours: { start: '24:00', end: '06:00' }, channels: {} }).success).toBe(false)
    expect(NotificationPreferencesSchema.safeParse({ quietHours: null, channels: { email: true } }).success).toBe(false)
  })
})
