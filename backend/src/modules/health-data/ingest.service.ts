import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { canonicalJson } from '../../common/idempotency/idempotency.interceptor'
import { RateLimiter, type RateLimitRule } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { RollupWriter, sha256 } from './measurements.service'
import { MetricCatalog, type MetricDef, type Source } from './metrics'
import { attributionTime } from './rollup'
import { MAX_BATCH_RECORDS, type IngestBatchBody } from './schemas'
import { validateRecord, type RejectCode } from './validation'

export interface IngestResult {
  batchId: string
  accepted: number
  duplicates: number
  rejected: { clientRecordId: string; code: RejectCode }[]
}

const INGEST_RATE: RateLimitRule = { name: 'ingest_batch', limit: 60, windowMs: 60_000 }

/**
 * Batch ingestion (HEALTH_DATA_ARCHITECTURE §3-4).
 *
 * This is the INGESTION INTERFACE, not device connectivity. No PUSO Watch or any device protocol exists yet and
 * there is no `devices` table (Phase 23), so nobody can prove they own a device. Therefore:
 *  - The endpoint answers 403 DEVICE_NOT_ASSIGNED unless HEALTH_INGEST_FIXTURE_MODE is on.
 *  - Fixture mode is refused by the environment validation in staging/production (BD-45).
 *  - In fixture mode the caller can only write to THEIR OWN record (subject = principal): there is no subject
 *    parameter, so a batch can never target another user.
 *
 * Semantics:
 *  - A batch is persisted atomically (one transaction): accepted rows, idempotency keys, the batch record,
 *    rollups and the outbox event commit together or not at all.
 *  - Acceptance is PER RECORD: an invalid record is reported in `rejected` and does not block the others.
 *  - Batch idempotency: (subject, batchId). Same id + same payload replays the stored result; same id +
 *    different payload is 422 IDEMPOTENCY_KEY_REUSED.
 *  - Record idempotency: key = `deviceId:clientRecordId`, global per (subject, source). Same key + same
 *    payload = duplicate; same key + different payload = rejected IDEMPOTENCY_CONFLICT (the original is kept).
 *    Equal VALUES with different keys are legitimate repeated measurements and are all stored.
 */
