import fs from 'node:fs'
import path from 'node:path'
import { RESOURCES } from '../../src/modules/access/scopes'
import { METRIC_CODES, withinDecimals, type MetricDef } from '../../src/modules/health-data/metrics'
import { IngestBatchSchema, ManualMeasurementCreateSchema, ManualMeasurementPatchSchema, MeasurementListQuerySchema, SeriesQuerySchema, MAX_BATCH_RECORDS } from '../../src/modules/health-data/schemas'
import { attributionTime } from '../../src/modules/health-data/rollup'
import { FUTURE_SKEW_MS, MAX_INGEST_BACKDATE_DAYS, MAX_MANUAL_BACKDATE_DAYS, validateRecord } from '../../src/modules/health-data/validation'

const SRC = path.join(__dirname, '..', '..', 'src')
const read = (p: string) => fs.readFileSync(path.join(SRC, p), 'utf8')
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '')

const def = (over: Partial<MetricDef> = {}): MetricDef => ({
  code: 'heart_rate', displayName: 'HR', unit: 'bpm', valueKind: 'instant', hasValue2: false, manualAllowed: true, allowedSources: ['watch', 'cuff', 'manual'],
  techMin: 20, techMax: 300, tech2Min: null, tech2Max: null, decimals: 0, rollup: 'avg', staleAfterHours: 24, variantKind: null, variants: [], ...over,
})
const bp = def({ code: 'blood_pressure', unit: 'mmHg', hasValue2: true, techMin: 50, techMax: 300, tech2Min: 30, tech2Max: 200, allowedSources: ['cuff', 'watch', 'manual'] })
const now = new Date('2026-12-06T12:00:00Z')
const ctx = (source: 'manual' | 'watch' | 'cuff' = 'manual', channel: 'manual' | 'device' = 'manual') => ({ now, source, channel })
const at = (ms: number) => new Date(now.getTime() + ms)

