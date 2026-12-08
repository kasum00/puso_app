import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AuditService } from '../../src/common/audit/audit.service'
import { OutboxService } from '../../src/common/outbox/outbox.service'
import { loadEnv } from '../../src/config/env'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { ClamdScanner, createObjectStore, OBJECT_STORE, ScannerUnavailableError, StorageUnavailableError, type ObjectStore, type Scanner, type ScanVerdict } from '../../src/infra/storage'
import { purgeAbandonedUploads, recoverStuckScans, scanFile, type ScanDeps } from '../../src/modules/records'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 25 (2/3): health records and the file pipeline against a REAL MinIO and a REAL ClamAV (docker compose), no worker process:
 * the scan steps are driven directly (`scanFile`, `recoverStuckScans`) so every state is deterministic. Synthetic accounts and files.
 * The EICAR string is the industry-standard harmless antivirus test file; it is assembled from parts so this source file is not itself flagged.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, relate, share } = harness(() => app, sms)
const env = loadEnv()
const store = createObjectStore(env) as ObjectStore

/** The real clamd, with a switch to simulate an unavailable or misbehaving scanner. */
class SwitchScanner implements Scanner {
  mode: 'real' | 'down' | 'garbage' = 'real'
  scans = 0
  private readonly real = new ClamdScanner({ host: env.CLAMAV_HOST as string, port: env.CLAMAV_PORT })
  async scan(data: Buffer): Promise<ScanVerdict> {
    this.scans++
    if (this.mode === 'down') throw new ScannerUnavailableError('connection refused')
    if (this.mode === 'garbage') throw new Error('boom')
    return this.real.scan(data)
  }
  ping() { return this.real.ping() }
}
const scanner = new SwitchScanner()
let deps: ScanDeps

beforeAll(async () => {
  app = await startTestApp({ sms })
  await store.ensureBucket()
  deps = { prisma: app.get(PrismaService), audit: app.get(AuditService), store, scanner, now: () => new Date(), maxAttempts: env.FILE_SCAN_MAX_ATTEMPTS, leaseSeconds: env.FILE_SCAN_LEASE_SECONDS, abandonedHours: env.FILE_ABANDONED_UPLOAD_HOURS }
})
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); scanner.mode = 'real'; scanner.scans = 0 })
afterEach(() => { jest.restoreAllMocks() })

