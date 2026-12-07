import { createHash } from 'node:crypto'
import { Inject, Injectable, Logger } from '@nestjs/common'
import { z } from 'zod'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { METRIC_CODES } from '../health-data'
import { RISK_ENGINE, RiskEngineError, type AssessResponse, type RiskEngine } from './risk.engine'

export const RISK_DISCLAIMER = 'Đây là thông tin tham khảo, không phải chẩn đoán và không thay thế tư vấn của bác sĩ.'
const DAY = 86_400_000

export interface RiskFactor { code: string; label: string; kind: 'risk' | 'protective' | 'unknown' }
export interface RiskView {
  memberId: string
  status: 'available' | 'not_available' | 'insufficient_data' | 'withheld_low_confidence' | 'consent_required'
  category: 'low' | 'moderate' | 'elevated' | null
  modelVersion: string | null
  computedAt: string | null
  dataCompleteness: number | null
  confidence: 'low' | 'medium' | 'high' | null
  missingData: string[]
  factors: RiskFactor[]
  disclaimer: string
}

/** Which structured features a model needs, set by its clinical owner in the registry; nothing here has a default. */
const InputSpecSchema = z.object({ windowDays: z.number().int().min(1).max(90), features: z.array(z.enum(METRIC_CODES)).min(1).max(10) }).strict()

interface MRow { id: string; code: string; version: string; validation_status: string; min_data_completeness: string; input_spec: unknown; source: string }
interface ARow { model_code: string; model_version: string; status: string; category: 'low' | 'moderate' | 'elevated' | null; confidence: 'low' | 'medium' | 'high' | null; data_completeness: string; factors: unknown; computed_at: Date }

type Prep = { view: RiskView } | { view?: undefined; model: MRow; windowDays: number; features: Record<string, { date: string; mean: number }[]>; featureHash: string; overall: number; from: Date; now: Date }

const empty = (memberId: string, status: RiskView['status']): RiskView => ({ memberId, status, category: null, modelVersion: null, computedAt: null, dataCompleteness: null, confidence: null, missingData: [], factors: [], disclaimer: RISK_DISCLAIMER })

/**
 * Risk assessment (AI_INTEGRATION_ARCHITECTURE §3–§4). The truthful default is `not_available`: no approved model version ⇒ no engine call, no number.
 * Order: authorize (404/403) → audit → consent (`consent_required`) → approved model (else `not_available`) → engine configured (else `not_available`)
 * → completeness vs the MODEL's `min_data_completeness` (else `insufficient_data`) → engine call → validated response → append (the DB trigger refuses a
 * result from a model that is not approved) → view. A development / synthetic model can never reach `available` in production.
 */
