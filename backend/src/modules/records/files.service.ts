import { createHash, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { OBJECT_STORE, ScannerUnavailableError, StorageUnavailableError, type ObjectStore, type Scanner } from '../../infra/storage'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ALLOWED_MIME, detectMime, extensionMatches, isAllowedMime, MalformedFileError, MAX_FILE_BYTES, sanitizeFileName, stripMetadata } from './content'
import type { UploadRequestBody } from './schemas'

export interface UploadTicket { fileId: string; uploadUrl: string; method: 'PUT'; headers: { 'Content-Type': string }; expiresAt: string }

/** Contract `scanStatus` (pending | clean | infected | failed). Internally richer: pending_upload → pending_scan → scanning → clean|infected|failed|deleted. */
export const publicScanStatus = (s: string): 'pending' | 'clean' | 'infected' | 'failed' | null =>
  s === 'clean' ? 'clean' : s === 'infected' ? 'infected' : s === 'failed' ? 'failed' : s === 'deleted' ? null : 'pending'

const bucketReady = new WeakSet<object>()

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore | null,
  ) {}

  /** Step 1 of the upload flow. Nothing is stored yet: this reserves a server-generated key and signs ONE short-lived PUT for it. */
  async initiate(actorId: string, subjectId: string, body: UploadRequestBody, ctx: RequestContext): Promise<UploadTicket> {
    const store = this.requireStore()
    const name = sanitizeFileName(body.fileName)
    if (!name) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'fileName', message: 'The file name is empty or unusable.' }] })
    if (body.size > MAX_FILE_BYTES) throw new AppError('PAYLOAD_TOO_LARGE', `At most ${MAX_FILE_BYTES} bytes (15 MiB).`)
    if (!isAllowedMime(body.mime)) throw new AppError('UNSUPPORTED_MEDIA_TYPE', `Allowed: ${ALLOWED_MIME.join(', ')}.`)
    if (!extensionMatches(name, body.mime)) throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'The file extension does not match the declared type.')

    const now = this.clock.now()
    const id = randomUUID()
    const key = `quarantine/${id}`
    const expires = new Date(now.getTime() + this.env.FILE_UPLOAD_URL_TTL_SECONDS * 1000)
    await this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'record_file' }, ctx, tx)
      const [r] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM file_objects WHERE owner_user_id = ${subjectId}::uuid AND scan_status = 'pending_upload' AND created_at > ${new Date(now.getTime() - 3_600_000)}`
      if ((r?.n ?? 0) >= this.env.FILE_PENDING_UPLOADS_PER_HOUR) throw new AppError('RATE_LIMITED', 'Too many uploads were started and not completed.', { retryAfter: 600 })
      const [used] = await tx.$queryRaw<{ b: bigint }[]>`SELECT COALESCE(sum(size_bytes), 0)::bigint AS b FROM file_objects WHERE owner_user_id = ${subjectId}::uuid AND deleted_at IS NULL AND scan_status NOT IN ('infected', 'failed')`
      if (Number(used?.b ?? 0) + body.size > this.env.FILE_USER_QUOTA_BYTES) throw new AppError('LIMIT_REACHED', 'The storage quota for this account is used up; delete a file first.')
      await tx.$executeRaw`
        INSERT INTO file_objects (id, owner_user_id, storage_key, original_name, declared_mime, size_bytes, upload_expires_at, complete_by)
        VALUES (${id}::uuid, ${subjectId}::uuid, ${key}, ${name}, ${body.mime}, ${body.size}, ${expires}, ${new Date(now.getTime() + this.env.FILE_COMPLETE_WINDOW_MINUTES * 60_000)})`
      // No file name, no key, no URL in the audit trail: only that an upload was started and its declared type/size class.
      await this.audit.record({ action: 'file.upload.initiated', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'file', resourceId: id, scope: 'records', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { mime: body.mime } }, tx)
    })
    await this.ensureBucket(store)
    let uploadUrl: string
    try { uploadUrl = store.presignPut(key, { contentType: body.mime, contentLength: body.size, expiresSec: this.env.FILE_UPLOAD_URL_TTL_SECONDS, now }) } catch (e) { throw this.unavailable(e) }
    return { fileId: id, uploadUrl, method: 'PUT', headers: { 'Content-Type': body.mime }, expiresAt: expires.toISOString() }
  }

  requireStore(): ObjectStore {
    if (!this.store) throw new AppError('STORAGE_UNAVAILABLE', 'Object storage is not configured.')
    return this.store
  }

  private async ensureBucket(store: ObjectStore): Promise<void> {
    if (bucketReady.has(store)) return
    try { await store.ensureBucket(); bucketReady.add(store) } catch (e) { throw this.unavailable(e) }
  }

  unavailable(e: unknown): AppError {
    if (e instanceof AppError) return e
    return new AppError('STORAGE_UNAVAILABLE', e instanceof StorageUnavailableError ? `Object storage failed (${e.op}).` : undefined)
  }
}

// ======================================================================================================== worker side

export interface ScanDeps {
  prisma: PrismaService
  store: ObjectStore | null
  scanner: Scanner | null
  audit: AuditService
  now: () => Date
  maxAttempts: number
  leaseSeconds: number
  abandonedHours: number
}

export type ScanOutcome = 'clean' | 'infected' | 'failed' | 'retry' | 'skipped'

/**
 * Scans ONE uploaded file. FAIL-CLOSED by construction:
 *   - the file is `clean` only after clamd answered "OK" for exactly the bytes that are then stored under `clean/`;
 *   - scanner or storage unavailable, a crash, an unexpected answer → NOT clean: the file goes back to `pending_scan` (retry) or,
 *     after `maxAttempts`, to `failed`; it can never be downloaded in either state;
 *   - the claim `pending_scan → scanning` is one atomic UPDATE, so a duplicate job (or two workers) does nothing the second time;
 *   - a worker that dies mid-scan leaves `scanning`, which `recoverStuckScans` returns to `pending_scan` after the lease.
 * The database also refuses a `clean` row without a hash, detected type, scan time and a `clean/` key (file_objects_clean_ck).
 */
export async function scanFile(d: ScanDeps, fileId: string): Promise<ScanOutcome> {
  const now = d.now()
  const [file] = await d.prisma.$queryRaw<{ id: string; owner: string; key: string; mime: string; size: bigint; attempts: number }[]>`
    UPDATE file_objects SET scan_status = 'scanning', scan_started_at = ${now}, scan_attempts = scan_attempts + 1
    WHERE id = ${fileId}::uuid AND scan_status = 'pending_scan'
    RETURNING id::text, owner_user_id::text AS owner, storage_key AS key, declared_mime AS mime, size_bytes AS size, scan_attempts AS attempts`
  if (!file) return 'skipped' // already scanned, being scanned by another worker, or not adopted by a record yet

  const finish = async (status: 'infected' | 'failed', detail: string, deleteObject: boolean): Promise<ScanOutcome> => {
    if (deleteObject && d.store) await d.store.delete(file.key).catch(() => undefined)
    await d.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE file_objects SET scan_status = ${status}, scan_detail = ${detail.slice(0, 120)}, scanned_at = ${d.now()} WHERE id = ${file.id}::uuid AND scan_status = 'scanning'`
      await d.audit.record({ action: 'file.scan.completed', outcome: 'allowed', actorType: 'system', subjectUserId: file.owner, resourceType: 'file', resourceId: file.id, scope: 'records', details: { result: status, detail: status === 'failed' ? detail : 'signature' } }, tx)
    })
    return status
  }
  // Transient trouble (scanner/storage down, unexpected error): release the lease for a retry, or give up after maxAttempts.
  const transient = async (detail: string): Promise<ScanOutcome> => {
    if (file.attempts >= d.maxAttempts) return finish('failed', detail, false)
    await d.prisma.$executeRaw`UPDATE file_objects SET scan_status = 'pending_scan', scan_detail = ${detail} WHERE id = ${file.id}::uuid AND scan_status = 'scanning'`
    return 'retry'
  }

  try {
    if (!d.store) return await transient('storage_not_configured')
    if (!d.scanner) return await transient('scanner_not_configured')
    const bytes = await d.store.get(file.key, MAX_FILE_BYTES)
    if (!bytes) return await finish('failed', 'object_missing', false)
    if (BigInt(bytes.length) !== file.size) return await finish('failed', 'size_mismatch', true)
    // Antivirus FIRST: nothing in this service parses or interprets the bytes before clamd has looked at them.
    const verdict = await d.scanner.scan(bytes)
    if (verdict.verdict === 'infected') return await finish('infected', verdict.signature, true)
    const declared = file.mime
    const detected = detectMime(bytes)
    if (!detected || detected !== declared) return await finish('failed', 'mime_mismatch', true)

    // Clean. Strip metadata, store the approved copy under `clean/`, THEN flip the row, THEN drop the quarantine copy.
    let approved: Buffer
    try { approved = stripMetadata(bytes, detected) } catch (e) {
      if (e instanceof MalformedFileError) return await finish('failed', e.code, true)
      throw e
    }
    const cleanKey = `clean/${file.id}`
    await d.store.put(cleanKey, approved, detected)
    const sha = createHash('sha256').update(approved).digest('hex')
    const flipped = await d.prisma.$transaction(async (tx: Tx) => {
      const n = await tx.$executeRaw`
        UPDATE file_objects SET scan_status = 'clean', storage_key = ${cleanKey}, sha256 = ${sha}, detected_mime = ${detected}, size_bytes = ${approved.length}, scanned_at = ${d.now()}, scan_detail = NULL
        WHERE id = ${file.id}::uuid AND scan_status = 'scanning'`
      if (n === 1) await d.audit.record({ action: 'file.scan.completed', outcome: 'allowed', actorType: 'system', subjectUserId: file.owner, resourceType: 'file', resourceId: file.id, scope: 'records', details: { result: 'clean' } }, tx)
      return n === 1
    })
    if (flipped) await d.store.delete(file.key).catch(() => undefined) // best effort: a leftover quarantine copy is never served
    return flipped ? 'clean' : 'skipped'
  } catch (e) {
    if (e instanceof ScannerUnavailableError) return transient('scanner_unavailable')
    if (e instanceof StorageUnavailableError) return transient('storage_unavailable')
    return transient('scan_error')
  }
}

