import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AuditService } from '../../src/common/audit/audit.service'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { ClamdScanner, createObjectStore, type ObjectStore } from '../../src/infra/storage'
import { scanFile, type ScanDeps } from '../../src/modules/records'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 25 measurements on a developer machine (Windows, Docker Desktop, one PostgreSQL/MinIO/ClamAV container each).
 * SYNTHETIC DATA. These are observations, NOT service levels or production throughput claims: the asserts are only loose sanity bounds.
 */
jest.setTimeout(240_000)
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)
const env = loadEnv()
const store = createObjectStore(env) as ObjectStore
const scanner = new ClamdScanner({ host: env.CLAMAV_HOST as string, port: env.CLAMAV_PORT })
const say = (name: string, o: object) => process.stderr.write(`[perf] ${name}: ${JSON.stringify(o)}\n`)
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] as number
const timed = async <T>(f: () => Promise<T>): Promise<[number, T]> => { const t = performance.now(); const r = await f(); return [performance.now() - t, r] }
const PDF = (n: number, salt: string) => Buffer.concat([Buffer.from(`%PDF-1.4\n%${salt}\n`), Buffer.alloc(n, 0x20), Buffer.from('\n%%EOF\n')])

beforeAll(async () => { app = await startTestApp({ sms }); await store.ensureBucket() })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await resetRedis(redis) })

