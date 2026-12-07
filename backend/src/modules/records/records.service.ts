import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { OBJECT_STORE, StorageUnavailableError, type ObjectStore } from '../../infra/storage'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { publicScanStatus } from './files.service'
import type { RecordCreateBody, RecordListQuery } from './schemas'

/** `HealthRecord` of the OpenAPI contract. A document the user uploaded is `origin: user_upload`, `verification: unverified`, always. */
export interface HealthRecordView {
  id: string; memberId: string; type: string; title: string; recordedAt: string; providerName: string | null
  origin: 'verified_record' | 'user_upload' | 'device'; verification: 'verified' | 'unverified'; summary: string | null
  file: { id: string; mime: string; size: number; scanStatus: 'pending' | 'clean' | 'infected' | 'failed' } | null
}
export interface FileLink { url: string; expiresAt: string }

interface Row {
  id: string; subject: string; kind: string; origin: HealthRecordView['origin']; verification: HealthRecordView['verification']; title: string; recorded_at: Date
  provider_name: string | null; summary: string | null; file_id: string | null; f_mime: string | null; f_size: bigint | null; f_status: string | null; f_name: string | null
}
const SELECT = Prisma.sql`
  SELECT r.id::text, r.subject_user_id::text AS subject, r.kind, r.origin, r.verification, r.title, r.recorded_at, r.provider_name, r.summary,
         r.file_id::text, f.declared_mime AS f_mime, f.size_bytes AS f_size, f.scan_status AS f_status, f.original_name AS f_name
  FROM health_records r LEFT JOIN file_objects f ON f.id = r.file_id`