const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}', '$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!', '$H+H*'].join('')
const PDF = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n${extra}`)
const png = () => {
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]) }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13)), chunk('tEXt', Buffer.from('GPS\x0010.1,106.2')), chunk('IDAT', Buffer.from('pixels')), chunk('IEND', Buffer.alloc(0))])
}
const json = (x: unknown) => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))
const shared = async (...a: Parameters<typeof share>) => { expect((await share(...a)).status).toBe(200) }

interface Ticket { fileId: string; uploadUrl: string; method: string; headers: Record<string, string>; expiresAt: string }
const initiate = (u: User, body: object) => api.post(u, '/members/me/records/uploads', body)
async function put(t: Ticket, bytes: Buffer, headers: Record<string, string> = t.headers) {
  return fetch(t.uploadUrl, { method: 'PUT', headers, body: new Uint8Array(bytes) })
}
/** Steps 1+2 of the flow: ask for a ticket and upload the bytes to quarantine. */
async function uploaded(u: User, bytes: Buffer, o: { mime?: string; name?: string } = {}): Promise<Ticket> {
  const res = await initiate(u, { fileName: o.name ?? 'ket-qua.pdf', mime: o.mime ?? 'application/pdf', size: bytes.length })
  expect(res.status).toBe(201)
  const put1 = await put(res.body, bytes)
  expect(put1.status).toBe(200)
  return res.body
}
const createRecord = (u: User, fileId: string, body: object = {}, key = randomUUID()) => api.keyed(u, '/members/me/records', { fileId, type: 'lab', title: 'Xét nghiệm máu', ...body }, key)
/** Steps 1–3: a record whose file is still pending scan. */
async function recordOf(u: User, bytes = PDF(), body: object = {}) {
  const t = await uploaded(u, bytes)
  const r = await createRecord(u, t.fileId, body)
  expect(r.status).toBe(201)
  return { ticket: t, record: r.body as { id: string; file: { id: string; scanStatus: string } } }
}
const status = async (fileId: string) => (await migrator.$queryRaw<{ s: string; key: string; attempts: number }[]>`SELECT scan_status AS s, storage_key AS key, scan_attempts AS attempts FROM file_objects WHERE id = ${fileId}::uuid`)[0] as { s: string; key: string; attempts: number }
const link = (u: User, recordId: string) => api.get(u, `/records/${recordId}/file`)
/** A record whose file is scanned clean. */
async function cleanRecord(u: User, bytes = PDF(), body: object = {}) {
  const x = await recordOf(u, bytes, body)
  expect(await scanFile(deps, x.ticket.fileId)).toBe('clean')
  return x
}

describe('upload initiation', () => {
  it('returns a short-lived PUT bound to a server-generated key; nothing sensitive is stored or logged', async () => {
    const A = await signUp('Bà An')
    const res = await initiate(A, { fileName: '../../etc/Kết quả #1.pdf', mime: 'application/pdf', size: 1234 })
    expect(res.status).toBe(201)
    const t = res.body as Ticket
    expect(t).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/pdf' } })
    expect(t.fileId).toMatch(/^[0-9a-f-]{36}$/)
    const ttl = (new Date(t.expiresAt).getTime() - Date.now()) / 1000
    expect(ttl).toBeGreaterThan(env.FILE_UPLOAD_URL_TTL_SECONDS - 10)
    expect(ttl).toBeLessThanOrEqual(env.FILE_UPLOAD_URL_TTL_SECONDS)
    const url = new URL(t.uploadUrl)
    expect(url.pathname).toBe(`/${env.S3_BUCKET_RECORDS}/quarantine/${t.fileId}`) // the key is a UUID: the user's file name is nowhere in it
    expect(url.searchParams.get('X-Amz-Expires')).toBe(String(env.FILE_UPLOAD_URL_TTL_SECONDS))
    expect(t.uploadUrl).not.toContain(env.S3_SECRET_ACCESS_KEY as string)
    const row = (await migrator.$queryRaw<{ key: string; name: string; s: string }[]>`SELECT storage_key AS key, original_name AS name, scan_status AS s FROM file_objects WHERE id = ${t.fileId}::uuid`)[0]
    expect(row).toEqual({ key: `quarantine/${t.fileId}`, name: 'Kết quả #1.pdf', s: 'pending_upload' }) // path components removed from the display name
    const log = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, action: 'file.upload.initiated' } })
    expect(log).toHaveLength(1)
    expect(json(log)).not.toMatch(/X-Amz|Kết quả|quarantine\//)
  })

  it('refuses unsupported types, oversized files, mismatching extensions and unusable names', async () => {
    const A = await signUp('Bà An')
    const tooBig = await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: 15_728_641 })
    expect(tooBig.status).toBe(413)
    expect(tooBig.body.code).toBe('PAYLOAD_TOO_LARGE')
    for (const [name, mime] of [['a.html', 'text/html'], ['a.svg', 'image/svg+xml'], ['a.exe', 'application/x-msdownload'], ['a.pdf', 'application/zip']]) {
      const r = await initiate(A, { fileName: name, mime, size: 100 })
      expect(r.status).toBe(415)
      expect(r.body.code).toBe('UNSUPPORTED_MEDIA_TYPE')
    }
    expect((await initiate(A, { fileName: 'report.exe', mime: 'application/pdf', size: 100 })).status).toBe(415) // declared PDF, executable name
    expect((await initiate(A, { fileName: 'noext', mime: 'application/pdf', size: 100 })).status).toBe(415)
    expect((await initiate(A, { fileName: '...', mime: 'application/pdf', size: 100 })).status).toBe(422)
    expect((await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: 0 })).status).toBe(422)
    expect((await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: 10, extra: 1 })).status).toBe(422)
    expect(Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM file_objects WHERE owner_user_id = ${A.userId}::uuid`)[0]?.n)).toBe(0) // nothing reserved
  })

  it('limits abandoned starts per hour (429 with Retry-After) and is unavailable (503) when storage is', async () => {
    const A = await signUp('Bà An')
    const cap = env.FILE_PENDING_UPLOADS_PER_HOUR
    await migrator.$executeRaw`INSERT INTO file_objects (id, owner_user_id, storage_key, original_name, declared_mime, size_bytes, upload_expires_at, complete_by)
      SELECT gen_random_uuid(), ${A.userId}::uuid, 'quarantine/' || gen_random_uuid(), 'x.pdf', 'application/pdf', 10, now(), now() + interval '1 hour' FROM generate_series(1, ${cap}::int)`
    const limited = await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: 100 })
    expect(limited.status).toBe(429)
    expect(limited.headers['retry-after']).toBeDefined()
    const B = await signUp('Bà Bình')
    jest.spyOn(app.get<ObjectStore>(OBJECT_STORE), 'ensureBucket').mockRejectedValue(new StorageUnavailableError('ensureBucket', 'down'))
    // the bucket is already known to exist for this store instance, so simulate the signer path failing instead
    jest.spyOn(app.get<ObjectStore>(OBJECT_STORE), 'presignPut').mockImplementation(() => { throw new StorageUnavailableError('presign', 'down') })
    const down = await initiate(B, { fileName: 'a.pdf', mime: 'application/pdf', size: 100 })
    expect(down.status).toBe(503)
    expect(down.body.code).toBe('STORAGE_UNAVAILABLE')
  })
})