@Injectable()
export class RiskService {
  private readonly log = new Logger(RiskService.name)
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly consent: ConsentService, private readonly audit: AuditService,
    private readonly clock: Clock, @Inject(ENV) private readonly env: Env, @Inject(RISK_ENGINE) private readonly engine: RiskEngine,
  ) {}

  private async gate(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], actorId: string, subjectId: string, ctx: RequestContext): Promise<void> {
    const req = { actorId, subjectId, action: 'read', resourceType: 'risk_assessment' } as const
    const decision = await this.policy.authorize(req, ctx, tx)
    await this.policy.authorize({ ...req, resourceType: 'vitals_latest' }, ctx, tx) // the features are vitals
    await this.policy.auditRead(req, decision, ctx, tx)
  }

  async latest(actorId: string, subjectId: string, ctx: RequestContext): Promise<RiskView> {
    const prep: Prep = await this.prisma.$transaction(async (tx): Promise<Prep> => {
      await this.gate(tx, actorId, subjectId, ctx)
      if (!(await this.consent.hasCurrent(subjectId, 'ai_analysis', tx))) return { view: empty(subjectId, 'consent_required') }
      if (!this.engine.configured) return { view: empty(subjectId, 'not_available') }
      const [m] = await tx.$queryRaw<MRow[]>`
        SELECT id::text, code, version, validation_status, min_data_completeness::text, input_spec, source FROM risk_model_versions
        WHERE validation_status = 'approved' AND (source = 'puso_entered' OR ${this.env.CATALOG_FIXTURE_MODE}) ORDER BY approved_at DESC, id LIMIT 1`
      if (!m) return { view: empty(subjectId, 'not_available') } // no approved model: say so, invent nothing
      const spec = InputSpecSchema.safeParse(m.input_spec)
      if (!spec.success) return { view: empty(subjectId, 'not_available') } // a malformed approved spec is never guessed at
      const now = this.clock.now()
      const from = new Date(now.getTime() - spec.data.windowDays * DAY)
      const rows = await tx.$queryRaw<{ metric: string; day: string; mean: number }[]>`
        SELECT metric, to_char(measured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, avg(value)::float8 AS mean FROM health_measurements
        WHERE subject_user_id = ${subjectId}::uuid AND deleted_at IS NULL AND metric = ANY(${spec.data.features}::text[]) AND quality IN ('good', 'fair') AND measured_at >= ${from} AND measured_at <= ${now}
        GROUP BY metric, day ORDER BY metric, day`
      const features: Record<string, { date: string; mean: number }[]> = {}
      for (const f of spec.data.features) features[f] = []
      for (const r of rows) features[r.metric]?.push({ date: r.day, mean: Math.round(r.mean * 100) / 100 })
      // completeness = share of valid days per required feature (a gap is never interpolated); the overall figure is rounded DOWN
      const per = spec.data.features.map((f) => ({ f, c: Math.min(1, (features[f]?.length ?? 0) / spec.data.windowDays) }))
      const overall = Math.floor((per.reduce((a, p) => a + p.c, 0) / per.length) * 100) / 100
      const min = Number(m.min_data_completeness)
      if (overall < min) return { view: { ...empty(subjectId, 'insufficient_data'), dataCompleteness: overall, missingData: per.filter((p) => p.c < min).map((p) => p.f) } }
      const featureHash = createHash('sha256').update(JSON.stringify({ c: m.code, v: m.version, f: features })).digest('hex')
      // idempotent by (subject, feature_hash, model_version): the same inputs reuse the stored result
      const [hit] = await tx.$queryRaw<ARow[]>`
        SELECT mv.code AS model_code, mv.version AS model_version, a.status, a.category, a.confidence, a.data_completeness::text, a.factors, a.computed_at
        FROM risk_assessments a JOIN risk_model_versions mv ON mv.id = a.model_version_id
        WHERE a.subject_user_id = ${subjectId}::uuid AND a.model_version_id = ${m.id}::uuid AND a.input_refs ->> 'featureHash' = ${featureHash} ORDER BY a.computed_at DESC LIMIT 1`
      if (hit) return { view: this.toView(subjectId, hit) }
      return { model: m, windowDays: spec.data.windowDays, features, featureHash, overall, from, now }
    })
    if (prep.view) return prep.view

    // The engine call happens OUTSIDE the transaction (no connection held for up to 5 s) and carries structured features only.
    let res: AssessResponse
    try {
      res = await this.engine.assess({ model: { code: prep.model.code, version: prep.model.version }, windowDays: prep.windowDays, featureHash: prep.featureHash, features: prep.features })
    } catch (e) {
      this.log.warn(`risk engine failed: ${e instanceof RiskEngineError ? e.reason : 'unknown'}`) // reason only; never features
      throw new AppError('RISK_ENGINE_UNAVAILABLE', 'The risk engine is not available.', { retryAfter: 30 })
    }
    // The engine's answer must be about THIS approved model and must not be a development result unless this is a development fixture.
    const devOk = this.env.NODE_ENV !== 'production' && this.env.NODE_ENV !== 'staging' && prep.model.source === 'synthetic_fixture'
    const sameModel = res.model.code === prep.model.code && res.model.version === prep.model.version && res.model.validation_status === 'approved'
    const envOk = res.environment === 'production' || (res.environment === 'staging' && this.env.NODE_ENV !== 'production') || (res.environment === 'development' && devOk)
    if (!sameModel || !envOk || (this.env.NODE_ENV === 'production' && prep.model.source !== 'puso_entered')) {
      this.log.warn('risk engine answered for another model or environment: rejected')
      throw new AppError('RISK_ENGINE_UNAVAILABLE', 'The risk engine answered inconsistently.', { retryAfter: 30 })
    }
    if (res.status === 'insufficient_data') return { ...empty(subjectId, 'insufficient_data'), dataCompleteness: prep.overall, missingData: res.missing }

    const computedAt = this.clock.now()
    const factors = res.factors.map((f) => ({ code: f.code, label: f.label, kind: f.kind, evidenceRef: f.evidenceRef ?? null }))
    try {
      await this.prisma.$transaction(async (tx) => {
        // the subject's consent may have been withdrawn while the engine was thinking: re-check before anything is stored or returned
        if (!(await this.consent.hasCurrent(subjectId, 'ai_analysis', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'ai_analysis' })
        await tx.$executeRaw`
          INSERT INTO risk_assessments (subject_user_id, model_version_id, status, category, data_completeness, confidence, factors, input_window, input_refs, computed_at)
          VALUES (${subjectId}::uuid, ${prep.model.id}::uuid, ${res.status}, ${res.category}, ${prep.overall}, ${res.confidence}, ${JSON.stringify(factors)}::jsonb,
                  tstzrange(${prep.from}, ${prep.now}), ${JSON.stringify({ featureHash: prep.featureHash, metrics: Object.keys(prep.features) })}::jsonb, ${computedAt})`
      })
    } catch (e) {
      if (e instanceof AppError && e.code === 'CONSENT_REQUIRED') return empty(subjectId, 'consent_required')
      throw e
    }
    return this.toView(subjectId, { model_code: prep.model.code, model_version: prep.model.version, status: res.status === 'computed' ? 'computed' : res.status, category: res.category, confidence: res.confidence, data_completeness: String(prep.overall), factors, computed_at: computedAt })
  }

  /** Stored assessments, newest first. Without the subject's consent the history is not served (empty). */
  async history(actorId: string, subjectId: string, ctx: RequestContext): Promise<{ items: RiskView[] }> {
    return this.prisma.$transaction(async (tx) => {
      await this.gate(tx, actorId, subjectId, ctx)
      if (!(await this.consent.hasCurrent(subjectId, 'ai_analysis', tx))) return { items: [] }
      const rows = await tx.$queryRaw<ARow[]>`
        SELECT mv.code AS model_code, mv.version AS model_version, a.status, a.category, a.confidence, a.data_completeness::text, a.factors, a.computed_at
        FROM risk_assessments a JOIN risk_model_versions mv ON mv.id = a.model_version_id
        WHERE a.subject_user_id = ${subjectId}::uuid AND (mv.source = 'puso_entered' OR ${this.env.CATALOG_FIXTURE_MODE}) ORDER BY a.computed_at DESC LIMIT 50`
      return { items: rows.map((r) => this.toView(subjectId, r)) }
    })
  }

  private toView(memberId: string, r: { model_code: string; model_version: string; status: string; category: 'low' | 'moderate' | 'elevated' | null; confidence: 'low' | 'medium' | 'high' | null; data_completeness: string; factors: unknown; computed_at: Date }): RiskView {
    const list = Array.isArray(r.factors) ? (r.factors as { code: string; label: string; kind: RiskFactor['kind'] }[]) : []
    const computed = r.status === 'computed'
    return {
      memberId, status: computed ? 'available' : (r.status as RiskView['status']), category: computed ? r.category : null,
      modelVersion: `${r.model_code}@${r.model_version}`, computedAt: new Date(r.computed_at).toISOString(), dataCompleteness: Number(r.data_completeness), confidence: r.confidence,
      missingData: [], factors: list.map((f) => ({ code: f.code, label: f.label, kind: f.kind })), disclaimer: RISK_DISCLAIMER,
    }
  }
}
