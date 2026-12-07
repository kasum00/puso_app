import { Injectable } from '@nestjs/common'
import { Clock } from '../../common/time/clock'
import type { RequestContext } from '../auth'
import { METRIC_CODES, ReadsService } from '../health-data'

export interface AiContext {
  /** JSON given to the model as DATA. */
  text: string
  /** Provenance lines shown to the user ("metric@measuredAt (source)"). */
  sources: string[]
  /** How many measurements it holds (0 ⇒ the assistant must say it has no data). */
  items: number
}

/**
 * Builds the MINIMAL context for one answer: the latest value per metric (with source, quality, staleness) and which metrics are MISSING.
 * No name, phone, address, email, ids, uploaded files, medications, appointments or other people. It is built per message, through the
 * SAME authorization path as a normal read (`ReadsService.latest` → AccessPolicy `vitals` scope, audited when it is somebody else's data),
 * so a revoked grant stops the very next message.
 */
@Injectable()
export class ContextBuilder {
  constructor(private readonly reads: ReadsService, private readonly clock: Clock) {}

  async build(actorId: string, subjectId: string, ctx: RequestContext): Promise<AiContext> {
    const latest = await this.reads.latest(actorId, subjectId, undefined, ctx)
    const now = this.clock.now()
    const vitals = latest.items.map((v) => ({
      metric: v.metric, variant: v.variant, value: v.value, value2: v.value2, unit: v.unit, measuredAt: v.measuredAt, source: v.source, quality: v.quality, verification: v.verification, stale: v.stale,
    }))
    const present = new Set(latest.items.map((v) => v.metric))
    const missing = METRIC_CODES.filter((m) => !present.has(m))
    const text = JSON.stringify({
      asOf: now.toISOString(),
      whose: actorId === subjectId ? 'the person asking' : 'a family member who shares data with the person asking',
      lastSyncAt: latest.lastSyncAt,
      vitals,
      metricsWithNoData: missing,
      note: vitals.length === 0 ? 'No measurements are available. Say so; do not guess values.' : 'Values marked stale are old. Say so when you use them.',
    })
    return { text, sources: latest.items.map((v) => `${v.metric}@${v.measuredAt} (${v.source})`), items: latest.items.length }
  }
}