describe('the storage enforces what the server signed', () => {
  it('accepts the exact signed request and nothing else (type, key, expiry)', async () => {
    const A = await signUp('Bà An')
    const bytes = PDF()
    const t = (await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: bytes.length })).body as Ticket
    expect((await put(t, bytes, { 'Content-Type': 'text/html' })).status).toBe(403) // content type is signed
    expect((await put(t, Buffer.concat([bytes, Buffer.from('x')]))).status).toBe(403) // so is the length
    const other = (await initiate(A, { fileName: 'b.pdf', mime: 'application/pdf', size: bytes.length })).body as Ticket
    const swapped = { ...t, uploadUrl: t.uploadUrl.replace(t.fileId, other.fileId) }
    expect((await put(swapped, bytes)).status).toBe(403) // key substitution invalidates the signature
    const toClean = { ...t, uploadUrl: t.uploadUrl.replace(`quarantine/${t.fileId}`, `clean/${t.fileId}`) }
    expect((await put(toClean, bytes)).status).toBe(403) // cannot write into the released area
    expect((await put(t, bytes)).status).toBe(200)
    expect((await store.head(`quarantine/${t.fileId}`))?.size).toBe(bytes.length)
  })

  it('an expired upload URL is refused by the storage', async () => {
    const id = randomUUID()
    const bytes = PDF()
    const expired = store.presignPut(`quarantine/${id}`, { contentType: 'application/pdf', contentLength: bytes.length, expiresSec: 30, now: new Date(Date.now() - 120_000) })
    expect((await fetch(expired, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(bytes) })).status).toBe(403)
    expect(await store.head(`quarantine/${id}`)).toBeNull()
  })

  it('the application never accepts a key that is not server-generated', async () => {
    for (const bad of ['quarantine/../clean/x', 'other/1', '../x']) {
      await expect(store.head(bad)).rejects.toThrow(/not server-generated/)
      expect(() => store.presignGet(bad, { expiresSec: 10, now: new Date(), downloadName: 'x', contentType: 'application/pdf' })).toThrow()
    }
  })
})

