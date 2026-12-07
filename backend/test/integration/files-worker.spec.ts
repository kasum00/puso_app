import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import { loadEnv } from '../../src/config/env'
import { createRedis } from '../../src/infra/redis/redis'
import { QUEUE_MAINTENANCE } from '../../src/infra/queue/queues'
import { ClamdScanner, createObjectStore, ScannerUnavailableError, type ObjectStore, type Scanner, type ScanVerdict } from '../../src/infra/storage'
import { startWorker } from '../../src/worker'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 25 (3/3): the file pipeline through the REAL worker: outbox relay → BullMQ → `files.file.uploaded` handler → clamd → MinIO.
 * Proves the wiring (the unit-level state machine is covered in records.spec.ts). Local only: nothing leaves the machine.
 */
let app: NestExpressApplication
let worker: Awaited<ReturnType<typeof startWorker>>
const sms = new CapturingSmsSender()
const workerSms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)
const env = loadEnv()
const store = createObjectStore(env) as ObjectStore
const prefix = `${env.QUEUE_PREFIX}-files`

class SwitchScanner implements Scanner {
  down = false
  private readonly real = new ClamdScanner({ host: env.CLAMAV_HOST as string, port: env.CLAMAV_PORT })
  async scan(data: Buffer): Promise<ScanVerdict> {
    if (this.down) throw new ScannerUnavailableError('connection refused')
    return this.real.scan(data)
  }
  ping() { return this.real.ping() }
}
const scanner = new SwitchScanner()

beforeAll(async () => {
  app = await startTestApp({ sms })
  await store.ensureBucket()
  worker = await startWorker({ ...env, QUEUE_PREFIX: prefix, WORKER_HEALTH_PORT: 3904 }, undefined, workerSms, { store, scanner })
})
afterAll(async () => { await worker.stop(); await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); scanner.down = false })

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(fn: () => Promise<T | null | false>, what: string, ms = 30_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await sleep(150)
  }
}
const PDF = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n${extra}`)
const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}', '$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!', '$H+H*'].join('')
async function newRecord(u: User, bytes: Buffer) {
  const t = (await api.post(u, '/members/me/records/uploads', { fileName: 'kq.pdf', mime: 'application/pdf', size: bytes.length }).expect(201)).body
  expect((await fetch(t.uploadUrl, { method: 'PUT', headers: t.headers, body: new Uint8Array(bytes) })).status).toBe(200)
  const r = (await api.keyed(u, '/members/me/records', { fileId: t.fileId, type: 'lab', title: 'Thử' }, randomUUID()).expect(201)).body
  return { fileId: t.fileId as string, recordId: r.id as string }
}
const scanStatusOf = async (u: User, recordId: string) => (await api.get(u, `/records/${recordId}`).expect(200)).body.file.scanStatus as string

describe('file scanning through the worker', () => {
  it('a new record is scanned by the worker and becomes downloadable; the quarantine copy is gone', async () => {
    const A = await signUp('Bà An')
    const x = await newRecord(A, PDF('e2e'))
    await until(async () => (await scanStatusOf(A, x.recordId)) === 'clean', 'file to become clean')
    const got = (await api.get(A, `/records/${x.recordId}/file`).expect(200)).body as { url: string }
    const res = await fetch(got.url)
    expect(res.status).toBe(200)
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF('e2e'))).toBe(true)
    expect(await store.head(`quarantine/${x.fileId}`)).toBeNull()
  })

  it('EICAR is infected through the worker and the file is never offered', async () => {
    const A = await signUp('Bà An')
    const x = await newRecord(A, Buffer.from(EICAR))
    await until(async () => (await scanStatusOf(A, x.recordId)) === 'infected', 'file to be flagged')
    const r = await api.get(A, `/records/${x.recordId}/file`)
    expect(r.status).toBe(410)
    expect(r.body.url).toBeUndefined()
  })

  it('scanner outage: the file stays pending (never clean), the job is retried, and it completes once the scanner is back', async () => {
    const A = await signUp('Bà An')
    scanner.down = true
    const x = await newRecord(A, PDF('outage'))
    await until(async () => (await migrator.$queryRaw<{ n: number }[]>`SELECT scan_attempts AS n FROM file_objects WHERE id = ${x.fileId}::uuid`)[0]?.n === 1 ? true : null, 'first failed attempt')
    expect(await scanStatusOf(A, x.recordId)).toBe('pending')
    expect((await api.get(A, `/records/${x.recordId}/file`)).status).toBe(409)
    scanner.down = false
    await until(async () => (await scanStatusOf(A, x.recordId)) === 'clean', 'retry after the outage', 40_000)
    expect((await api.get(A, `/records/${x.recordId}/file`)).status).toBe(200)
  })

  it('a lost job is re-announced by the recovery sweep (the file is not stuck forever)', async () => {
    const A = await signUp('Bà An')
    scanner.down = true
    const x = await newRecord(A, PDF('lost'))
    await until(async () => (await migrator.$queryRaw<{ n: number }[]>`SELECT scan_attempts AS n FROM file_objects WHERE id = ${x.fileId}::uuid`)[0]?.n === 1 ? true : null, 'first attempt')
    scanner.down = false
    // simulate a flushed queue: the row waits in pending_scan with no job; the sweep finds it by age and announces it again
    await migrator.$executeRaw`UPDATE file_objects SET completed_at = now() - interval '1 hour', scan_started_at = now() - interval '1 hour' WHERE id = ${x.fileId}::uuid`
    const { recoverStuckScans } = await import('../../src/modules/records')
    const { OutboxService } = await import('../../src/common/outbox/outbox.service')
    const swept = await recoverStuckScans({ prisma: worker.scanDeps.prisma, now: () => new Date(), leaseSeconds: env.FILE_SCAN_LEASE_SECONDS, maxAttempts: env.FILE_SCAN_MAX_ATTEMPTS }, new OutboxService())
    expect(swept.requeued).toContain(x.fileId)
    await until(async () => (await scanStatusOf(A, x.recordId)) === 'clean', 'recovered scan', 40_000)
  })
})

describe('worker wiring', () => {
  it('registers the medication and file maintenance schedulers', async () => {
    const connection = createRedis(env.REDIS_URL, 'puso-test-sched')
    const q = new Queue(QUEUE_MAINTENANCE, { connection, prefix })
    try {
      const names = (await q.getJobSchedulers()).map((s) => s.name)
      expect(names).toEqual(expect.arrayContaining(['generate-dose-events', 'mark-missed-doses', 'send-dose-reminders', 'recover-stuck-file-scans', 'purge-abandoned-uploads']))
    } finally { await q.close(); await connection.quit() }
  })
})
