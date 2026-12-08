import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { canonicalJson } from '../../common/idempotency/idempotency.interceptor'
import { OutboxService } from '../../common/outbox/outbox.service'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { MetricCatalog, type MetricCode, type MetricDef, type Quality, type Source } from './metrics'
import { attributionTime, recomputeRollups } from './rollup'
import type { ManualMeasurementCreateBody, ManualMeasurementPatchBody, MeasurementListQuery } from './schemas'
import { validateRecord, type RejectCode } from './validation'

/** `Measurement` of the OpenAPI contract. Provenance fields (source, verification, deviceId) are server-derived. */
export interface MeasurementView {
  id: string
  memberId: string
  metric: MetricCode
  measuredAt: string
  measuredUntil: string | null
  value: number
  value2: number | null
  unit: string
  source: Source
  deviceId: string | null
  quality: Quality
  verification: 'unverified' | 'device_reported' | 'provider_verified'
  context: string | null
  method: string | null
  pulse: number | null
  readingGroupId: string | null
  note: string | null
  /** Only the subject's own manual entries are editable, and not the heart-rate row that rides along with a blood-pressure reading. */
  editable: boolean
  updatedAt: string | null
}

interface Row {
  id: bigint
  public_id: string
  subject_user_id: string
  metric: MetricCode
  variant: string
  value: number
  value2: number | null
  unit: string
  measured_at: Date
  measured_until: Date | null
  source: Source
  device_id: string | null
  quality: Quality
  verification: MeasurementView['verification']
  reading_group_id: string | null
  context: string | null
  note: string | null
  created_by: string | null
  updated_at: Date | null
  metadata: { companionOf?: string } | null
  pulse: number | null
}

const COLS = Prisma.sql`m.id, m.public_id::text AS public_id, m.subject_user_id::text AS subject_user_id, m.metric, m.variant, m.value::float8 AS value, m.value2::float8 AS value2, m.unit,
  m.measured_at, m.measured_until, m.source, m.device_id::text AS device_id, m.quality, m.verification, m.reading_group_id::text AS reading_group_id, m.context, m.note,
  m.created_by::text AS created_by, m.updated_at, m.metadata,
  (SELECT s.value::float8 FROM health_measurements s WHERE m.metric = 'blood_pressure' AND s.reading_group_id = m.reading_group_id AND s.metric = 'heart_rate' AND s.deleted_at IS NULL LIMIT 1) AS pulse`

export const toView = (r: Row, viewerId: string): MeasurementView => ({
  id: r.public_id,
  memberId: r.subject_user_id,
  metric: r.metric,
  measuredAt: r.measured_at.toISOString(),
  measuredUntil: r.measured_until ? r.measured_until.toISOString() : null,
  value: Number(r.value),
  value2: r.value2 === null ? null : Number(r.value2),
  unit: r.unit,
  source: r.source,
  deviceId: r.device_id,
  quality: r.quality,
  verification: r.verification,
  context: r.context,
  method: r.metric === 'hrv' ? r.variant : null,
  pulse: r.pulse === null ? null : Number(r.pulse),
  readingGroupId: r.reading_group_id,
  note: r.note,
  editable: r.source === 'manual' && r.subject_user_id === viewerId && !r.metadata?.companionOf,
  updatedAt: r.updated_at ? r.updated_at.toISOString() : null,
})

/** A manual measurement that fails technical validation: 422 with the machine-readable reason. */
export function rejectionError(code: RejectCode, field: string): AppError {
  if (code === 'OUT_OF_TECHNICAL_RANGE') return new AppError('OUT_OF_TECHNICAL_RANGE', undefined, { errors: [{ path: field, message: code }] })
  return new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: field, message: code }] })
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** Shared by manual entry and batch ingestion: derived data follows every change to raw measurements. */
@Injectable()
export class RollupWriter {
  constructor(private readonly outbox: OutboxService) {}