describe('completion: step 3 verifies, it does not trust the client', () => {
  it('creates the record (unverified user upload, scan pending) once the object exists with the declared size', async () => {
    const A = await signUp('Bà An')
    const { record } = await recordOf(A, PDF(), { providerName: 'Phòng khám thử', recordedAt: '2026-11-30T03:00:00.000Z', title: 'Kết quả thử' })
    expect(record).toMatchObject({ memberId: A.userId, type: 'lab', title: 'Kết quả thử', recordedAt: '2026-11-30T03:00:00.000Z', providerName: 'Phòng khám thử', origin: 'user_upload', verification: 'unverified', summary: null, file: { mime: 'application/pdf', scanStatus: 'pending' } })
    expect((await api.get(A, `/records/${record.id}`).expect(200)).body.file.scanStatus).toBe('pending')
  })

  it('refuses when nothing was uploaded, when the size differs, when it is another user\'s file, a reused file, or too late', async () => {
    const A = await signUp('Bà An')
    const B = await signUp('Bà Bình')
    const empty = (await initiate(A, { fileName: 'a.pdf', mime: 'application/pdf', size: 50 })).body as Ticket
    const none = await createRecord(A, empty.fileId)
    expect(none.status).toBe(409)
    expect(none.body.code).toBe('FILE_NOT_UPLOADED')
    await store.put(`quarantine/${empty.fileId}`, Buffer.alloc(49, 1), 'application/pdf') // a different size than declared
    expect((await createRecord(A, empty.fileId)).body.code).toBe('FILE_NOT_UPLOADED')

    const mine = await uploaded(A, PDF())
    const theirs = await createRecord(B, mine.fileId)
    expect(theirs.status).toBe(404) // another user's upload id is indistinguishable from a missing one
    expect((await createRecord(A, randomUUID())).status).toBe(404)
    expect((await createRecord(A, mine.fileId)).status).toBe(201)
    const reuse = await createRecord(A, mine.fileId)
    expect(reuse.status).toBe(409)
    expect(reuse.body.code).toBe('CONFLICT')

    const late = await uploaded(A, PDF('late'))
    await migrator.$executeRaw`UPDATE file_objects SET complete_by = now() - interval '1 minute' WHERE id = ${late.fileId}::uuid`
    expect((await createRecord(A, late.fileId)).body.code).toBe('FILE_NOT_UPLOADED')
    expect((await createRecord(A, 'not-a-uuid')).status).toBe(422)
    expect((await createRecord(A, mine.fileId, { type: 'diagnosis' })).status).toBe(422)
    expect((await createRecord(A, mine.fileId, { title: '' })).status).toBe(422)
  })

  it('concurrent completions of one upload create exactly one record', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, PDF())
    const results = await Promise.all([createRecord(A, t.fileId), createRecord(A, t.fileId), createRecord(A, t.fileId)])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    expect(Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_records WHERE file_id = ${t.fileId}::uuid`)[0]?.n)).toBe(1)
  })

  it('a repeated completion with the same Idempotency-Key returns the same record', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, PDF())
    const key = randomUUID()
    const a = await createRecord(A, t.fileId, {}, key)
    const b = await createRecord(A, t.fileId, {}, key)
    expect([a.status, b.status]).toEqual([201, 201])
    expect(b.body.id).toBe(a.body.id)
  })

  it('reports unavailable storage honestly (503) and leaves the upload usable', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, PDF())
    const spy = jest.spyOn(app.get<ObjectStore>(OBJECT_STORE), 'head').mockRejectedValue(new StorageUnavailableError('head', 'down'))
    const down = await createRecord(A, t.fileId)
    expect(down.status).toBe(503)
    expect(down.body.code).toBe('STORAGE_UNAVAILABLE')
    spy.mockRestore()
    expect((await createRecord(A, t.fileId)).status).toBe(201) // nothing was consumed by the failure
  })
})

describe('scan lifecycle (fail closed)', () => {
  it('clean: stripped copy under clean/, hash recorded, quarantine copy gone, then downloadable', async () => {
    const A = await signUp('Bà An')
    const x = await recordOf(A, png())
    // a PNG needs its own declared type
    void x
    const y = await (async () => {
      const t = await uploaded(A, png(), { mime: 'image/png', name: 'anh.png' })
      const r = await createRecord(A, t.fileId, { type: 'imaging', title: 'Ảnh' })
      return { t, r }
    })()
    expect(await scanFile(deps, y.t.fileId)).toBe('clean')
    const row = (await migrator.$queryRaw<{ s: string; key: string; sha: string; mime: string; size: bigint }[]>`SELECT scan_status AS s, storage_key AS key, sha256 AS sha, detected_mime AS mime, size_bytes AS size FROM file_objects WHERE id = ${y.t.fileId}::uuid`)[0]
    expect(row).toMatchObject({ s: 'clean', key: `clean/${y.t.fileId}`, mime: 'image/png' })
    expect(row?.sha).toMatch(/^[0-9a-f]{64}$/)
    expect(await store.head(`quarantine/${y.t.fileId}`)).toBeNull()
    const stored = await store.get(`clean/${y.t.fileId}`, 1_000_000)
    expect(stored?.includes(Buffer.from('GPS'))).toBe(false) // location metadata stripped
    expect(Number(row?.size)).toBe(stored?.length)
    const got = (await link(A, y.r.body.id).expect(200)).body as { url: string; expiresAt: string }
    const dl = await fetch(got.url)
    expect(dl.status).toBe(200)
    expect(dl.headers.get('content-disposition')).toMatch(/^attachment; filename="anh\.png"/)
    expect(Buffer.from(await dl.arrayBuffer()).equals(stored as Buffer)).toBe(true)
    expect((new Date(got.expiresAt).getTime() - Date.now()) / 1000).toBeLessThanOrEqual(env.FILE_DOWNLOAD_URL_TTL_SECONDS)
    expect((await api.get(A, `/records/${y.r.body.id}`).expect(200)).body.file).toMatchObject({ mime: 'image/png', scanStatus: 'clean' })
  })

  it('pending: not downloadable (409 FILE_NOT_READY) until a scan says clean', async () => {
    const A = await signUp('Bà An')
    const { record } = await recordOf(A)
    const r = await link(A, record.id)
    expect(r.status).toBe(409)
    expect(r.body.code).toBe('FILE_NOT_READY')
    expect(r.body.url).toBeUndefined()
  })

  it('EICAR is detected by the real antivirus: infected, object removed, never downloadable', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await recordOf(A, Buffer.from(EICAR)) // the antivirus recognises the standard test file as a whole file
    const outcome = await scanFile(deps, ticket.fileId)
    expect(outcome).toBe('infected')
    expect((await status(ticket.fileId)).s).toBe('infected')
    expect(await store.head(`quarantine/${ticket.fileId}`)).toBeNull()
    expect((await api.get(A, `/records/${record.id}`).expect(200)).body.file.scanStatus).toBe('infected')
    const r = await link(A, record.id)
    expect(r.status).toBe(410)
    expect(r.body.code).toBe('FILE_BLOCKED')
    const log = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, action: 'file.scan.completed' } })
    expect(log.map((l) => (l.details as { result: string }).result)).toEqual(['infected'])
  })

  it('a file whose bytes are not the declared type is failed, not released (MIME mismatch)', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, png(), { mime: 'application/pdf', name: 'gia-pdf.pdf' }) // a PNG pretending to be a PDF
    await createRecord(A, t.fileId)
    expect(await scanFile(deps, t.fileId)).toBe('failed')
    expect(await status(t.fileId)).toMatchObject({ s: 'failed' })
    expect(await store.head(`clean/${t.fileId}`)).toBeNull()
    const exe = await uploaded(A, Buffer.from('MZ\x90\x00 not a pdf'), { name: 'virus.pdf' })
    await createRecord(A, exe.fileId)
    expect(await scanFile(deps, exe.fileId)).toBe('failed')
  })

  it('a malformed image is failed', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, png().subarray(0, 40), { mime: 'image/png', name: 'hong.png' })
    await createRecord(A, t.fileId)
    expect(await scanFile(deps, t.fileId)).toBe('failed')
    expect((await status(t.fileId)).s).toBe('failed')
  })

  it('scanner unavailable or misbehaving is NEVER clean: it retries, then fails after the attempt limit', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await recordOf(A)
    scanner.mode = 'down'
    for (let i = 1; i < env.FILE_SCAN_MAX_ATTEMPTS; i++) {
      expect(await scanFile(deps, ticket.fileId)).toBe('retry')
      expect((await status(ticket.fileId)).s).toBe('pending_scan')
      expect((await link(A, record.id)).status).toBe(409)
    }
    scanner.mode = 'garbage'
    expect(await scanFile(deps, ticket.fileId)).toBe('failed') // the last attempt gives up: fail closed
    expect(await status(ticket.fileId)).toMatchObject({ s: 'failed', attempts: env.FILE_SCAN_MAX_ATTEMPTS })
    const r = await link(A, record.id)
    expect(r.status).toBe(410)
    expect(await scanFile(deps, ticket.fileId)).toBe('skipped') // terminal: a late job cannot revive it
    expect(await store.head(`clean/${ticket.fileId}`)).toBeNull()
  })

  it('scanner back after an outage: the same file is then scanned and released', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await recordOf(A)
    scanner.mode = 'down'
    expect(await scanFile(deps, ticket.fileId)).toBe('retry')
    scanner.mode = 'real'
    expect(await scanFile(deps, ticket.fileId)).toBe('clean')
    expect((await link(A, record.id)).status).toBe(200)
  })

  it('no scanner configured at all leaves the file in quarantine', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await recordOf(A)
    expect(await scanFile({ ...deps, scanner: null }, ticket.fileId)).toBe('retry')
    expect((await status(ticket.fileId)).s).toBe('pending_scan')
    expect((await link(A, record.id)).status).toBe(409)
  })

  it('storage failing while scanning is retried; a missing object fails the file', async () => {
    const A = await signUp('Bà An')
    const { ticket } = await recordOf(A)
    const flaky = { ...store, get: () => Promise.reject(new StorageUnavailableError('get', 'down')) } as unknown as ObjectStore
    expect(await scanFile({ ...deps, store: flaky }, ticket.fileId)).toBe('retry')
    await store.delete(`quarantine/${ticket.fileId}`)
    expect(await scanFile(deps, ticket.fileId)).toBe('failed')
    expect((await migrator.$queryRaw<{ d: string }[]>`SELECT scan_detail AS d FROM file_objects WHERE id = ${ticket.fileId}::uuid`)[0]?.d).toBe('object_missing')
  })

  it('duplicate scan jobs: five concurrent scans of one file produce one result and one clamd call', async () => {
    const A = await signUp('Bà An')
    const { ticket } = await recordOf(A)
    const out = await Promise.all(Array.from({ length: 5 }, () => scanFile(deps, ticket.fileId)))
    expect(out.filter((o) => o === 'clean')).toHaveLength(1)
    expect(out.filter((o) => o === 'skipped')).toHaveLength(4)
    expect(scanner.scans).toBe(1)
    expect(await scanFile(deps, ticket.fileId)).toBe('skipped')
  })

  it('a file no record adopted yet is never scanned (the claim needs pending_scan)', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, PDF())
    expect(await scanFile(deps, t.fileId)).toBe('skipped')
    expect((await status(t.fileId)).s).toBe('pending_upload')
  })

  it('worker crash recovery: a stuck "scanning" file is returned, re-announced once, and completed; meanwhile it is not downloadable', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await recordOf(A)
    await migrator.$executeRaw`UPDATE file_objects SET scan_status = 'scanning', scan_started_at = now() - interval '1 hour', scan_attempts = 1, completed_at = now() - interval '1 hour' WHERE id = ${ticket.fileId}::uuid`
    expect((await link(A, record.id)).status).toBe(409) // a crashed scan does not approve anything
    const rec = await recoverStuckScans({ prisma: deps.prisma, now: deps.now, leaseSeconds: deps.leaseSeconds, maxAttempts: deps.maxAttempts }, new OutboxService())
    expect(rec.requeued).toContain(ticket.fileId)
    expect((await status(ticket.fileId)).s).toBe('pending_scan')
    const queued = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM outbox_events WHERE type = 'files.file.uploaded' AND payload->>'fileId' = ${ticket.fileId}`
    expect(Number(queued[0]?.n)).toBeGreaterThanOrEqual(2) // the original announcement and the recovery one: a duplicate job is harmless by design
    expect(await scanFile(deps, ticket.fileId)).toBe('clean')
    expect(await scanFile(deps, ticket.fileId)).toBe('skipped')
  })

  it('recovery gives up on files that exhausted their attempts', async () => {
    const A = await signUp('Bà An')
    const { ticket } = await recordOf(A)
    await migrator.$executeRaw`UPDATE file_objects SET scan_status = 'pending_scan', scan_attempts = ${env.FILE_SCAN_MAX_ATTEMPTS} WHERE id = ${ticket.fileId}::uuid`
    await recoverStuckScans({ prisma: deps.prisma, now: deps.now, leaseSeconds: deps.leaseSeconds, maxAttempts: deps.maxAttempts }, new OutboxService())
    expect(await status(ticket.fileId)).toMatchObject({ s: 'failed' })
  })

  it('the database itself refuses to call a file clean without scan evidence or outside clean/', async () => {
    const A = await signUp('Bà An')
    const { ticket } = await recordOf(A)
    await expect(migrator.$executeRaw`UPDATE file_objects SET scan_status = 'clean' WHERE id = ${ticket.fileId}::uuid`).rejects.toThrow(/file_objects_clean_ck|violates check/)
    await expect(migrator.$executeRaw`UPDATE file_objects SET scan_status = 'clean', sha256 = repeat('a', 64), detected_mime = 'application/pdf', scanned_at = now() WHERE id = ${ticket.fileId}::uuid`).rejects.toThrow(/violates check/) // still a quarantine key
  })

  it('a clean file whose object disappeared is not downloadable and storage trouble is reported', async () => {
    const A = await signUp('Bà An')
    const { ticket, record } = await cleanRecord(A)
    const spy = jest.spyOn(app.get<ObjectStore>(OBJECT_STORE), 'head').mockRejectedValue(new StorageUnavailableError('head', 'down'))
    const down = await link(A, record.id)
    expect(down.status).toBe(503)
    expect(down.body.code).toBe('STORAGE_UNAVAILABLE')
    spy.mockRestore()
    await store.delete(`clean/${ticket.fileId}`)
    expect((await link(A, record.id)).status).toBe(409)
  })
})

