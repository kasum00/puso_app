import { execSync } from 'node:child_process'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import { AuditService } from '../../src/common/audit/audit.service'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { ClamdScanner, createObjectStore, type ObjectStore } from '../../src/infra/storage'
import { scanFile, type ScanDeps } from '../../src/modules/records'
import { collectOpsStatus } from '../../src/worker/ops-status'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 31 preflight on a developer machine (SYNTHETIC data, one clamd container): 15 MiB uploads, concurrent scans, the per-owner quota,
 * and the operational status against the REAL scanner and object store. Observations, not capacity or SLA claims.
 */
jest.setTimeout(300_000)
const MIB = 1024 * 1024
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)
const env = loadEnv()
const store = createObjectStore(env) as ObjectStore
const scanner = new ClamdScanner({ host: env.CLAMAV_HOST as string, port: env.CLAMAV_PORT, timeoutMs: 120_000 })
const say = (name: string, o: object) => process.stderr.write(`[perf] ${name}: ${JSON.stringify(o)}\n`)
const PDF = (n: number, salt: string) => Buffer.concat([Buffer.from(`%PDF-1.4\n%${salt}\n`), Buffer.alloc(n - 30, 0x20), Buffer.from('\n%%EOF\n')])
const EICAR = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')

beforeAll(async () => { app = await startTestApp({ sms, env: { FILE_USER_QUOTA_BYTES: 15 * MIB } }); await store.ensureBucket() })
afterAll(async () => { await app.close(); redis.disconnect() })
beforeEach(async () => { await resetRedis(redis) })

const clamdMemory = (): string => { try { return execSync('docker stats --no-stream --format "{{.MemUsage}}" puso-clamav-1', { timeout: 20_000 }).toString().trim() } catch { return 'unavailable' } }

it('a 15 MiB upload goes through the whole pipeline (initiate → PUT → scan → clean) and is rejected at 15 MiB + 1', async () => {
  const A = await signUp('Tệp mười lăm MiB')
  const prisma = app.get(PrismaService)
  const deps: ScanDeps = { prisma, audit: app.get(AuditService), store, scanner, now: () => new Date(), maxAttempts: 5, leaseSeconds: 300, abandonedHours: 24 }
  await api.post(A, '/members/me/records/uploads', { fileName: 'big.pdf', mime: 'application/pdf', size: 15 * MIB + 1 }).expect(413)
  const bytes = PDF(15 * MIB, 'max')
  const t0 = performance.now()
  const t = (await api.post(A, '/members/me/records/uploads', { fileName: 'max.pdf', mime: 'application/pdf', size: bytes.length }).expect(201)).body
  expect((await fetch(t.uploadUrl, { method: 'PUT', headers: t.headers, body: new Uint8Array(bytes) })).status).toBe(200)
  const putMs = performance.now() - t0
  await api.keyed(A, '/members/me/records', { fileId: t.fileId, type: 'lab', title: 'max' }).expect(201)
  const t1 = performance.now()
  expect(await scanFile(deps, t.fileId)).toBe('clean')
  say('upload_15MiB', { initiateAndPutMs: Math.round(putMs), scanMs: Math.round(performance.now() - t1), clamdMemory: clamdMemory() })
})

it('concurrent scans of 15 MiB payloads (+ EICAR in the middle): every verdict is correct, none hangs', async () => {
  const N = 8
  const payloads = Array.from({ length: N }, (_, i) => (i === 3 ? EICAR : PDF(15 * MIB, `c${i}`)))
  const t = performance.now()
  const res = await Promise.allSettled(payloads.map((p) => scanner.scan(p)))
  const wall = Math.round(performance.now() - t)
  const verdicts = res.map((r) => (r.status === 'fulfilled' ? r.value.verdict : `error:${(r.reason as Error).message.slice(0, 60)}`))
  say('clamd_concurrent', { parallel: N, payloadMiB: 15, wallMs: wall, verdicts, clamdMemory: clamdMemory() })
  expect(verdicts.filter((v) => v === 'clean')).toHaveLength(N - 1)
  expect(verdicts[3]).toBe('infected')
})

it('per-owner storage quota: the file that would exceed it is refused (409), others are unaffected', async () => {
  const A = await signUp('Quota A'); const B = await signUp('Quota B')
  await api.post(A, '/members/me/records/uploads', { fileName: 'a.pdf', mime: 'application/pdf', size: 10 * MIB }).expect(201)
  const over = await api.post(A, '/members/me/records/uploads', { fileName: 'b.pdf', mime: 'application/pdf', size: 6 * MIB }).expect(409)
  expect(over.body.code ?? over.body.error?.code ?? JSON.stringify(over.body)).toContain('LIMIT_REACHED')
  await api.post(A, '/members/me/records/uploads', { fileName: 'c.pdf', mime: 'application/pdf', size: 5 * MIB }).expect(201) // still fits: exactly at the quota
  await api.post(B, '/members/me/records/uploads', { fileName: 'b.pdf', mime: 'application/pdf', size: 10 * MIB }).expect(201)
})

describe('operational status against the real scanner and object store', () => {
  const queues = () => [new Queue('domain-events', { connection: redis, prefix: 'p31-ops' }), new Queue('emergency', { connection: redis, prefix: 'p31-ops' })]
  it('is healthy (no critical alert) and reports the real signature age', async () => {
    const prisma = app.get(PrismaService); const qs = queues()
    const built = await scanner.signatureBuiltAt()
    const st = await collectOpsStatus({ prisma, queues: qs, store, scanner })
    say('ops_status', { signatureBuiltAt: built?.toISOString() ?? null, alerts: st.alerts.map((a) => a.code) })
    expect(built).not.toBeNull()
    expect(st.alerts.filter((a) => a.severity === 'critical')).toEqual([])
    await Promise.all(qs.map((q) => q.close()))
  })
  it('a dead scanner and a dead store become critical alerts within a bounded time', async () => {
    const prisma = app.get(PrismaService); const qs = queues()
    const t = performance.now()
    const st = await collectOpsStatus({ prisma, queues: qs, store: createObjectStore({ ...env, S3_ENDPOINT: 'http://127.0.0.1:1' }) as ObjectStore, scanner: new ClamdScanner({ host: '127.0.0.1', port: 1, timeoutMs: 1000 }) })
    expect(performance.now() - t).toBeLessThan(8000)
    expect(st.ok).toBe(false)
    expect(st.alerts.map((a) => a.code)).toEqual(expect.arrayContaining(['scanner_down', 'storage_down']))
    await Promise.all(qs.map((q) => q.close()))
  })
})
