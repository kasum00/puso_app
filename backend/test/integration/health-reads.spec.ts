import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { rebuildRollups } from '../../src/modules/health-data/rollup'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness, type User } from './access-helpers'
import { D, H, batch, healthApi, insertRaw, iso, rec } from './health-helpers'

/**
 * Phase 22 (2/3): latest, series, rollups and baselines. Expected values are computed independently in the test
 * from the synthetic inputs, never read back from the code under test. Synthetic data only.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, consent } = harness(() => app, sms)
const hx = healthApi(() => app.getHttpServer())

beforeAll(async () => { app = await startTestApp({ sms, env: { HEALTH_INGEST_FIXTURE_MODE: true, HEALTH_BASELINE_MIN_DAYS: 3 } }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

const rebuild = (u: User, metric: string, fromMs: number, toMs: number) => rebuildRollups(app.get(PrismaService), { subjectId: u.userId, metric, from: new Date(Date.now() - fromMs), to: new Date(Date.now() - toMs) })
const setZone = (u: User, tz: string) => migrator.$executeRaw`UPDATE users SET time_zone = ${tz} WHERE id = ${u.userId}::uuid`
const at = (daysAgo: number, hour = 12) => { const d = new Date(Date.now() - daysAgo * D); d.setUTCHours(hour, 0, 0, 0); return d }
const mean = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000

describe('latest', () => {
  it('has no entry for a metric without data: never zero, never fabricated', async () => {
    const u = await signUp()
    const res = await hx.latest(u).expect(200)
    expect(res.body).toMatchObject({ memberId: u.userId, items: [], lastSyncAt: null })
  })

  it('is ordered by measurement time, not by insertion: a late-synced older reading never replaces a newer one', async () => {
    const u = await signUp()
    await hx.create(u, { metric: 'heart_rate', measuredAt: iso(1 * H), value: 80 }).expect(201)
    await hx.create(u, { metric: 'heart_rate', measuredAt: iso(5 * H), value: 55 }).expect(201) // inserted later, measured earlier
    const res = await hx.latest(u, 'me', '?metrics=heart_rate').expect(200)
    expect(res.body.items).toHaveLength(1)
    expect(res.body.items[0]).toMatchObject({ metric: 'heart_rate', value: 80, unit: 'bpm', source: 'manual', verification: 'unverified', stale: false, baseline: null })
  })

  it('a deleted newest reading falls back to the previous one; deleting the last leaves the metric absent', async () => {
    const u = await signUp()
    const a = await hx.create(u, { metric: 'weight', measuredAt: iso(30 * H), value: 61 }).expect(201)
    const b = await hx.create(u, { metric: 'weight', measuredAt: iso(2 * H), value: 62.5 }).expect(201)
    expect((await hx.latest(u, 'me', '?metrics=weight').expect(200)).body.items[0].value).toBe(62.5)
    await hx.remove(u, b.body.id).expect(204)
    expect((await hx.latest(u, 'me', '?metrics=weight').expect(200)).body.items[0].value).toBe(61)
    await hx.remove(u, a.body.id).expect(204)
    expect((await hx.latest(u, 'me', '?metrics=weight').expect(200)).body.items).toEqual([])
  })

  it('marks stale readings per metric and keeps them (a stale value is still the latest value)', async () => {
    const u = await signUp()
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 66, at: new Date(Date.now() - 30 * H) })
    await insertRaw(migrator, { subject: u.userId, metric: 'weight', value: 60, at: new Date(Date.now() - 30 * H), source: 'manual' })
    const items = (await hx.latest(u).expect(200)).body.items as { metric: string; stale: boolean }[]
    expect(items.find((i) => i.metric === 'heart_rate')?.stale).toBe(true) // 24 h threshold
    expect(items.find((i) => i.metric === 'weight')?.stale).toBe(false) // 168 h threshold
  })

  it('keeps variants apart: HRV methods and glucose contexts are separate entries with their own units', async () => {
    const u = await signUp()
    await consent(u, 'device_data').expect(200)
    await hx.ingest(u, batch([rec({ clientRecordId: 'r', metric: 'hrv', method: 'rmssd', value: 42 }), rec({ clientRecordId: 's', metric: 'hrv', method: 'sdnn', value: 61 })])).expect(200)
    await hx.create(u, { metric: 'glucose', measuredAt: iso(H), value: 5.2, context: 'fasting' }).expect(201)
    await hx.create(u, { metric: 'glucose', measuredAt: iso(2 * H), value: 7.9, context: 'post_meal' }).expect(201)
    const items = (await hx.latest(u).expect(200)).body.items as { metric: string; variant: string; value: number; unit: string }[]
    expect(items.filter((i) => i.metric === 'hrv').map((i) => [i.variant, i.value]).sort()).toEqual([['rmssd', 42], ['sdnn', 61]])
    expect(items.filter((i) => i.metric === 'glucose').map((i) => [i.variant, i.value, i.unit]).sort()).toEqual([['fasting', 5.2, 'mmol/L'], ['post_meal', 7.9, 'mmol/L']])
  })

  it('reports lastSyncAt from ingestion batches only', async () => {
    const u = await signUp()
    await hx.create(u, { metric: 'spo2', measuredAt: iso(H), value: 98 }).expect(201)
    expect((await hx.latest(u).expect(200)).body.lastSyncAt).toBeNull()
    await consent(u, 'device_data').expect(200)
    await hx.ingest(u, batch([rec()])).expect(200)
    expect((await hx.latest(u).expect(200)).body.lastSyncAt).not.toBeNull()
  })

  it('rejects unknown metric codes with a validation problem', async () => {
    const u = await signUp()
    const res = await hx.latest(u, 'me', '?metrics=heart_rate,not_a_metric').expect(422)
    expect(res.body.code).toBe('VALIDATION_FAILED')
  })
})

describe('series and rollups', () => {
  it('daily rollups equal an independent computation, with gaps reported as empty buckets (no interpolation, no zero)', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    const plan: Record<number, number[]> = { 5: [60, 70, 80], 4: [90], 2: [50, 52] } // day offset -> values; day 3 and day 1 have no data
    for (const [d, vals] of Object.entries(plan)) for (const [i, v] of vals.entries()) await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: v, at: new Date(at(Number(d), 8).getTime() + i * 60_000) })
    await rebuild(u, 'heart_rate', 6 * D, 0)
    const res = await hx.series(u, 'heart_rate', `?resolution=day&from=${encodeURIComponent(at(6, 0).toISOString())}&to=${encodeURIComponent(at(0, 23).toISOString())}`).expect(200)
    const points = res.body.points as { t: string; avg: number | null; min: number | null; max: number | null; count: number }[]
    const byDay = new Map(points.map((p) => [p.t.slice(0, 10), p]))
    for (const [d, vals] of Object.entries(plan)) {
      const p = byDay.get(at(Number(d), 0).toISOString().slice(0, 10))
      expect(p).toMatchObject({ count: vals.length, min: Math.min(...vals), max: Math.max(...vals), avg: mean(vals) })
    }
    const gap = byDay.get(at(3, 0).toISOString().slice(0, 10))
    expect(gap).toMatchObject({ count: 0, avg: null, min: null, max: null })
    expect(res.body.coverage).toBeLessThan(1)
    expect(res.body.unit).toBe('bpm')
  })

  it('a retried or concurrent rebuild never double counts', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    for (const v of [61, 63, 65]) await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: v, at: new Date(at(1, 9).getTime() + v * 1000) })
    await Promise.all([1, 2, 3, 4].map(() => rebuild(u, 'heart_rate', 3 * D, 0)))
    await rebuild(u, 'heart_rate', 3 * D, 0)
    const day = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'heart_rate' } })
    expect(day).toHaveLength(1)
    expect(day[0]).toMatchObject({ sampleCount: 3, usedCount: 3 })
    expect(Number(day[0]?.sumValue)).toBe(189)
  })

  it('manual create, edit and delete keep the rollup equal to the source rows', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    const t = iso(2 * H)
    const a = await hx.create(u, { metric: 'weight', measuredAt: t, value: 60 }).expect(201)
    await hx.create(u, { metric: 'weight', measuredAt: iso(2 * H + 60_000), value: 62 }).expect(201)
    const sum = async () => { const r = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'weight' } }); return r.map((x) => [x.sampleCount, Number(x.sumValue)]).sort() }
    const total = async () => (await sum()).reduce((acc, [n, s]) => [acc[0]! + n!, acc[1]! + s!], [0, 0])
    expect(await total()).toEqual([2, 122])
    await hx.patch(u, a.body.id, { value: 61 }).expect(200)
    expect(await total()).toEqual([2, 123])
    await hx.remove(u, a.body.id).expect(204)
    expect(await total()).toEqual([1, 62])
  })

  it('poor-quality readings are counted but never averaged', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    const base = at(1, 10).getTime()
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 60, at: new Date(base) })
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 80, at: new Date(base + 60_000) })
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 200, at: new Date(base + 120_000), quality: 'poor' })
    await rebuild(u, 'heart_rate', 3 * D, 0)
    const [row] = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'heart_rate' } })
    expect(row).toMatchObject({ sampleCount: 3, usedCount: 2, poorCount: 1 })
    expect(Number(row?.avgValue)).toBe(70)
    expect(Number(row?.maxValue)).toBe(80)
  })

  it('late and out-of-order data lands in the right bucket after a rebuild', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    await insertRaw(migrator, { subject: u.userId, metric: 'steps', value: 1000, at: at(2, 6), until: at(2, 7) })
    await rebuild(u, 'steps', 4 * D, 0)
    await insertRaw(migrator, { subject: u.userId, metric: 'steps', value: 500, at: at(2, 5), until: at(2, 6) }) // arrives late, measured earlier
    await rebuild(u, 'steps', 4 * D, 0)
    const [row] = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'steps' } })
    expect(row).toMatchObject({ sampleCount: 2 })
    expect(Number(row?.sumValue)).toBe(1500)
  })

  it('daily buckets follow the subject’s local day, including across a DST change', async () => {
    const u = await signUp()
    await setZone(u, 'America/New_York') // DST forward on 2026-03-08: that local day has 23 hours
    const mk = (iso8601: string, v: number) => insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: v, at: new Date(iso8601) })
    await mk('2026-03-08T04:59:00Z', 50) // 23:59 local on 03-07
    await mk('2026-03-08T05:01:00Z', 60) // 00:01 local on 03-08
    await mk('2026-03-09T03:30:00Z', 70) // 23:30 local on 03-08 (EDT, UTC-4)
    await mk('2026-03-09T04:30:00Z', 80) // 00:30 local on 03-09
    await migrator.$executeRaw`SELECT 1`
    const prisma = app.get(PrismaService)
    await rebuildRollups(prisma, { subjectId: u.userId, metric: 'heart_rate', from: new Date('2026-03-07T00:00:00Z'), to: new Date('2026-03-10T00:00:00Z') })
    const rows = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'heart_rate' }, orderBy: { localDate: 'asc' } })
    expect(rows.map((r) => [r.localDate.toISOString().slice(0, 10), r.sampleCount, Number(r.sumValue)])).toEqual([['2026-03-07', 1, 50], ['2026-03-08', 2, 130], ['2026-03-09', 1, 80]])
    expect(new Set(rows.map((r) => r.timeZone))).toEqual(new Set(['America/New_York']))
  })

  it('sleep is attributed to the day the session ends; steps to the interval start', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    const night = at(2, 22)
    await insertRaw(migrator, { subject: u.userId, metric: 'sleep_duration', value: 420, at: night, until: new Date(night.getTime() + 7 * H) })
    await rebuild(u, 'sleep_duration', 5 * D, 0)
    const [row] = await migrator.measurementRollupDaily.findMany({ where: { subjectUserId: u.userId, metric: 'sleep_duration' } })
    expect(row?.localDate.toISOString().slice(0, 10)).toBe(new Date(night.getTime() + 7 * H).toISOString().slice(0, 10))
  })

  it('refuses ranges and resolutions the data cannot honestly serve', async () => {
    const u = await signUp()
    await hx.series(u, 'heart_rate', `?resolution=raw&from=${encodeURIComponent(iso(5 * D))}`).expect(422)
    await hx.series(u, 'heart_rate', `?from=${encodeURIComponent(iso(500 * D))}&resolution=day`).expect(422)
    await hx.series(u, 'sleep_duration', '?resolution=hour').expect(422)
    await hx.series(u, 'heart_rate', `?from=${encodeURIComponent(iso(0))}&to=${encodeURIComponent(iso(H))}`).expect(422)
    await hx.series(u, 'weight', '?variant=fasting').expect(422)
  })

  it('does not merge incompatible variants: several HRV methods in range require an explicit choice', async () => {
    const u = await signUp()
    await consent(u, 'device_data').expect(200)
    await hx.ingest(u, batch([rec({ clientRecordId: 'a', metric: 'hrv', method: 'rmssd', value: 40, measuredAt: iso(2 * H) }), rec({ clientRecordId: 'b', metric: 'hrv', method: 'sdnn', value: 70, measuredAt: iso(3 * H) })])).expect(200)
    await hx.series(u, 'hrv', '?resolution=raw').expect(422)
    const one = await hx.series(u, 'hrv', '?resolution=raw&variant=rmssd').expect(200)
    expect(one.body.points.map((p: { avg: number }) => p.avg)).toEqual([40])
    expect(one.body.variant).toBe('rmssd')
  })

  it('raw series is ordered by measurement time ascending and keeps the quality of each point', async () => {
    const u = await signUp()
    for (const [h, v] of [[3, 70], [1, 90], [2, 80]] as const) await hx.create(u, { metric: 'heart_rate', measuredAt: iso(h * H), value: v }).expect(201)
    const res = await hx.series(u, 'heart_rate', '?resolution=raw').expect(200)
    expect(res.body.points.map((p: { avg: number }) => p.avg)).toEqual([70, 80, 90])
    expect(res.body.points.every((p: { quality: string; manualCount: number }) => p.quality === 'fair' && p.manualCount === 1)).toBe(true)
  })

  it('blood-pressure series carries both components', async () => {
    const u = await signUp()
    await hx.create(u, { metric: 'blood_pressure', measuredAt: iso(H), value: 130, value2: 84 }).expect(201)
    const res = await hx.series(u, 'blood_pressure', '?resolution=raw').expect(200)
    expect(res.body.points[0]).toMatchObject({ avg: 130, avg2: 84 })
  })

  it('the worker rebuild is idempotent and bounded', async () => {
    const u = await signUp()
    await expect(rebuildRollups(app.get(PrismaService), { subjectId: u.userId, metric: 'heart_rate', from: new Date(Date.now() - 400 * D), to: new Date() })).rejects.toThrow(/out of bounds/)
    await expect(rebuildRollups(app.get(PrismaService), { subjectId: u.userId, metric: 'nope', from: new Date(Date.now() - D), to: new Date() })).resolves.toEqual({ recomputed: false })
  })
})

describe('baselines', () => {
  it('are not_available while the clinical minimum-days parameter is unset', async () => {
    const offSms = new CapturingSmsSender()
    const off = await startTestApp({ sms: offSms })
    try {
      const offApi = healthApi(() => off.getHttpServer())
      const u = await harness(() => off, offSms).signUp()
      const res = await offApi.baselines(u).expect(200)
      expect(res.body.items.length).toBeGreaterThan(0)
      expect(res.body.items.every((i: { status: string; baseline: unknown; reason: string }) => i.status === 'not_available' && i.baseline === null && i.reason === 'min_days_not_configured')).toBe(true)
    } finally { await off.close() }
  })

  it('report insufficient_data below the minimum distinct days and a median above it, using good/fair readings only', async () => {
    const u = await signUp()
    await setZone(u, 'UTC')
    const hr = async (days: number, value: number, quality = 'good') => { for (const d of days > 0 ? Array.from({ length: days }, (_, i) => i + 1) : []) await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: value + d, at: at(d, 9), quality }) }
    await hr(2, 60)
    const low = (await hx.baselines(u).expect(200)).body.items.find((i: { metric: string }) => i.metric === 'heart_rate')
    expect(low).toMatchObject({ status: 'insufficient_data', baseline: null, sampleDays: 2, minDays: 3, provisional: true })
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 61 + 3, at: at(3, 9) })
    await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 250, at: at(4, 9), quality: 'poor' }) // excluded
    const ok = (await hx.baselines(u).expect(200)).body.items.find((i: { metric: string }) => i.metric === 'heart_rate')
    expect(ok.status).toBe('sufficient')
    expect(ok.sampleDays).toBe(3)
    expect(ok.baseline).toMatchObject({ center: 62 + 0, low: null, high: null, method: 'median_28d_v0' }) // median of 61, 62, 64 = 62
    const { baseline } = (await hx.latest(u, 'me', '?metrics=heart_rate').expect(200)).body.items[0]
    expect(baseline).toMatchObject({ center: 62 })
  })

  it('exist only for the metrics that have a documented definition', async () => {
    const u = await signUp()
    const metrics = (await hx.baselines(u).expect(200)).body.items.map((i: { metric: string }) => i.metric)
    expect(new Set(metrics)).toEqual(new Set(['heart_rate', 'hrv', 'blood_pressure', 'spo2', 'temperature', 'stress_index']))
  })
})

void iso