export interface RecoveryResult { requeued: string[]; failed: number }

/**
 * Crash recovery. Returns files stuck in `scanning` past the lease to `pending_scan`, and re-announces files that are `pending_scan`
 * but whose job may have been lost (queue flushed, relay crash). Files past `maxAttempts` become `failed`. Re-announcing is safe:
 * the claim in `scanFile` is atomic, so a duplicate job is a no-op.
 */
export async function recoverStuckScans(d: Pick<ScanDeps, 'prisma' | 'now' | 'leaseSeconds' | 'maxAttempts'>, outbox: OutboxService): Promise<RecoveryResult> {
  const now = d.now()
  const lease = new Date(now.getTime() - d.leaseSeconds * 1000)
  return d.prisma.$transaction(async (tx: Tx) => {
    await tx.$executeRaw`UPDATE file_objects SET scan_status = 'pending_scan' WHERE scan_status = 'scanning' AND scan_started_at < ${lease}`
    const failed = await tx.$executeRaw`UPDATE file_objects SET scan_status = 'failed', scan_detail = 'scan_attempts_exceeded', scanned_at = ${now} WHERE scan_status = 'pending_scan' AND scan_attempts >= ${d.maxAttempts}`
    const stale = await tx.$queryRaw<{ id: string; subject: string }[]>`
      SELECT id::text, owner_user_id::text AS subject FROM file_objects
      WHERE scan_status = 'pending_scan' AND completed_at < ${lease} AND (scan_started_at IS NULL OR scan_started_at < ${lease}) ORDER BY completed_at LIMIT 200`
    for (const f of stale) await outbox.add(tx, 'files.file.uploaded', { fileId: f.id, subjectId: f.subject })
    return { requeued: stale.map((f) => f.id), failed }
  })
}