@Injectable()
export class IngestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly catalog: MetricCatalog,
    private readonly rollups: RollupWriter,
    private readonly consent: ConsentService,
    private readonly limiter: RateLimiter,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async ingest(actorId: string, body: IngestBatchBody, ctx: RequestContext): Promise<IngestResult> {
    if (!this.env.HEALTH_INGEST_FIXTURE_MODE) throw new AppError('DEVICE_NOT_ASSIGNED', 'No device can be authenticated before Phase 23; batch ingestion is available only in fixture mode.')
    if (body.records.length > MAX_BATCH_RECORDS) throw new AppError('PAYLOAD_TOO_LARGE', `A batch holds at most ${MAX_BATCH_RECORDS} records.`)
    await this.limiter.consume(INGEST_RATE, actorId)

    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId, subjectId: actorId, action: 'write', resourceType: 'measurement' }, ctx, tx)
      if (!(await this.consent.hasCurrent(actorId, 'device_data', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'device_data' })

      // Same batch submitted twice at once: the second waits here, then sees the first one's committed result.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ingest:${actorId}:${body.batchId}`}, 0))`
      const payloadHash = sha256(canonicalJson(body))
      const prior = await tx.ingestionBatch.findUnique({ where: { subjectUserId_id: { subjectUserId: actorId, id: body.batchId } } })
      if (prior) {
        if (prior.payloadSha256 !== payloadHash) throw new AppError('IDEMPOTENCY_KEY_REUSED')
        const r = prior.result as { accepted: number; duplicates: number; rejected: IngestResult['rejected'] }
        return { batchId: body.batchId, accepted: r.accepted, duplicates: r.duplicates, rejected: r.rejected }
      }

      const now = this.clock.now()
      const rejected: IngestResult['rejected'] = []
      interface Pending { key: string; source: Source; hash: string; id: string; def: MetricDef; rec: IngestBatchBody['records'][number]; c: Extract<ReturnType<typeof validateRecord>, { ok: true }>['candidate'] }
      const pending: Pending[] = []
      const seen = new Map<string, string>() // `${source}|${key}` -> hash, for duplicates INSIDE the batch
      let duplicates = 0

      for (const rec of body.records) {
        const def = await this.catalog.get(rec.metric)
        const source: Source = rec.source ?? 'watch'
        const v = validateRecord(def, { value: rec.value, value2: rec.value2, measuredAt: new Date(rec.measuredAt), measuredUntil: rec.measuredUntil ? new Date(rec.measuredUntil) : undefined, method: rec.method, quality: rec.quality }, { now, source, channel: 'device' })
        if (!v.ok) { rejected.push({ clientRecordId: rec.clientRecordId, code: v.code }); continue }
        const key = `${body.deviceId}:${rec.clientRecordId}`
        const hash = sha256(canonicalJson({ metric: rec.metric, at: v.candidate.measuredAt.toISOString(), until: v.candidate.measuredUntil?.toISOString() ?? null, value: rec.value, value2: rec.value2 ?? null, quality: v.candidate.quality, method: rec.method ?? null, source }))
        const composite = `${source}|${key}`
        const prev = seen.get(composite)
        if (prev !== undefined) {
          if (prev === hash) duplicates++
          else rejected.push({ clientRecordId: rec.clientRecordId, code: 'IDEMPOTENCY_CONFLICT' })
          continue
        }
        seen.set(composite, hash)
        pending.push({ key, source, hash, id: randomUUID(), def, rec, c: v.candidate })
      }

      let toInsert = pending
      if (pending.length) {
        const claimed = await tx.$queryRaw<{ source: string; idempotency_key: string }[]>`
          INSERT INTO measurement_keys (subject_user_id, source, idempotency_key, payload_sha256, measurement_public_id)
          SELECT ${actorId}::uuid, k.source, k.key, k.hash, k.id::uuid
          FROM unnest(${pending.map((p) => p.source)}::text[], ${pending.map((p) => p.key)}::text[], ${pending.map((p) => p.hash)}::text[], ${pending.map((p) => p.id)}::text[]) AS k(source, key, hash, id)
          ON CONFLICT DO NOTHING RETURNING source, idempotency_key`
        const won = new Set(claimed.map((c) => `${c.source}|${c.idempotency_key}`))
        const lost = pending.filter((p) => !won.has(`${p.source}|${p.key}`))
        if (lost.length) {
          const existing = await tx.$queryRaw<{ source: string; idempotency_key: string; payload_sha256: string }[]>`
            SELECT source, idempotency_key, payload_sha256 FROM measurement_keys
            WHERE subject_user_id = ${actorId}::uuid AND source || '|' || idempotency_key = ANY(${lost.map((p) => `${p.source}|${p.key}`)}::text[])`
          const byKey = new Map(existing.map((e) => [`${e.source}|${e.idempotency_key}`, e.payload_sha256]))
          for (const p of lost) {
            if (byKey.get(`${p.source}|${p.key}`) === p.hash) duplicates++
            else rejected.push({ clientRecordId: p.rec.clientRecordId, code: 'IDEMPOTENCY_CONFLICT' })
          }
        }
        toInsert = pending.filter((p) => won.has(`${p.source}|${p.key}`))
      }

      if (toInsert.length) {
        await tx.healthMeasurement.createMany({ data: toInsert.map((p) => ({
          publicId: p.id, subjectUserId: actorId, metric: p.c.metric, variant: p.c.variant, value: p.c.value, value2: p.c.value2, unit: p.c.unit, measuredAt: p.c.measuredAt,
          measuredUntil: p.c.measuredUntil, source: p.source, deviceId: body.deviceId, quality: p.c.quality, verification: 'device_reported' as const, idempotencyKey: p.key, batchId: body.batchId,
          metadata: body.firmwareVersion ? { firmware: body.firmwareVersion } : {},
        })) })
        await this.rollups.afterWrite(tx, actorId, toInsert.map((p) => ({ def: p.def, at: attributionTime(p.def.valueKind, p.c.measuredAt, p.c.measuredUntil) })))
      }

      const times = toInsert.map((p) => p.c.measuredAt.getTime())
      const result = { accepted: toInsert.length, duplicates, rejected }
      await tx.ingestionBatch.create({ data: {
        subjectUserId: actorId, id: body.batchId, deviceId: body.deviceId, recordCount: body.records.length, acceptedCount: toInsert.length, duplicateCount: duplicates, rejectedCount: rejected.length,
        firstMeasuredAt: times.length ? new Date(Math.min(...times)) : null, lastMeasuredAt: times.length ? new Date(Math.max(...times)) : null, payloadSha256: payloadHash, result,
      } })
      await this.audit.record({ action: 'health.ingest.batch', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'ingestion_batch', resourceId: body.batchId, scope: 'vitals', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { accepted: toInsert.length, duplicates, rejected: rejected.length } }, tx)
      return { batchId: body.batchId, ...result }
    }, { timeout: 30_000 })
  }
}