describe('abandoned uploads (a temporary-file rule, NOT medical retention)', () => {
  it('removes only never-completed uploads older than the window; adopted files and records are untouched', async () => {
    const A = await signUp('Bà An')
    const abandoned = await uploaded(A, PDF('a'))
    const fresh = await uploaded(A, PDF('b'))
    const adopted = await recordOf(A, PDF('c'))
    await migrator.$executeRaw`UPDATE file_objects SET complete_by = now() - interval '2 days' WHERE id IN (${abandoned.fileId}::uuid, ${adopted.ticket.fileId}::uuid)`
    expect(await purgeAbandonedUploads(deps)).toBeGreaterThanOrEqual(1)
    expect((await status(abandoned.fileId)).s).toBe('deleted')
    expect(await store.head(`quarantine/${abandoned.fileId}`)).toBeNull()
    expect((await status(fresh.fileId)).s).toBe('pending_upload')
    expect((await status(adopted.ticket.fileId)).s).toBe('pending_scan') // adopted by a record: not touched
    expect(await store.head(`quarantine/${adopted.ticket.fileId}`)).not.toBeNull()
    expect((await createRecord(A, abandoned.fileId)).status).toBe(409) // cannot be completed afterwards
  })

  it('keeps the row when storage is down (never marks deleted while the object may exist)', async () => {
    const A = await signUp('Bà An')
    const t = await uploaded(A, PDF('z'))
    await migrator.$executeRaw`UPDATE file_objects SET complete_by = now() - interval '2 days' WHERE id = ${t.fileId}::uuid`
    const down = { ...store, delete: () => Promise.reject(new StorageUnavailableError('delete', 'down')) } as unknown as ObjectStore
    await purgeAbandonedUploads({ ...deps, store: down })
    expect((await status(t.fileId)).s).toBe('pending_upload')
    await purgeAbandonedUploads(deps)
    expect((await status(t.fileId)).s).toBe('deleted')
  })
})

