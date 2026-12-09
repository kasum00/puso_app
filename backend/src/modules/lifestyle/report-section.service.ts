import { Injectable } from '@nestjs/common'
import { type Tx } from '../../infra/prisma/prisma.service'
import { LifestyleGoalsService } from './goals.service'
import { LifestyleService } from './lifestyle.service'
import { SENSITIVE_PILLARS, type Pillar } from './schemas'

export type LifestyleReportGroup = 'lifestyle' | 'lifestyle_sensitive'
export const REPORT_PILLARS: Record<LifestyleReportGroup, readonly Pillar[]> = { lifestyle: ['nutrition', 'activity', 'sleep'], lifestyle_sensitive: SENSITIVE_PILLARS }
const days = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

/**
 * The lifestyle part of a report (Phase 37, BD-104). The caller authorizes FIRST (`lifestyle_entry` for the group `lifestyle`,
 * `lifestyle_sensitive_entry` for `lifestyle_sensitive`) — this service never decides access. Figures come from the SAME `summarize()` as the
 * lifestyle screens and goals, so a report can never disagree with them; a pillar with nothing reported is `no_data` (not 0); goal progress is the
 * calculated figure of the CURRENT period and `confirmedByUser` is true only for a goal the person marked achieved themselves.
 */
@Injectable()
export class LifestyleReportService {
  constructor(private readonly lifestyle: LifestyleService, private readonly goals: LifestyleGoalsService) {}

  async section(tx: Tx, subjectId: string, group: LifestyleReportGroup, from: string, to: string): Promise<Record<string, unknown>> {
    const n = days(from, to)
    const pillars = REPORT_PILLARS[group]
    const out: Record<string, unknown>[] = []
    for (const pillar of pillars) {
      const s = await this.lifestyle.summarize(tx, subjectId, pillar, from, to, n)
      const { status, daysWithData, sources } = s
      const figures = { activity: s.activity, sleep: s.sleep, nutrition: s.nutrition, stress: s.stress, substances: s.substances, social: s.social }
      out.push({ pillar, status, daysWithData, daysInPeriod: n, sources, ...(status === 'available' ? { figures: Object.fromEntries(Object.entries(figures).filter(([, v]) => v !== null)) } : {}) })
    }
    const goals = (await this.goals.forPillars(tx, subjectId, pillars)).map((g) => ({
      pillar: g.pillar, measure: g.measure, direction: g.direction, target: g.target, period: g.period, periodStart: g.periodStart, periodEnd: g.periodEnd,
      status: g.status, confirmedByUser: g.status === 'achieved', progress: g.progress,
    }))
    return {
      available: out.some((p) => p.status === 'available'), source: 'self_report', pillars: out, goals,
      note: 'Figures are counts, sums and plain averages of what the person reported themselves; a pillar with nothing reported says so (it is not 0). No score, target or judgement is applied. Goal progress is calculated for the current period; "confirmedByUser" is true only when the person marked the goal achieved.',
    }
  }
}
