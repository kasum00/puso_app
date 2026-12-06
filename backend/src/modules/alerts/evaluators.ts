import type { Tx } from '../../infra/prisma/prisma.service'

export interface ExecutableRule {
  id: string; code: string; version: number; kind: 'clinical' | 'technical'
  severity: 'monitor' | 'attention' | 'recommended_checkup' | 'urgent' | 'emergency'
  definition: unknown; cooldownSeconds: number
}

export interface Finding {
  /** Same key = same condition: an open alert with this key suppresses a new one. */
  dedupKey: string
  windowFrom: Date
  windowTo: Date
  /** References and display facts only; never copied into notifications. */
  evidence: Record<string, string | number | boolean | null>
}

/** A rule `definition.type` is interpreted by exactly one evaluator. The definition's parameters belong to the clinical owner. */
export interface RuleEvaluator {
  readonly type: string
  evaluate(rule: ExecutableRule, subjectId: string, tx: Tx, now: Date): Promise<Finding[]>
}

/**
 * The evaluators available in production: NONE. No clinical threshold has been approved, so there is no evaluator to write and
 * an approved rule whose type nobody implements is skipped and counted (never guessed at). Test-only synthetic evaluators live
 * under test/ and are injected there; they cannot reach this array.
 */
export const PRODUCTION_EVALUATORS: readonly RuleEvaluator[] = Object.freeze([])
export const ALERT_RULE_EVALUATORS = Symbol('ALERT_RULE_EVALUATORS')
