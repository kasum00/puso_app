import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../infra/prisma/prisma.service'

/** Canonical metric codes (OpenAPI `MetricCode`, HEALTH_DATA_ARCHITECTURE §1). */
export const METRIC_CODES = ['heart_rate', 'hrv', 'blood_pressure', 'spo2', 'sleep_duration', 'sleep_deep', 'steps', 'active_minutes', 'temperature', 'stress_index', 'weight', 'glucose'] as const
export type MetricCode = (typeof METRIC_CODES)[number]
export const isMetricCode = (v: unknown): v is MetricCode => typeof v === 'string' && (METRIC_CODES as readonly string[]).includes(v)

export const SOURCES = ['watch', 'cuff', 'manual', 'verified_record', 'import'] as const
export type Source = (typeof SOURCES)[number]
export const QUALITIES = ['good', 'fair', 'poor', 'unknown'] as const
export type Quality = (typeof QUALITIES)[number]

/**
 * How a metric's samples are combined (HEALTH_DATA_ARCHITECTURE §5). This is the only place that decides
 * what may be averaged, summed or taken as "last":
 *  - `instant`      point-in-time reading: min / max / avg / last
 *  - `interval_sum` cumulative over an interval (steps…): sum, attributed to the interval START
 *  - `session`      a period (sleep): sum, attributed to the day the session ENDS (wake-up day)
 */
export type ValueKind = 'instant' | 'interval_sum' | 'session'

export interface MetricDef {
  code: MetricCode
  displayName: string
  unit: string
  valueKind: ValueKind
  hasValue2: boolean
  manualAllowed: boolean
  allowedSources: string[]
  techMin: number
  techMax: number
  tech2Min: number | null
  tech2Max: number | null
  decimals: number
  rollup: 'avg' | 'sum' | 'last'
  staleAfterHours: number
  variantKind: 'method' | 'context' | null
  variants: string[]
}

/** Loads the (migration-seeded, immutable at runtime) metric catalogue once. It is reference data, not a permission. */
@Injectable()
export class MetricCatalog {
  private loaded?: Promise<Map<MetricCode, MetricDef>>
  constructor(private readonly prisma: PrismaService) {}

  private load(): Promise<Map<MetricCode, MetricDef>> {
    this.loaded ??= this.prisma.metricDefinition.findMany().then((rows) => {
      const m = new Map<MetricCode, MetricDef>()
      for (const r of rows) {
        if (!isMetricCode(r.code)) continue
        m.set(r.code, {
          code: r.code, displayName: r.displayName, unit: r.unit, valueKind: r.valueKind as ValueKind, hasValue2: r.hasValue2, manualAllowed: r.manualAllowed,
          allowedSources: r.allowedSources, techMin: Number(r.techMin), techMax: Number(r.techMax), tech2Min: r.tech2Min === null ? null : Number(r.tech2Min),
          tech2Max: r.tech2Max === null ? null : Number(r.tech2Max), decimals: r.decimals, rollup: r.rollup as MetricDef['rollup'], staleAfterHours: r.staleAfterHours,
          variantKind: r.variantKind as MetricDef['variantKind'], variants: r.variants,
        })
      }
      return m
    }).catch((e) => { this.loaded = undefined; throw e })
    return this.loaded
  }

  async get(code: MetricCode): Promise<MetricDef> {
    const def = (await this.load()).get(code)
    if (!def) throw new Error(`metric ${code} is not in the catalogue`)
    return def
  }

  async all(): Promise<MetricDef[]> {
    return [...(await this.load()).values()]
  }
}

/** Number of decimals is checked by value, not by string, so 36.6 and 3.0E1 behave. */
export function withinDecimals(v: number, decimals: number): boolean {
  const scaled = v * 10 ** decimals
  return Math.abs(scaled - Math.round(scaled)) < 1e-7
}