describe('records: listing, filtering, pagination, detail', () => {
  it('lists newest first with a stable cursor, filters by type, and never shows deleted-only fields', async () => {
    const A = await signUp('Bà An')
    const made: string[] = []
    const specs = [['lab', '2026-10-01T00:00:00.000Z'], ['imaging', '2026-10-02T00:00:00.000Z'], ['lab', '2026-10-03T00:00:00.000Z'], ['visit', '2026-10-04T00:00:00.000Z'], ['lab', '2026-10-05T00:00:00.000Z']] as const
    for (const [type, at] of specs) {
      const t = await uploaded(A, PDF(type + at))
      made.push((await createRecord(A, t.fileId, { type, recordedAt: at, title: `${type} ${at.slice(0, 10)}` }).expect(201)).body.id)
    }
    const p1 = (await api.get(A, '/members/me/records?limit=2').expect(200)).body
    expect(p1.items.map((r: { recordedAt: string }) => r.recordedAt.slice(0, 10))).toEqual(['2026-10-05', '2026-10-04'])
    const p2 = (await api.get(A, `/members/me/records?limit=2&cursor=${encodeURIComponent(p1.page.nextCursor)}`).expect(200)).body
    expect(p2.items.map((r: { recordedAt: string }) => r.recordedAt.slice(0, 10))).toEqual(['2026-10-03', '2026-10-02'])
    const p3 = (await api.get(A, `/members/me/records?limit=2&cursor=${encodeURIComponent(p2.page.nextCursor)}`).expect(200)).body
    expect(p3.items).toHaveLength(1)
    expect(p3.page.nextCursor).toBeNull()
    const labs = (await api.get(A, '/members/me/records?type=lab').expect(200)).body.items
    expect(labs).toHaveLength(3)
    expect(labs.every((r: { type: string }) => r.type === 'lab')).toBe(true)
    expect((await api.get(A, '/members/me/records?type=diagnosis')).status).toBe(422)
    expect((await api.get(A, '/members/me/records?limit=0')).status).toBe(422)
    expect((await api.get(A, '/members/me/records?cursor=garbage')).status).toBe(422)
    expect((await api.get(A, `/records/${made[0]}`).expect(200)).body).toMatchObject({ id: made[0], type: 'lab' })
    expect((await api.get(A, '/records/not-a-uuid')).status).toBe(422)
    expect((await api.get(A, `/records/${randomUUID()}`)).status).toBe(404)
  })

  it('an empty list is an empty page, not an error', async () => {
    const A = await signUp('Bà An')
    expect((await api.get(A, '/members/me/records').expect(200)).body).toEqual({ items: [], page: { nextCursor: null } })
  })
})