const view = (r: Row): HealthRecordView => {
  const status = r.f_status ? publicScanStatus(r.f_status) : null
  return {
    id: r.id, memberId: r.subject, type: r.kind, title: r.title, recordedAt: r.recorded_at.toISOString(), providerName: r.provider_name, origin: r.origin, verification: r.verification, summary: r.summary,
    file: r.file_id && r.f_mime && r.f_size !== null && status ? { id: r.file_id, mime: r.f_mime, size: Number(r.f_size), scanStatus: status } : null,
  }
}

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore | null,
  ) {}

  /**
   * Step 3 of the upload flow: the person says "the file is uploaded; make it a record". The client's claim is NOT trusted: the object
   * must exist in quarantine with exactly the declared size, the upload must belong to the subject, be unused and not past its window.
   * The record exists from now on, but its file stays unusable until the scan says `clean`.
   */
  async create(actorId: string, subjectId: string, body: RecordCreateBody, ctx: RequestContext): Promise<HealthRecordView> {
    if (!this.store) throw new AppError('STORAGE_UNAVAILABLE', 'Object storage is not configured.')
    const store = this.store
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'health_record' }, ctx, tx)
      const now = this.clock.now()
      // A file id of someone else (or a made-up one) is indistinguishable from "no such file": 404.
      const [file] = await tx.$queryRaw<{ id: string; key: string; size: bigint; status: string; complete_by: Date }[]>`
        SELECT id::text, storage_key AS key, size_bytes AS size, scan_status AS status, complete_by FROM file_objects
        WHERE id = ${body.fileId}::uuid AND owner_user_id = ${subjectId}::uuid FOR UPDATE`
      if (!file) throw notFound()
      if (file.status !== 'pending_upload') throw new AppError('CONFLICT', 'This upload was already used.')
      if (file.complete_by < now) throw new AppError('FILE_NOT_UPLOADED', 'The upload window has expired; start a new upload.')
      let head
      try { head = await store.head(file.key) } catch (e) {
        throw new AppError('STORAGE_UNAVAILABLE', e instanceof StorageUnavailableError ? `Object storage failed (${e.op}).` : undefined)
      }
      if (!head) throw new AppError('FILE_NOT_UPLOADED', 'No uploaded file was found for this upload.')
      if (BigInt(head.size) !== file.size) throw new AppError('FILE_NOT_UPLOADED', 'The uploaded file does not match the declared size.')

      const [rec] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO health_records (subject_user_id, kind, origin, verification, title, recorded_at, provider_name, file_id, uploaded_by)
        VALUES (${subjectId}::uuid, ${body.type}, 'user_upload', 'unverified', ${body.title}, ${body.recordedAt ? new Date(body.recordedAt) : now}, ${body.providerName ?? null}, ${body.fileId}::uuid, ${actorId}::uuid)
        RETURNING id::text`
      await tx.$executeRaw`UPDATE file_objects SET scan_status = 'pending_scan', completed_at = ${now} WHERE id = ${body.fileId}::uuid`
      await this.outbox.add(tx, 'files.file.uploaded', { fileId: body.fileId, subjectId })
      await this.audit.record({ action: 'record.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'health_record', resourceId: (rec as { id: string }).id, scope: 'records', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: body.type } }, tx)
      const [row] = await tx.$queryRaw<Row[]>`${SELECT} WHERE r.id = ${(rec as { id: string }).id}::uuid`
      return view(row as Row)
    })
  }

  async list(actorId: string, subjectId: string, q: RecordListQuery, ctx: RequestContext): Promise<{ items: HealthRecordView[]; page: { nextCursor: string | null } }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'health_record' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const curAt = cur ? new Date(cur.sort) : null
      if (cur && (Number.isNaN((curAt as Date).getTime()) || !/^[0-9a-f-]{36}$/.test(cur.id))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
      const rows = await tx.$queryRaw<Row[]>`
        ${SELECT}
        WHERE r.subject_user_id = ${subjectId}::uuid AND r.deleted_at IS NULL
          ${q.type ? Prisma.sql`AND r.kind = ${q.type}` : Prisma.empty}
          ${cur && curAt ? Prisma.sql`AND (r.recorded_at, r.id) < (${curAt}, ${cur.id}::uuid)` : Prisma.empty}
        ORDER BY r.recorded_at DESC, r.id DESC LIMIT ${q.limit + 1}`
      const more = rows.length > q.limit
      const page = more ? rows.slice(0, q.limit) : rows
      await this.policy.auditRead({ ...req, resourceId: undefined }, decision, ctx, tx)
      const last = page[page.length - 1]
      return { items: page.map(view), page: { nextCursor: more && last ? encodeCursor({ sort: last.recorded_at.toISOString(), id: last.id }) : null } }
    })
  }

  async get(actorId: string, recordId: string, ctx: RequestContext): Promise<HealthRecordView> {
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Row[]>`${SELECT} WHERE r.id = ${recordId}::uuid AND r.deleted_at IS NULL`
      if (!row) throw notFound()
      const req = { actorId, subjectId: row.subject, action: 'read', resourceType: 'health_record', resourceId: recordId } as const
      const decision = await this.policy.authorize(req, ctx, tx) // a stranger gets the same 404 as a missing record
      await this.policy.auditRead(req, decision, ctx, tx)
      return view(row)
    })
  }

  /**
   * Authorization to download — NOT the file. Checked on EVERY call: AccessPolicy first, then the scan state. Only a `clean` file gets a
   * link. The link is a presigned URL valid for FILE_DOWNLOAD_URL_TTL_SECONDS; once issued it works until it expires even if the
   * grant is revoked a second later (a presigned URL cannot be recalled). That residual risk is documented (SECURITY_ARCHITECTURE).
   */
  async fileLink(actorId: string, recordId: string, ctx: RequestContext): Promise<FileLink> {
    const store = this.store
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<(Row & { f_key: string | null })[]>`
        SELECT r.id::text, r.subject_user_id::text AS subject, r.kind, r.origin, r.verification, r.title, r.recorded_at, r.provider_name, r.summary, r.file_id::text,
               f.declared_mime AS f_mime, f.size_bytes AS f_size, f.scan_status AS f_status, f.original_name AS f_name, f.storage_key AS f_key, f.detected_mime AS f_detected
        FROM health_records r LEFT JOIN file_objects f ON f.id = r.file_id WHERE r.id = ${recordId}::uuid AND r.deleted_at IS NULL`
      if (!row) throw notFound()
      const req = { actorId, subjectId: row.subject, action: 'read', resourceType: 'record_file', resourceId: recordId } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      if (!row.file_id || !row.f_status || row.f_status === 'deleted') throw notFound()
      if (row.f_status === 'infected') throw new AppError('FILE_BLOCKED', 'The file was blocked by the antivirus scan.')
      if (row.f_status === 'failed') throw new AppError('FILE_BLOCKED', 'The file could not be verified and is not available.')
      if (row.f_status !== 'clean') throw new AppError('FILE_NOT_READY', 'The file is still being checked.')
      if (!store) throw new AppError('STORAGE_UNAVAILABLE', 'Object storage is not configured.')
      if (!row.f_key?.startsWith('clean/')) throw new AppError('FILE_NOT_READY', 'The file is not released.') // defence in depth: DB already refuses this
      let present
      try { present = await store.head(row.f_key) } catch (e) {
        throw new AppError('STORAGE_UNAVAILABLE', e instanceof StorageUnavailableError ? `Object storage failed (${e.op}).` : undefined)
      }
      if (!present) throw new AppError('FILE_NOT_READY', 'The stored file is missing; it cannot be downloaded.')
      const now = this.clock.now()
      const ttl = this.env.FILE_DOWNLOAD_URL_TTL_SECONDS
      const mime = row.f_mime ?? 'application/octet-stream'
      const url = store.presignGet(row.f_key, { expiresSec: ttl, now, downloadName: row.f_name ?? 'document', contentType: mime })
      await this.policy.auditRead(req, decision, ctx, tx)
      // The URL itself is never written anywhere.
      await this.audit.record({ action: 'record.file.download_authorized', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: row.subject, resourceType: 'record_file', resourceId: recordId, scope: 'records', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { ttlSeconds: ttl } }, tx)
      return { url, expiresAt: new Date(now.getTime() + ttl * 1000).toISOString() }
    })
  }
}