/**
 * Cleans up TEMPORARY uploads that no record ever adopted (the person started an upload and never finished). This is NOT a
 * medical-record retention rule: a file referenced by a record is never touched here, and no medical record or approved file is
 * deleted by any automatic job. Rows are marked `deleted` (kept as a trace), their quarantine object is removed.
 */
export async function purgeAbandonedUploads(d: Pick<ScanDeps, 'prisma' | 'store' | 'now' | 'abandonedHours'>): Promise<number> {
  const cutoff = new Date(d.now().getTime() - d.abandonedHours * 3_600_000)
  const rows = await d.prisma.$queryRaw<{ id: string; key: string }[]>`
    SELECT f.id::text, f.storage_key AS key FROM file_objects f WHERE f.scan_status = 'pending_upload' AND f.complete_by < ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM health_records r WHERE r.file_id = f.id) ORDER BY f.created_at LIMIT 200`
  let n = 0
  for (const f of rows) {
    if (d.store) {
      try { await d.store.delete(f.key) } catch { continue } // storage down: leave the row, try again next run (never mark deleted while the object may exist)
    }
    n += await d.prisma.$executeRaw`UPDATE file_objects SET scan_status = 'deleted', deleted_at = ${d.now()} WHERE id = ${f.id}::uuid AND scan_status = 'pending_upload'`
  }
  return n
}