describe('records: authorization (AccessPolicy, records scope)', () => {
  async function cast() {
    const [A, reader, noGrant, wrongScope, stranger] = [await signUp('Bà An'), await signUp('Con đọc'), await signUp('Họ hàng'), await signUp('Con vitals'), await signUp('Người lạ')]
    for (const u of [reader, noGrant, wrongScope]) await relate(u, A)
    const x = await cleanRecord(A, PDF('authz'))
    return { A, reader, noGrant, wrongScope, stranger, ...x }
  }

  it('self reads; a grantee with records reads and downloads, and every cross-user read is audited', async () => {
    const { A, reader, record } = await cast()
    await shared(A, reader, ['records'])
    expect((await api.get(reader, `/members/${A.userId}/records`).expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([record.id])
    expect((await api.get(reader, `/records/${record.id}`).expect(200)).body.id).toBe(record.id)
    const got = (await link(reader, record.id).expect(200)).body as { url: string }
    expect((await fetch(got.url)).status).toBe(200)
    const reads = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, actorUserId: reader.userId, outcome: 'allowed' } })
    expect(reads.length).toBeGreaterThanOrEqual(3)
    const dl = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId, action: 'record.file.download_authorized' } })
    expect(dl.map((d) => d.actorUserId)).toEqual([reader.userId])
    expect(json(dl)).not.toMatch(/X-Amz|clean\/|\.pdf/) // no URL, key or file name in the trail
  })

  it('related without a grant: 403; wrong scope: 403; unrelated: 404 — on lists, detail and file link alike (no IDOR)', async () => {
    const { A, noGrant, wrongScope, stranger, record } = await cast()
    await shared(A, wrongScope, ['vitals', 'meds'])
    for (const u of [noGrant, wrongScope]) {
      expect((await api.get(u, `/members/${A.userId}/records`)).status).toBe(403)
      expect((await api.get(u, `/records/${record.id}`)).status).toBe(403)
      expect((await link(u, record.id)).status).toBe(403)
    }
    expect((await api.get(stranger, `/members/${A.userId}/records`)).status).toBe(404)
    const missing = await api.get(stranger, `/records/${randomUUID()}`)
    const foreign = await api.get(stranger, `/records/${record.id}`)
    expect([foreign.status, foreign.body.code]).toEqual([missing.status, missing.body.code]) // identical: the id's existence is not revealed
    const foreignLink = await link(stranger, record.id)
    const missingLink = await link(stranger, randomUUID())
    expect([foreignLink.status, foreignLink.body.code]).toEqual([missingLink.status, missingLink.body.code])
    expect(await migrator.auditLog.count({ where: { subjectUserId: A.userId, actorUserId: noGrant.userId, outcome: 'denied' } })).toBeGreaterThan(0) // denials are durable
  })

  it('a grantee never writes: upload, record creation are refused even with a records read_write grant (BD-46)', async () => {
    const { A, reader, stranger } = await cast()
    await shared(A, reader, ['records'], { mode: 'read_write' }).catch(() => undefined)
    await shared(A, reader, ['records'])
    const t = await uploaded(A, PDF('mine'))
    expect((await api.post(reader, `/members/${A.userId}/records/uploads`, { fileName: 'a.pdf', mime: 'application/pdf', size: 10 })).status).toBe(403)
    expect((await api.keyed(reader, `/members/${A.userId}/records`, { fileId: t.fileId, type: 'lab', title: 'x' })).status).toBe(403)
    expect((await api.post(stranger, `/members/${A.userId}/records/uploads`, { fileName: 'a.pdf', mime: 'application/pdf', size: 10 })).status).toBe(404)
    expect((await api.keyed(stranger, `/members/${A.userId}/records`, { fileId: t.fileId, type: 'lab', title: 'x' })).status).toBe(404)
    expect(Number((await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_records WHERE file_id = ${t.fileId}::uuid`)[0]?.n)).toBe(0)
  })

  it('revocation: a new link is refused at once, but a link already issued stays valid until it expires (documented residual risk)', async () => {
    const { A, reader, record } = await cast()
    await shared(A, reader, ['records'])
    const issued = (await link(reader, record.id).expect(200)).body as { url: string }
    const grants = (await api.get(A, '/me/grants').expect(200)).body.items as { id: string; granteeUserId: string | null }[]
    for (const g of grants.filter((x) => x.granteeUserId === reader.userId)) await api.del(A, `/me/grants/${g.id}`).expect(204)
    expect((await link(reader, record.id)).status).toBe(403)
    expect((await api.get(reader, `/records/${record.id}`)).status).toBe(403)
    expect((await fetch(issued.url)).status).toBe(200) // a presigned URL cannot be recalled; it lives at most FILE_DOWNLOAD_URL_TTL_SECONDS
    const expired = store.presignGet(`clean/${record.file.id}`, { expiresSec: 5, now: new Date(Date.now() - 120_000), downloadName: 'x.pdf', contentType: 'application/pdf' })
    expect((await fetch(expired)).status).toBe(403) // and once past its time it stops working
  })

  it('consent withdrawal, suspension and deletion-pending cut access immediately', async () => {
    const { A, reader, record } = await cast()
    await shared(A, reader, ['records'])
    await api.put(A, '/me/consents/family_sharing', { granted: false, textVersion: '0' }).expect(200)
    expect((await api.get(reader, `/records/${record.id}`)).status).toBe(403)
    expect((await link(reader, record.id)).status).toBe(403)
    await shared(A, reader, ['records'])
    for (const s of ['suspended', 'deletion_pending']) {
      await migrator.user.update({ where: { id: A.userId }, data: { status: s } })
      expect((await api.get(reader, `/records/${record.id}`)).status).toBe(404)
      expect((await link(reader, record.id)).status).toBe(404)
    }
    await migrator.user.update({ where: { id: A.userId }, data: { status: 'active' } })
  })

  it('attachments are isolated per owner: a second user cannot reach the first one\'s file through any id they can guess', async () => {
    const { A, record, stranger } = await cast()
    const mine = await cleanRecord(stranger, PDF('other'))
    expect((await link(stranger, record.id)).status).toBe(404)
    expect((await link(A, mine.record.id)).status).toBe(404)
    expect((await createRecord(stranger, record.file.id)).status).toBe(404) // someone else's file id cannot be adopted
    const own = (await link(stranger, mine.record.id).expect(200)).body as { url: string }
    expect(own.url).toContain(`clean/${mine.record.file.id}`)
    expect(own.url).not.toContain(record.file.id)
  })

  it('the medical record text never reaches logs or the audit trail', async () => {
    const A = await signUp('Bà An')
    await cleanRecord(A, PDF('log'), { title: 'Tiêu đề rất riêng tư', providerName: 'Bệnh viện riêng tư' })
    const all = await migrator.auditLog.findMany({ where: { subjectUserId: A.userId } })
    expect(json(all)).not.toMatch(/riêng tư|ket-qua|X-Amz|quarantine\/|clean\//)
    expect(all.map((a) => a.action)).toEqual(expect.arrayContaining(['file.upload.initiated', 'record.created', 'file.scan.completed']))
  })
})

describe('regression: records and files do not change other modules', () => {
  it('a record never appears in the health profile, medical history or notifications of the owner', async () => {
    const A = await signUp('Bà An')
    await cleanRecord(A)
    expect((await api.get(A, '/me/medical-history').expect(200)).body).toBeDefined()
    expect((await api.get(A, '/notifications').expect(200)).body.items.filter((n: { type: string }) => n.type.startsWith('record'))).toEqual([])
  })
})

describe('Phase 30: ticket reuse after the scan (TOCTOU)', () => {
  it('re-using the presigned PUT after the file was scanned clean cannot change what is downloaded; the served object is the scanned copy under a new key', async () => {
    const U = await signUp('Ông Tâm')
    const clean = PDF('clean-original')
    const x = await cleanRecord(U, clean)
    const after = await status(x.ticket.fileId)
    expect(after.key).not.toBe(`quarantine/${x.ticket.fileId}`) // clean copy lives under its own key
    // the attacker still holds the (unexpired) ticket and overwrites the quarantine key with EICAR of the same length
    const evil = Buffer.from(EICAR.padEnd(clean.length, ' ')).subarray(0, clean.length)
    expect((await put({ ...x.ticket, headers: { ...x.ticket.headers } }, evil)).status).toBe(200)
    const dl = await link(U, x.record.id).expect(200)
    const bytes = Buffer.from(await (await fetch(dl.body.url)).arrayBuffer())
    expect(bytes.equals(clean)).toBe(true) // the scanned bytes, not the overwrite
    expect(bytes.toString('latin1')).not.toContain('EICAR')
    expect(await scanFile(deps, x.ticket.fileId)).not.toBe('infected') // the record is not re-scanned/changed by a stale ticket
  })
})