  /** Recompute the buckets touched by `changes` (attribution instants per metric) and publish one value-free event per metric. */
  async afterWrite(tx: Tx, subjectId: string, changes: { def: MetricDef; at: Date }[]): Promise<void> {
    if (!changes.length) return
    const user = await tx.user.findUnique({ where: { id: subjectId }, select: { timeZone: true } })
    if (!user) throw new AppError('UNAUTHENTICATED')
    const byMetric = new Map<MetricCode, { def: MetricDef; from: Date; to: Date }>()
    for (const c of changes) {
      const cur = byMetric.get(c.def.code)
      if (!cur) byMetric.set(c.def.code, { def: c.def, from: c.at, to: c.at })
      else { if (c.at < cur.from) cur.from = c.at; if (c.at > cur.to) cur.to = c.at }
    }
    for (const [metric, r] of [...byMetric.entries()].sort(([a], [b]) => a.localeCompare(b))) { // fixed order: no lock-order deadlocks
      await recomputeRollups(tx, { subjectId, metric, kind: r.def.valueKind, timeZone: user.timeZone, from: r.from, to: r.to })
      await this.outbox.add(tx, 'health.measurements.changed', { subjectId, metric, from: r.from.toISOString(), to: r.to.toISOString() })
    }
  }
}

@Injectable()
export class MeasurementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicy,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly catalog: MetricCatalog,
    private readonly rollups: RollupWriter,
  ) {}

  /**
   * Writes go through the policy as `write` on `measurement`. A relative with a read_write grant is still
   * refused (the resource declares no grantee writes, BD-46): only the subject writes their own data.
   */
  private async authorizeWrite(actorId: string, subjectId: string, resourceId: string | undefined, ctx: RequestContext, tx: Tx): Promise<void> {
    await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'measurement', resourceId }, ctx, tx)
  }

  private async audited(tx: Tx, action: string, actorId: string, subjectId: string, publicId: string, ctx: RequestContext, details: Record<string, string | number | boolean>): Promise<void> {
    await this.audit.record({ action, outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'measurement', resourceId: publicId, scope: 'vitals', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details }, tx)
  }

  async createManual(actorId: string, subjectId: string, body: ManualMeasurementCreateBody, idempotencyKey: string, ctx: RequestContext): Promise<MeasurementView> {
    return this.prisma.$transaction((tx) => this.createManualIn(tx, actorId, subjectId, body, idempotencyKey, ctx))
  }

  /** Same as `createManual` inside the CALLER's transaction (Phase 32: a lifestyle entry and its measurement commit or fail together). */
  async createManualIn(tx: Tx, actorId: string, subjectId: string, body: ManualMeasurementCreateBody, idempotencyKey: string, ctx: RequestContext): Promise<MeasurementView> {
    {
      await this.authorizeWrite(actorId, subjectId, undefined, ctx, tx)
      const now = this.clock.now()
      const def = await this.catalog.get(body.metric)
      const v = validateRecord(def, { value: body.value, value2: body.value2, unit: body.unit, measuredAt: new Date(body.measuredAt), context: body.context, note: body.note }, { now, source: 'manual', channel: 'manual' })
      if (!v.ok) throw rejectionError(v.code, body.value2 !== undefined && v.code === 'INVALID_VALUE' ? 'value2' : 'value')
      const c = v.candidate

      let pulseDef: MetricDef | null = null
      if (body.pulse !== undefined) {
        if (def.code !== 'blood_pressure') throw rejectionError('VARIANT_NOT_ALLOWED', 'pulse')
        pulseDef = await this.catalog.get('heart_rate')
        const pv = validateRecord(pulseDef, { value: body.pulse, measuredAt: c.measuredAt }, { now, source: 'manual', channel: 'manual' })
        if (!pv.ok) throw rejectionError(pv.code, 'pulse')
      }

      const publicId = randomUUID()
      const hash = sha256(`${subjectId}\n${canonicalJson(body)}`)
      const claimed = await tx.$executeRaw`INSERT INTO measurement_keys (subject_user_id, source, idempotency_key, payload_sha256, measurement_public_id)
        VALUES (${subjectId}::uuid, 'manual', ${idempotencyKey}, ${hash}, ${publicId}::uuid) ON CONFLICT DO NOTHING`
      if (claimed === 0) throw new AppError('IDEMPOTENCY_KEY_REUSED') // key already consumed (beyond the replay window): never write twice

      const group = pulseDef ? randomUUID() : null
      const row = await tx.healthMeasurement.create({ data: {
        publicId, subjectUserId: subjectId, metric: c.metric, variant: c.variant, value: c.value, value2: c.value2, unit: c.unit, measuredAt: c.measuredAt, source: 'manual',
        quality: c.quality, verification: 'unverified', readingGroupId: group, context: c.context, note: c.note, idempotencyKey, createdBy: actorId, metadata: {},
      } })
      const changes = [{ def, at: attributionTime(def.valueKind, c.measuredAt, null) }]
      if (pulseDef && group) {
        await tx.healthMeasurement.create({ data: {
          subjectUserId: subjectId, metric: 'heart_rate', variant: '', value: body.pulse as number, unit: pulseDef.unit, measuredAt: c.measuredAt, source: 'manual', quality: 'fair',
          verification: 'unverified', readingGroupId: group, idempotencyKey: `${idempotencyKey}#pulse`, createdBy: actorId, metadata: { companionOf: 'blood_pressure' },
        } })
        changes.push({ def: pulseDef, at: c.measuredAt })
      }
      await this.rollups.afterWrite(tx, subjectId, changes)
      await this.audited(tx, 'health.measurement.created', actorId, subjectId, row.publicId, ctx, { metric: c.metric, source: 'manual', withPulse: pulseDef !== null })
      return this.one(tx, row.publicId, actorId)
    }
  }

  private async one(tx: Tx, publicId: string, viewerId: string): Promise<MeasurementView> {
    const [r] = await tx.$queryRaw<Row[]>`SELECT ${COLS} FROM health_measurements m WHERE m.public_id = ${publicId}::uuid AND m.deleted_at IS NULL`
    if (!r) throw notFound()
    return toView(r, viewerId)
  }

  /**
   * Reads one's own or a relative's measurement list. The policy runs first; the query is constrained to the
   * authorized subject (a measurement id from another subject can never be reached through this route).
   */
  async list(actorId: string, subjectId: string, q: MeasurementListQuery, ctx: RequestContext): Promise<{ items: MeasurementView[]; page: { nextCursor: string | null } }> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'measurement' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const curAt = cur ? new Date(cur.sort) : null
      if (cur && (Number.isNaN((curAt as Date).getTime()) || !/^\d{1,18}$/.test(cur.id))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
      if (q.from && q.to && new Date(q.from) > new Date(q.to)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'from', message: 'from must not be after to' }] })
      const rows = await tx.$queryRaw<Row[]>`
        SELECT ${COLS} FROM health_measurements m
        WHERE m.subject_user_id = ${subjectId}::uuid AND m.deleted_at IS NULL
          ${q.metric ? Prisma.sql`AND m.metric = ${q.metric}` : Prisma.empty}
          ${q.source ? Prisma.sql`AND m.source = ${q.source}` : Prisma.empty}
          ${q.from ? Prisma.sql`AND m.measured_at >= ${new Date(q.from)}` : Prisma.empty}
          ${q.to ? Prisma.sql`AND m.measured_at <= ${new Date(q.to)}` : Prisma.empty}
          ${cur && curAt ? Prisma.sql`AND (m.measured_at, m.id) < (${curAt}, ${BigInt(cur.id)})` : Prisma.empty}
        ORDER BY m.measured_at DESC, m.id DESC
        LIMIT ${q.limit + 1}`
      const more = rows.length > q.limit
      const page = more ? rows.slice(0, q.limit) : rows
      await this.policy.auditRead({ ...req, resourceId: undefined }, decision, ctx, tx)
      const last = page[page.length - 1]
      return { items: page.map((r) => toView(r, actorId)), page: { nextCursor: more && last ? encodeCursor({ sort: last.measured_at.toISOString(), id: last.id.toString() }) : null } }
    })
  }

  private async lastRevision(tx: Tx, publicId: string): Promise<number> {
    const rows = await tx.$queryRaw<{ n: number }[]>`SELECT COALESCE(max(revision_no), 0)::int AS n FROM measurement_revisions WHERE measurement_public_id = ${publicId}::uuid`
    return rows[0]?.n ?? 0
  }

  private snapshot(r: Row, pulse: number | null) {
    return { metric: r.metric, value: r.value, value2: r.value2, measuredAt: r.measured_at.toISOString(), context: r.context, note: r.note, pulse }
  }

  private async lockAndLoad(tx: Tx, publicId: string): Promise<Row | null> {
    // Row lock first: concurrent PATCH/DELETE of one measurement are serialized, and the read after the
    // lock (READ COMMITTED) sees whatever the winner committed.
    await tx.$queryRaw`SELECT id FROM health_measurements WHERE public_id = ${publicId}::uuid AND deleted_at IS NULL FOR UPDATE`
    const [r] = await tx.$queryRaw<Row[]>`SELECT ${COLS} FROM health_measurements m WHERE m.public_id = ${publicId}::uuid AND m.deleted_at IS NULL`
    return r ?? null
  }

  /** Authorization for `/measurements/{id}`: unknown id, other people's data and unrelated users are indistinguishable (404). */
  private async resolveOwned(tx: Tx, actorId: string, publicId: string, ctx: RequestContext): Promise<Row> {
    const r = await this.lockAndLoad(tx, publicId)
    if (!r) throw notFound()
    if (r.subject_user_id !== actorId) {
      await this.authorizeWrite(actorId, r.subject_user_id, publicId, ctx, tx) // always throws (404 unrelated / 403 relative): no grantee writes
      throw notFound()
    }
    await this.authorizeWrite(actorId, actorId, publicId, ctx, tx) // account must be active
    if (r.source !== 'manual' || r.metadata?.companionOf) throw new AppError('NOT_EDITABLE')
    return r
  }

  async patchManual(actorId: string, publicId: string, body: ManualMeasurementPatchBody, ctx: RequestContext): Promise<MeasurementView> {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.resolveOwned(tx, actorId, publicId, ctx)
      const def = await this.catalog.get(r.metric)
      const now = this.clock.now()
      const measuredAt = body.measuredAt ? new Date(body.measuredAt) : r.measured_at
      const value = body.value ?? r.value
      const value2 = def.hasValue2 ? (body.value2 ?? r.value2 ?? undefined) : body.value2
      const context = body.context ?? (r.context ?? undefined)
      const note = body.note === undefined ? r.note : body.note
      const v = validateRecord(def, { value, value2, measuredAt, context: def.variantKind === 'context' ? context : undefined, note: note ?? undefined }, { now, source: 'manual', channel: 'manual' })
      if (!v.ok) throw rejectionError(v.code, body.value2 !== undefined ? 'value2' : 'value')
      const c = v.candidate
      let pulseDef: MetricDef | null = null
      if (body.pulse !== undefined) {
        if (def.code !== 'blood_pressure') throw rejectionError('VARIANT_NOT_ALLOWED', 'pulse')
        pulseDef = await this.catalog.get('heart_rate')
        const pv = validateRecord(pulseDef, { value: body.pulse, measuredAt }, { now, source: 'manual', channel: 'manual' })
        if (!pv.ok) throw rejectionError(pv.code, 'pulse')
      }

      const n = await this.lastRevision(tx, publicId)
      await tx.measurementRevision.create({ data: { measurementPublicId: publicId, subjectUserId: actorId, revisionNo: n + 1, changeType: 'update', previous: this.snapshot(r, r.pulse), reason: body.reason ?? null, changedBy: actorId } })

      const touched: { def: MetricDef; at: Date }[] = [{ def, at: attributionTime(def.valueKind, r.measured_at, r.measured_until) }, { def, at: attributionTime(def.valueKind, measuredAt, null) }]
      // measured_at is the partition key: Postgres moves the row to the right partition if the month changes.
      await tx.$executeRaw`UPDATE health_measurements SET value = ${c.value}, value2 = ${c.value2}, measured_at = ${measuredAt}, context = ${c.context}, variant = ${c.variant}, note = ${c.note}, updated_at = ${now}
        WHERE public_id = ${publicId}::uuid AND measured_at = ${r.measured_at}`
      if (r.reading_group_id) {
        const hr = await this.catalog.get('heart_rate')
        const sib = await tx.$queryRaw<{ id: bigint; measured_at: Date }[]>`SELECT id, measured_at FROM health_measurements WHERE reading_group_id = ${r.reading_group_id}::uuid AND metric = 'heart_rate' AND deleted_at IS NULL FOR UPDATE`
        if (sib[0]) {
          touched.push({ def: hr, at: sib[0].measured_at }, { def: hr, at: measuredAt })
          await tx.$executeRaw`UPDATE health_measurements SET value = COALESCE(${body.pulse ?? null}::numeric, value), measured_at = ${measuredAt}, updated_at = ${now} WHERE id = ${sib[0].id} AND measured_at = ${sib[0].measured_at}`
        } else if (pulseDef) {
          await tx.healthMeasurement.create({ data: { subjectUserId: actorId, metric: 'heart_rate', variant: '', value: body.pulse as number, unit: pulseDef.unit, measuredAt, source: 'manual', quality: 'fair', verification: 'unverified', readingGroupId: r.reading_group_id, idempotencyKey: `${publicId}#pulse-${n + 1}`, createdBy: actorId, metadata: { companionOf: 'blood_pressure' } } })
          touched.push({ def: pulseDef, at: measuredAt })
        }
      } else if (pulseDef) {
        const g = randomUUID()
        await tx.$executeRaw`UPDATE health_measurements SET reading_group_id = ${g}::uuid WHERE public_id = ${publicId}::uuid AND measured_at = ${measuredAt}`
        await tx.healthMeasurement.create({ data: { subjectUserId: actorId, metric: 'heart_rate', variant: '', value: body.pulse as number, unit: pulseDef.unit, measuredAt, source: 'manual', quality: 'fair', verification: 'unverified', readingGroupId: g, idempotencyKey: `${publicId}#pulse-${n + 1}`, createdBy: actorId, metadata: { companionOf: 'blood_pressure' } } })
        touched.push({ def: pulseDef, at: measuredAt })
      }
      await this.rollups.afterWrite(tx, actorId, touched)
      await this.audited(tx, 'health.measurement.updated', actorId, actorId, publicId, ctx, { metric: r.metric, fields: Object.keys(body).filter((k) => k !== 'reason').sort().join(',') })
      return this.one(tx, publicId, actorId)
    })
  }

  /** Soft delete: the row stays (evidence), disappears from every read, and rollups are recomputed without it. */
  async deleteManual(actorId: string, publicId: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction((tx) => this.deleteManualIn(tx, actorId, publicId, ctx))
  }

  async deleteManualIn(tx: Tx, actorId: string, publicId: string, ctx: RequestContext): Promise<void> {
    {
      const r = await this.resolveOwned(tx, actorId, publicId, ctx)
      const def = await this.catalog.get(r.metric)
      const now = this.clock.now()
      const n = await this.lastRevision(tx, publicId)
      await tx.measurementRevision.create({ data: { measurementPublicId: publicId, subjectUserId: actorId, revisionNo: n + 1, changeType: 'delete', previous: this.snapshot(r, r.pulse), changedBy: actorId } })
      await tx.$executeRaw`UPDATE health_measurements SET deleted_at = ${now}, updated_at = ${now} WHERE public_id = ${publicId}::uuid AND measured_at = ${r.measured_at}`
      const touched: { def: MetricDef; at: Date }[] = [{ def, at: attributionTime(def.valueKind, r.measured_at, r.measured_until) }]
      if (r.reading_group_id) {
        const hr = await this.catalog.get('heart_rate')
        const sib = await tx.$queryRaw<{ measured_at: Date }[]>`UPDATE health_measurements SET deleted_at = ${now}, updated_at = ${now}
          WHERE reading_group_id = ${r.reading_group_id}::uuid AND metric = 'heart_rate' AND deleted_at IS NULL AND metadata ->> 'companionOf' = 'blood_pressure' RETURNING measured_at`
        for (const s of sib) touched.push({ def: hr, at: s.measured_at })
      }
      await this.rollups.afterWrite(tx, actorId, touched)
      await this.audited(tx, 'health.measurement.deleted', actorId, actorId, publicId, ctx, { metric: r.metric })
    }
  }
}
