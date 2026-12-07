import { Inject, Injectable } from '@nestjs/common'
import { z } from 'zod'
import { AuditService } from '../../common/audit/audit.service'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { METRIC_CODES, ReadsService } from '../health-data'

export const INSIGHT_DISCLAIMER = 'Thông tin tham khảo từ dữ liệu của bạn, không phải chẩn đoán và không thay thế tư vấn y tế.'

export interface InsightView {
  memberId: string
  status: 'available' | 'insufficient_data' | 'consent_required' | 'not_available'
  text: string | null
  generatedAt: string | null
  basedOn: { metric: string; from: string; to: string }[]
  generator: { kind: 'template'; version: string } | null
  disclaimer: string
}

/** A template's rule. The threshold is a PARAMETER approved by a clinical owner; nothing here has a default for it. */
const RuleSchema = z.object({ metric: z.enum(METRIC_CODES), windowDays: z.number().int().min(1).max(30), minDays: z.number().int().min(1).max(30), deltaThreshold: z.number().positive().max(1_000_000) }).strict()

interface TRow { id: string; code: string; version: number; rule: unknown; text_template: string }
const DAY = 86_400_000

/**
 * Versioned, clinically approved insight templates (AI_INTEGRATION_ARCHITECTURE §5.1). With no APPROVED template — the state of every real
 * deployment until a clinical owner approves one — the answer is `not_available` and the UI hides the card. Text is only ever the approved
 * template filled with the subject's own numbers; no model writes it, no diagnosis, no probability.
 */
@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly consent: ConsentService, private readonly reads: ReadsService,
    private readonly audit: AuditService, private readonly clock: Clock, @Inject(ENV) private readonly env: Env,
  ) {}

  async latest(actorId: string, subjectId: string, ctx: RequestContext): Promise<InsightView> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId, subjectId, action: 'read', resourceType: 'insight' } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      await this.policy.authorize({ ...req, resourceType: 'vitals_latest' }, ctx, tx) // the numbers behind an insight are vitals
      await this.policy.auditRead(req, decision, ctx, tx)
      const base = { memberId: subjectId, text: null, generatedAt: null, basedOn: [], generator: null, disclaimer: INSIGHT_DISCLAIMER }
      if (!(await this.consent.hasCurrent(subjectId, 'ai_analysis', tx))) return { ...base, status: 'consent_required' }
      const now = this.clock.now()
      const templates = await tx.$queryRaw<TRow[]>`
        SELECT id::text, code, version, rule, text_template FROM insight_templates
        WHERE content_status = 'approved' AND (source = 'puso_entered' OR ${this.env.CATALOG_FIXTURE_MODE})
          AND version = (SELECT max(t2.version) FROM insight_templates t2 WHERE t2.code = insight_templates.code AND t2.content_status = 'approved')
        ORDER BY code`
      if (templates.length === 0) return { ...base, status: 'not_available' } // no approved threshold exists: say so, invent nothing
      let short = false
      for (const t of templates) {
        const rule = RuleSchema.safeParse(t.rule)
        if (!rule.success) continue // a malformed approved rule is skipped, never guessed at
        const r = rule.data
        const from = new Date(now.getTime() - r.windowDays * DAY)
        const [agg] = await tx.$queryRaw<{ avg: number | null; days: number }[]>`
          SELECT avg(value)::float8 AS avg, count(DISTINCT measured_at::date)::int AS days FROM health_measurements
          WHERE subject_user_id = ${subjectId}::uuid AND deleted_at IS NULL AND metric = ${r.metric} AND quality IN ('good', 'fair') AND measured_at >= ${from} AND measured_at <= ${now}`
        if (!agg || agg.avg === null || agg.days < r.minDays) { short = true; continue }
        const baseline = (await this.reads.computeBaselines(tx, subjectId, [r.metric])).find((b) => b.baseline !== null)
        if (!baseline?.baseline) { short = true; continue } // no personal baseline (or its minimum is not configured) ⇒ nothing to compare with
        const delta = agg.avg - baseline.baseline.center
        if (delta < r.deltaThreshold) continue
        const fill = (s: string) => s.replace(/\{\{metric\}\}/g, r.metric).replace(/\{\{average\}\}/g, String(Math.round(agg.avg as number * 10) / 10)).replace(/\{\{baseline\}\}/g, String(baseline.baseline?.center)).replace(/\{\{delta\}\}/g, String(Math.round(delta * 10) / 10)).replace(/\{\{days\}\}/g, String(r.windowDays))
        return { memberId: subjectId, status: 'available', text: fill(t.text_template), generatedAt: now.toISOString(), basedOn: [{ metric: r.metric, from: from.toISOString(), to: now.toISOString() }], generator: { kind: 'template', version: `${t.code}@${t.version}` }, disclaimer: INSIGHT_DISCLAIMER }
      }
      return { ...base, status: short ? 'insufficient_data' : 'not_available' } // enough data and nothing above the approved threshold ⇒ no insight to show
    })
  }
}
