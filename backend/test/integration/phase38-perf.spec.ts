import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { sendLifestyleReminders } from '../../src/modules/lifestyle'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 38 measurements (developer machine, Windows + Docker Desktop, one PostgreSQL). SYNTHETIC DATA.
 * Observations, NOT service levels or production throughput: the asserts are loose sanity bounds only.
 * Workload: one person with 90 days x 6 pillars (~600 entries), 18 goals, then a reminder worker run over 500 due reminders.
 */
jest.setTimeout(300_000)
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent } = harness(() => app, sms)
const say = (name: string, o: object) => process.stderr.write(`[perf] ${name}: ${JSON.stringify(o)}\n`)
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] as number
const timed = async <T>(f: () => Promise<T>): Promise<[number, T]> => { const t = performance.now(); const r = await f(); return [performance.now() - t, r] }
const stat = (t: number[]) => ({ n: t.length, p50: +pct(t, 50).toFixed(1), p95: +pct(t, 95).toFixed(1), max: +Math.max(...t).toFixed(1) })
beforeAll(async () => { app = await startTestApp({ sms }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await resetRedis(redis) })

it('entry write, list, summary, overview, goals and report on ~600 entries; reminder worker over 500 due reminders', async () => {
  const A = await signUp('Perf Lối sống'); await consent(A, 'lifestyle_self_report').expect(200)
  // 1. write latency through the API: one activity entry (+ steps / minutes measurements) per day for 90 days
  const w: number[] = []
  for (let d = 0; d < 90; d++) w.push((await timed(() => api.keyed(A, '/members/me/lifestyle/entries', { pillar: 'activity', occurredAt: new Date(Date.now() - 3_600_000 - d * 86_400_000).toISOString(), steps: 3000 + d, activeMinutes: 20, workoutType: 'walking' }).expect(201)))[0])
  // 2. bulk history (direct SQL, 6 stress check-ins a day for 90 days: the VOLUME under test, not the insert path; stress keeps its values in `data`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO lifestyle_entries (subject_user_id, pillar, kind, local_date, occurred_at, time_zone, data, created_by)
    SELECT $1::uuid, 'stress', 'stress_checkin', ((now() - make_interval(days => g, hours => h)) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, now() - make_interval(days => g, hours => h), 'Asia/Ho_Chi_Minh', '{"stressLevel":3,"mood":3}'::jsonb, $1::uuid
    FROM generate_series(0, 89) g, generate_series(1, 6) h`, A.userId)
  const entries = Number((await migrator.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM lifestyle_entries WHERE subject_user_id = $1::uuid`, A.userId))[0]?.n)
  const run = async (path: string, n = 15) => { const t: number[] = []; for (let i = 0; i < n; i++) t.push((await timed(() => api.get(A, path).expect(200)))[0]); return stat(t) }
  const list = await run('/members/me/lifestyle/entries?pillar=activity&limit=50')
  const summary7 = await run('/members/me/lifestyle/summary?pillar=activity&days=7')
  const summary28 = await run('/members/me/lifestyle/summary?pillar=activity&days=28')
  const overview = await run('/members/me/lifestyle/overview')
  const report = await run(`/reports/personal?from=${new Date(Date.now() - 27 * 86_400_000).toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}&sections=lifestyle,lifestyle_sensitive`)
  // 3. goals: one per pillar, live progress (the catalogue has 18 measures; 6 here are enough to time the calculation path)
  for (const g of [{ pillar: 'activity', measure: 'steps_total', target: 5000 }, { pillar: 'activity', measure: 'active_minutes_total', target: 100 }, { pillar: 'stress', measure: 'stress_checkins', target: 3 }]) await api.keyed(A, '/members/me/lifestyle/goals', g)
  const goals = await run('/members/me/lifestyle/goals')
  // 4. reminder worker over 500 due reminders
  const users: string[] = []
  for (let i = 0; i < 25; i++) { if (i % 3 === 0) { await sms.settled(); await resetRedis(redis) } const u = await signUp(`Perf Nhắc ${i}`); await consent(u, 'lifestyle_self_report').expect(200); users.push(u.userId) }
  await migrator.$executeRawUnsafe(`UPDATE lifestyle_reminders SET enabled = false, next_due_at = NULL WHERE enabled`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO lifestyle_reminders (subject_user_id, pillar, local_time, weekdays, time_zone, enabled, next_due_at)
    SELECT u::uuid, (ARRAY['nutrition','activity','sleep','stress','substances','social'])[1 + (g % 6)], lpad(g::text, 2, '0') || ':00', ARRAY[1,2,3,4,5,6,7]::smallint[], 'Asia/Ho_Chi_Minh', true, now() - interval '1 minute'
    FROM unnest($1::text[]) u, generate_series(0, 19) g`, users).catch((e) => { throw new Error(`reminder seed (schema changed?): ${String(e).slice(0, 300)}`) })
  let sent = 0; const [workerMs] = await timed(async () => { for (;;) { const n = await sendLifestyleReminders({ prisma: app.get(PrismaService), adapters: [], now: () => new Date() }); if (!n) break; sent += n } }) // batches of 200
  const [again, none] = await timed(() => sendLifestyleReminders({ prisma: app.get(PrismaService), adapters: [], now: () => new Date() }))
  say('lifestyle', { entriesInDb: entries, writeMs: stat(w), listMs: list, summary7dMs: summary7, summary28dMs: summary28, overviewMs: overview, report28dMs: report, goalsMs: goals, worker: { dueReminders: 500, sent, batches: Math.ceil(sent / 200), ms: Math.round(workerMs), perReminderMs: +(workerMs / Math.max(sent, 1)).toFixed(2), rerunSent: none, rerunMs: Math.round(again) } })
  expect(sent).toBe(500); expect(none).toBe(0)
  expect(pct(w, 95)).toBeLessThan(2000); expect(report.p95).toBeLessThan(5000); expect(workerMs).toBeLessThan(120_000)
})