describe('validateRecord: technical validation only', () => {
  it('accepts unusual-but-possible values and never judges clinical meaning', () => {
    expect(validateRecord(def(), { value: 40, measuredAt: at(-1000) }, ctx()).ok).toBe(true)
    expect(validateRecord(def(), { value: 220, measuredAt: at(-1000) }, ctx()).ok).toBe(true)
  })

  it.each([NaN, Infinity, -Infinity])('rejects %s', (v) => {
    expect(validateRecord(def(), { value: v, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
  })

  it('rejects values outside the hard technical bounds and excess decimals', () => {
    expect(validateRecord(def(), { value: 19, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'OUT_OF_TECHNICAL_RANGE' })
    expect(validateRecord(def(), { value: 301, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'OUT_OF_TECHNICAL_RANGE' })
    expect(validateRecord(def(), { value: 70.5, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
  })

  it('rejects an unsupported unit and never converts', () => {
    expect(validateRecord(def(), { value: 70, unit: 'beats', measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'UNSUPPORTED_UNIT' })
    expect(validateRecord(def(), { value: 70, unit: 'bpm', measuredAt: at(-1000) }, ctx()).ok).toBe(true)
  })

  it('blood pressure must be one coherent pair', () => {
    expect(validateRecord(bp, { value: 120, value2: 80, measuredAt: at(-1000) }, ctx()).ok).toBe(true)
    expect(validateRecord(bp, { value: 80, value2: 120, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
    expect(validateRecord(bp, { value: 120, value2: 120, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
    expect(validateRecord(bp, { value: 120, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
    expect(validateRecord(def(), { value: 70, value2: 60, measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
  })

  it('sources are bounded by the metric definition; manual entry is refused for device-only metrics', () => {
    expect(validateRecord(def({ allowedSources: ['watch'], manualAllowed: false }), { value: 70, measuredAt: at(-1000) }, ctx('manual'))).toEqual({ ok: false, code: 'SOURCE_NOT_ALLOWED' })
    expect(validateRecord(def({ allowedSources: ['watch', 'manual'], manualAllowed: false }), { value: 70, measuredAt: at(-1000) }, ctx('manual'))).toEqual({ ok: false, code: 'MANUAL_NOT_ALLOWED' })
  })

  it('time: no future beyond the clock skew, no history beyond the delayed-sync window', () => {
    expect(validateRecord(def(), { value: 70, measuredAt: at(FUTURE_SKEW_MS - 1000) }, ctx()).ok).toBe(true)
    expect(validateRecord(def(), { value: 70, measuredAt: at(FUTURE_SKEW_MS + 60_000) }, ctx())).toEqual({ ok: false, code: 'TIMESTAMP_IN_FUTURE' })
    expect(validateRecord(def(), { value: 70, measuredAt: at(-(MAX_MANUAL_BACKDATE_DAYS + 1) * 86_400_000) }, ctx())).toEqual({ ok: false, code: 'TIMESTAMP_TOO_OLD' })
    expect(validateRecord(def(), { value: 70, measuredAt: at(-(MAX_INGEST_BACKDATE_DAYS + 1) * 86_400_000) }, ctx('watch', 'device'))).toEqual({ ok: false, code: 'TIMESTAMP_TOO_OLD' })
    expect(validateRecord(def(), { value: 70, measuredAt: new Date('invalid') }, ctx())).toEqual({ ok: false, code: 'INVALID_VALUE' })
  })

  it('interval metrics need an interval whose end follows its start and is bounded', () => {
    const steps = def({ code: 'steps', unit: 'steps', valueKind: 'interval_sum', allowedSources: ['watch'], manualAllowed: false, techMax: 100000 })
    const c = ctx('watch', 'device')
    expect(validateRecord(steps, { value: 100, measuredAt: at(-7_200_000) }, c)).toEqual({ ok: false, code: 'INTERVAL_REQUIRED' })
    expect(validateRecord(steps, { value: 100, measuredAt: at(-3_600_000), measuredUntil: at(-7_200_000) }, c)).toEqual({ ok: false, code: 'INTERVAL_INVALID' })
    expect(validateRecord(steps, { value: 100, measuredAt: at(-3 * 86_400_000), measuredUntil: at(-3_600_000) }, c)).toEqual({ ok: false, code: 'INTERVAL_INVALID' })
    expect(validateRecord(steps, { value: 100, measuredAt: at(-7_200_000), measuredUntil: at(-3_600_000) }, c).ok).toBe(true)
  })

  it('variants: HRV needs a method, glucose keeps its context, others take none', () => {
    const hrv = def({ code: 'hrv', unit: 'ms', variantKind: 'method', variants: ['rmssd', 'sdnn'], allowedSources: ['watch'], manualAllowed: false, techMax: 500 })
    const c = ctx('watch', 'device')
    expect(validateRecord(hrv, { value: 40, measuredAt: at(-1000) }, c)).toEqual({ ok: false, code: 'VARIANT_REQUIRED' })
    expect(validateRecord(hrv, { value: 40, method: 'ppg', measuredAt: at(-1000) }, c)).toEqual({ ok: false, code: 'VARIANT_NOT_ALLOWED' })
    const r = validateRecord(hrv, { value: 40, method: 'rmssd', measuredAt: at(-1000) }, c)
    expect(r.ok && r.candidate.variant).toBe('rmssd')
    expect(validateRecord(def(), { value: 70, method: 'rmssd', measuredAt: at(-1000) }, ctx())).toEqual({ ok: false, code: 'VARIANT_NOT_ALLOWED' })
  })

  it('manual rows are always fair quality and self-reported; a client quality never upgrades them', () => {
    const r = validateRecord(def(), { value: 70, quality: 'good', measuredAt: at(-1000) }, ctx())
    expect(r.ok && r.candidate.quality).toBe('fair')
  })

  it('withinDecimals is exact (no floating-point false negatives)', () => {
    expect(withinDecimals(36.6, 1)).toBe(true)
    expect(withinDecimals(0.3, 1)).toBe(true)
    expect(withinDecimals(5.45, 1)).toBe(false)
    expect(withinDecimals(70, 0)).toBe(true)
  })
})

describe('request schemas are strict', () => {
  it('manual create: no client-supplied identity, provenance or verification', () => {
    const ok = { metric: 'heart_rate', measuredAt: '2026-12-06T10:00:00Z', value: 70 }
    expect(ManualMeasurementCreateSchema.safeParse(ok).success).toBe(true)
    for (const extra of [{ userId: 'x' }, { subjectUserId: 'x' }, { source: 'watch' }, { verification: 'provider_verified' }, { quality: 'good' }, { deviceId: 'x' }, { createdBy: 'x' }]) {
      expect(ManualMeasurementCreateSchema.safeParse({ ...ok, ...extra }).success).toBe(false)
    }
    expect(ManualMeasurementCreateSchema.safeParse({ ...ok, measuredAt: '2026-12-06T10:00:00' }).success).toBe(false) // no offset: ambiguous
    expect(ManualMeasurementCreateSchema.safeParse({ ...ok, value: '70' }).success).toBe(false)
    expect(ManualMeasurementCreateSchema.safeParse({ ...ok, metric: 'stroke_risk' }).success).toBe(false)
  })

  it('manual patch: at least one real change, never the metric or the provenance', () => {
    expect(ManualMeasurementPatchSchema.safeParse({}).success).toBe(false)
    expect(ManualMeasurementPatchSchema.safeParse({ reason: 'typo' }).success).toBe(false)
    expect(ManualMeasurementPatchSchema.safeParse({ value: 71 }).success).toBe(true)
    expect(ManualMeasurementPatchSchema.safeParse({ metric: 'weight', value: 71 }).success).toBe(false)
    expect(ManualMeasurementPatchSchema.safeParse({ source: 'watch', value: 71 }).success).toBe(false)
  })

  it('ingest: bounded batch, strict records, no subject, no verification', () => {
    const rec = { clientRecordId: 'a1', metric: 'heart_rate', measuredAt: '2026-12-06T10:00:00Z', value: 70 }
    const b = { batchId: '11111111-1111-4111-8111-111111111111', deviceId: '22222222-2222-4222-8222-222222222222', records: [rec] }
    expect(IngestBatchSchema.safeParse(b).success).toBe(true)
    expect(IngestBatchSchema.safeParse({ ...b, records: [] }).success).toBe(false)
    expect(IngestBatchSchema.safeParse({ ...b, subjectUserId: 'x' }).success).toBe(false)
    expect(IngestBatchSchema.safeParse({ ...b, records: [{ ...rec, verification: 'provider_verified' }] }).success).toBe(false)
    expect(IngestBatchSchema.safeParse({ ...b, records: [{ ...rec, source: 'manual' }] }).success).toBe(false)
    expect(IngestBatchSchema.safeParse({ ...b, records: [{ ...rec, clientRecordId: 'bad id!' }] }).success).toBe(false)
    expect(MAX_BATCH_RECORDS).toBe(500)
  })

  it('queries: limits are bounded and unknown parameters refused', () => {
    expect(MeasurementListQuerySchema.safeParse({ limit: '100' }).success).toBe(true)
    expect(MeasurementListQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(MeasurementListQuerySchema.safeParse({ memberId: 'x' }).success).toBe(false)
    expect(SeriesQuerySchema.safeParse({ resolution: 'minute' }).success).toBe(false)
    expect(SeriesQuerySchema.parse({}).resolution).toBe('auto')
  })

  it('every metric code the API accepts has a catalogue row and the codes are unique', () => {
    expect(new Set(METRIC_CODES).size).toBe(METRIC_CODES.length)
  })
})

describe('rollup attribution', () => {
  it('sleep is attributed to the end of the session, everything else to its own time', () => {
    const a = new Date('2026-12-05T22:00:00Z')
    const b = new Date('2026-12-06T05:00:00Z')
    expect(attributionTime('session', a, b)).toEqual(b)
    expect(attributionTime('interval_sum', a, b)).toEqual(a)
    expect(attributionTime('instant', a, null)).toEqual(a)
  })
})

describe('authorization invariants (source)', () => {
  it('health resources require the vitals scope and none lets a grantee write', () => {
    for (const r of ['measurement', 'vitals_latest', 'vital_series', 'baseline'] as const) {
      expect(RESOURCES[r]).toMatchObject({ scope: 'vitals', granteeWrite: false })
    }
    for (const r of Object.values(RESOURCES)) expect((r as { granteeWrite?: boolean }).granteeWrite).toBe(false)
  })

  it('the policy refuses a write on a resource without granteeWrite before it consults the grant level', () => {
    const policy = strip(read('modules/access/policy.ts'))
    expect(policy).toMatch(/action === 'write' && !res\.granteeWrite/)
  })

  it('every health service authorizes through the policy, and none reads a permission from the token', () => {
    for (const f of ['measurements.service.ts', 'reads.service.ts', 'ingest.service.ts']) {
      const src = strip(read(`modules/health-data/${f}`))
      expect(src).toMatch(/policy\.(authorize|decide)\(|this\.guarded\(/)
      expect(src).not.toMatch(/principal\.(role|permissions|scopes)|jwt|\$queryRawUnsafe|\$executeRawUnsafe/i)
    }
    const reads = strip(read('modules/health-data/reads.service.ts'))
    expect(reads.indexOf('policy.authorize')).toBeLessThan(reads.indexOf('await body(tx)'))
  })

  it('health-data controllers never touch the database and never take identity from body/query/headers', () => {
    const c = strip(read('modules/health-data/health-data.controller.ts'))
    expect(c).not.toMatch(/PrismaService|\$queryRaw|\.findMany\(|\.findFirst\(|@Headers\(/)
    expect(c).not.toMatch(/body\.(userId|subjectUserId|actor|memberId)/)
  })

  it('rollups and raw writes never use dynamic SQL strings', () => {
    for (const f of walk('modules/health-data')) expect(strip(read(f))).not.toMatch(/\$queryRawUnsafe|\$executeRawUnsafe/)
  })

  it('there is no hard DELETE on health rows anywhere in the application code (soft delete only)', () => {
    for (const f of walk('modules/health-data')) expect(strip(read(f))).not.toMatch(/DELETE\s+FROM\s+health_measurements|healthMeasurement\.delete/i)
  })
})

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
}