it('medication schedule queries and 14-day adherence with 20 medications x 4 doses/day over 14 days (~1,100 dose events)', async () => {
  const A = await signUp('Perf Thuốc')
  for (let i = 0; i < 20; i++) await api.keyed(A, '/members/me/medications', { name: `Thuốc ${i}`, times: ['06:00', '11:00', '17:00', '22:00'] }).expect(201)
  await migrator.$executeRaw`INSERT INTO dose_events (medication_id, schedule_id, subject_user_id, scheduled_for, local_date, status, recorded_at, recorded_by)
    SELECT x.medication_id, x.id, ${A.userId}::uuid, x.at, (x.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, x.st, x.at + interval '5 minutes', CASE WHEN x.st = 'taken' THEN ${A.userId}::uuid END
    FROM (SELECT s.id, s.medication_id, d.at, CASE WHEN random() < 0.8 THEN 'taken' ELSE 'missed' END AS st
      FROM medication_schedules s CROSS JOIN LATERAL (SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') - make_interval(days => g) + s.time_of_day) AT TIME ZONE 'Asia/Ho_Chi_Minh' AS at FROM generate_series(1, 14) g) d
      WHERE s.effective_until IS NULL AND s.medication_id IN (SELECT id FROM medications WHERE subject_user_id = ${A.userId}::uuid)) x
    ON CONFLICT DO NOTHING`
  const count = Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM dose_events WHERE subject_user_id = ${A.userId}::uuid`)[0]?.n)
  const run = async (path: string, n = 15) => { const t: number[] = []; for (let i = 0; i < n; i++) t.push((await timed(() => api.get(A, path).expect(200)))[0]); return { p50: +pct(t, 50).toFixed(1), p95: +pct(t, 95).toFixed(1), max: +Math.max(...t).toFixed(1) } }
  const list = await run('/members/me/medications')
  const doses = await run('/members/me/dose-events')
  const adherence = await run('/members/me/medication-adherence')
  say('medications', { doseEventsInDb: count, listMs: list, todayDosesMs: doses, adherence14dMs: adherence })
  expect(adherence.p95).toBeLessThan(5000)
})

it('record listing, upload initiation, concurrent uploads, scan duration and scan queue age', async () => {
  const A = await signUp('Perf Hồ sơ')
  const prisma = app.get(PrismaService)
  const deps: ScanDeps = { prisma, audit: app.get(AuditService), store, scanner, now: () => new Date(), maxAttempts: 5, leaseSeconds: 300, abandonedHours: 24 }
  const init: number[] = []
  const sizes = [20_000, 200_000, 2_000_000]
  const made: { fileId: string; size: number }[] = []
  for (let i = 0; i < 12; i++) {
    const bytes = PDF(sizes[i % 3] as number, `s${i}`)
    const [ms, t] = await timed(() => api.post(A, '/members/me/records/uploads', { fileName: `p${i}.pdf`, mime: 'application/pdf', size: bytes.length }).expect(201))
    init.push(ms)
    expect((await fetch(t.body.uploadUrl, { method: 'PUT', headers: t.body.headers, body: new Uint8Array(bytes) })).status).toBe(200)
    await api.keyed(A, '/members/me/records', { fileId: t.body.fileId, type: 'lab', title: `p${i}` }).expect(201)
    made.push({ fileId: t.body.fileId, size: bytes.length })
  }
  const queueAgeMs = Math.round(Date.now() - ((await migrator.$queryRaw<{ t: Date }[]>`SELECT min(completed_at) AS t FROM file_objects WHERE owner_user_id = ${A.userId}::uuid AND scan_status = 'pending_scan'`)[0]?.t.getTime() ?? Date.now()))
  const scanMs: Record<number, number[]> = {}
  const startedAll = performance.now()
  for (const f of made) { const [ms, out] = await timed(() => scanFile(deps, f.fileId)); expect(out).toBe('clean'); (scanMs[f.size > 1_000_000 ? 2_000_000 : f.size > 100_000 ? 200_000 : 20_000] ??= []).push(ms) }
  const drainMs = performance.now() - startedAll
  const list: number[] = []
  for (let i = 0; i < 15; i++) list.push((await timed(() => api.get(A, '/members/me/records?limit=20').expect(200)))[0])
  const links: number[] = []
  const recs = (await api.get(A, '/members/me/records?limit=12').expect(200)).body.items as { id: string }[]
  for (const r of recs) links.push((await timed(() => api.get(A, `/records/${r.id}/file`).expect(200)))[0])
  // concurrent initiation (20 at once, different users would be rate-limited per user; one user stays below the 20/hour cap by using a second account)
  const B = await signUp('Perf Song song')
  const [wall] = await timed(() => Promise.all(Array.from({ length: 15 }, (_, i) => api.post(B, '/members/me/records/uploads', { fileName: `c${i}.pdf`, mime: 'application/pdf', size: 1000 }).expect(201))))
  say('files', {
    initiateMs: { p50: +pct(init, 50).toFixed(1), max: +Math.max(...init).toFixed(1) },
    scanMsBySizeBytes: Object.fromEntries(Object.entries(scanMs).map(([k, v]) => [k, { n: v.length, p50: +pct(v, 50).toFixed(0), max: +Math.max(...v).toFixed(0) }])),
    twelveFilesDrainedSequentiallyMs: Math.round(drainMs), oldestPendingScanAgeAtStartMs: queueAgeMs,
    recordListMs: { p50: +pct(list, 50).toFixed(1), p95: +pct(list, 95).toFixed(1) }, downloadAuthorizationMs: { p50: +pct(links, 50).toFixed(1), max: +Math.max(...links).toFixed(1) },
    concurrentInitiate15WallMs: Math.round(wall),
  })
})

it('behaviour when the scanner and the storage are unreachable (bounded, fail closed, no hang)', async () => {
  const A = await signUp('Perf Lỗi')
  const prisma = app.get(PrismaService)
  const bytes = PDF(1000, 'down')
  const t = (await api.post(A, '/members/me/records/uploads', { fileName: 'd.pdf', mime: 'application/pdf', size: bytes.length }).expect(201)).body
  await fetch(t.uploadUrl, { method: 'PUT', headers: t.headers, body: new Uint8Array(bytes) })
  await api.keyed(A, '/members/me/records', { fileId: t.fileId, type: 'lab', title: 'x' }).expect(201)
  const deadScanner = new ClamdScanner({ host: '127.0.0.1', port: 1, timeoutMs: 2000 })
  const [scanFailMs, out] = await timed(() => scanFile({ prisma, audit: app.get(AuditService), store, scanner: deadScanner, now: () => new Date(), maxAttempts: 5, leaseSeconds: 300, abandonedHours: 24 }, t.fileId))
  expect(out).toBe('retry')
  const deadStore = createObjectStore({ ...env, S3_ENDPOINT: 'http://127.0.0.1:1' }) as ObjectStore
  const [headFailMs, headErr] = await timed(() => deadStore.head(`quarantine/${t.fileId}`).then(() => 'ok', (e: Error) => e.name))
  say('failure_behaviour', { scannerRefusedConnectionToRetryMs: Math.round(scanFailMs), storageRefusedConnectionToErrorMs: Math.round(headFailMs), storageError: headErr })
  expect((await migrator.$queryRaw<{ s: string }[]>`SELECT scan_status AS s FROM file_objects WHERE id = ${t.fileId}::uuid`)[0]?.s).toBe('pending_scan')
})
