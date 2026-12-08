import { performance } from 'node:perf_hooks'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { Clock } from '../../src/common/time/clock'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { generateAllDoses, markMissedDoses, type MedicationJobDeps } from '../../src/modules/medications'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { randomUUID } from 'node:crypto'

/**
 * Phase 30: (1) cost of the global dose-generation sweep over the whole shared test database (SYNTHETIC data, one machine — a measurement, not a capacity claim);
 * (2) a worker outage longer than the old 14-day backfill cap must not silently lose occurrences (BD-86).
 */
jest.setTimeout(600_000)
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)
beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await resetRedis(redis) })
afterEach(() => jest.restoreAllMocks())
const log = (k: string, v: unknown) => process.stdout.write(`[perf] ${k}: ${JSON.stringify(v)}\n`)

it('global sweep cost over every active medication in the database (steady state: nothing new to create)', async () => {
  const prisma = app.get(PrismaService)
  const deps: MedicationJobDeps = { prisma, adapters: [], now: () => new Date(), generateDays: 7, missedAfterMinutes: 120, reminders: false }
  await generateAllDoses(deps) // warm: creates whatever is missing
  const meds = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM medications WHERE active`)[0]?.n)
  const events = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events`)[0]?.n)
  const runs: number[] = []
  for (let i = 0; i < 3; i++) { const t = performance.now(); const created = await generateAllDoses(deps); runs.push(Math.round(performance.now() - t)); expect(created).toBe(0) }
  const t2 = performance.now(); await markMissedDoses(prisma, 120, new Date()); const missedMs = Math.round(performance.now() - t2)
  log('medjobs_sweep', { activeMedications: meds, doseEvents: events, generateAll_ms: runs, perMedication_ms: Math.round((runs[1] ?? 0) / Math.max(1, meds) * 100) / 100, markMissed_ms: missedMs })
})

it('outage longer than 14 days: occurrences since the last generated dose are generated afterwards (and become missed, not silently absent)', async () => {
  const A = await signUp('Bà Gián Đoạn')
  const created = (await api.keyed(A, '/members/me/medications', { name: 'Thuốc gián đoạn', times: ['08:00'] }, randomUUID()).expect(201)).body as { id: string }
  const prisma = app.get(PrismaService)
  // simulate: schedule created 40 days ago, doses generated only up to 33 days ago (worker down since), now = today
  await migrator.$executeRaw`UPDATE medication_schedules SET effective_from = now() - interval '40 days' WHERE medication_id = ${created.id}::uuid`
  await migrator.$executeRaw`DELETE FROM dose_events WHERE medication_id = ${created.id}::uuid AND scheduled_for > now() - interval '33 days'`
  const before = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events WHERE medication_id = ${created.id}::uuid`)[0]?.n)
  const deps: MedicationJobDeps = { prisma, adapters: [], now: () => new Date(), generateDays: 7, missedAfterMinutes: 120, reminders: false }
  await generateAllDoses(deps)
  const gap = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events WHERE medication_id = ${created.id}::uuid AND scheduled_for BETWEEN now() - interval '32 days' AND now() - interval '15 days'`)[0]?.n)
  log('medjobs_outage', { eventsBefore: before, doseEventsInGapWindow: gap })
  expect(gap).toBeGreaterThanOrEqual(17) // 08:00 daily over ~18 days
  await markMissedDoses(prisma, 120, new Date())
  expect(Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events WHERE medication_id = ${created.id}::uuid AND status = 'scheduled' AND scheduled_for < now() - interval '3 hours'`)[0]?.n)).toBe(0)
  void Clock
})

it('Phase 31: a very long outage is bounded (≤ 90 days back), idempotent, and everything created is closed as missed', async () => {
  const A = await signUp('Bà Gián Đoạn Dài')
  const created = (await api.keyed(A, '/members/me/medications', { name: 'Thuốc năm lần', times: ['06:00', '09:00', '12:00', '15:00', '18:00'] }, randomUUID()).expect(201)).body as { id: string }
  const prisma = app.get(PrismaService)
  await migrator.$executeRaw`UPDATE medication_schedules SET effective_from = now() - interval '400 days' WHERE medication_id = ${created.id}::uuid`
  await migrator.$executeRaw`DELETE FROM dose_events WHERE medication_id = ${created.id}::uuid`
  const deps: MedicationJobDeps = { prisma, adapters: [], now: () => new Date(), generateDays: 7, missedAfterMinutes: 120, reminders: false }
  const t = performance.now(); await generateAllDoses(deps); const ms = Math.round(performance.now() - t)
  const [r] = await migrator.$queryRaw<{ n: bigint; oldest_days: number }[]>`SELECT count(*) AS n, extract(epoch FROM now() - min(scheduled_for)) / 86400 AS oldest_days FROM dose_events WHERE medication_id = ${created.id}::uuid`
  log('medjobs_long_outage', { events: Number(r?.n), oldestDays: Math.round(Number(r?.oldest_days ?? 0)), ms })
  expect(Number(r?.n)).toBeLessThanOrEqual((90 + 7 + 2) * 5)
  expect(Number(r?.n)).toBeGreaterThanOrEqual(90 * 5)
  expect(Number(r?.oldest_days ?? 999)).toBeLessThanOrEqual(91)
  expect(await generateAllDoses(deps)).toBe(0) // idempotent: nothing duplicated
  await markMissedDoses(prisma, 120, new Date())
  expect(Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events WHERE medication_id = ${created.id}::uuid AND status = 'scheduled' AND scheduled_for < now() - interval '3 hours'`)[0]?.n)).toBe(0)
})
