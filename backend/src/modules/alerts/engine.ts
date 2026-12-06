import { AuditService } from '../../common/audit/audit.service'
import { OutboxService } from '../../common/outbox/outbox.service'
import type { Tx } from '../../infra/prisma/prisma.service'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import type { AccessPolicy } from '../access'
import type { ExecutableRule, Finding, RuleEvaluator } from './evaluators'

export interface EvaluationReport { rules: number; unsupported: number; findings: number; created: number; suppressedDuplicate: number; suppressedCooldown: number }

/** Only a rule that is approved, enabled and not retired may run (the database CHECKs make "enabled but not approved" impossible). */
export async function loadExecutableRules(tx: Tx): Promise<ExecutableRule[]> {
  const rows = await tx.$queryRaw<{ id: string; code: string; version: number; kind: ExecutableRule['kind']; severity: ExecutableRule['severity']; definition: unknown; cooldown_s: number }[]>`
    SELECT id::text, code, version, kind, severity, definition, extract(epoch FROM cooldown)::float8 AS cooldown_s
    FROM alert_rules WHERE approval_status = 'approved' AND enabled AND retired_at IS NULL ORDER BY code, version`
  return rows.map((r) => ({ id: r.id, code: r.code, version: r.version, kind: r.kind, severity: r.severity, definition: r.definition, cooldownSeconds: r.cooldown_s }))
}

const outbox = new OutboxService()
const typeOf = (def: unknown): string | null => (def && typeof def === 'object' && typeof (def as { type?: unknown }).type === 'string' ? (def as { type: string }).type : null)

/**
 * Runs every executable rule for one subject. With an empty registry (the valid, current state) it reads the rule table once and
 * does nothing else. Technical rules need device data and are not evaluated while Phase 23 is deferred: no evaluator exists for them.
 */
export async function evaluateAlerts(prisma: PrismaService, policy: AccessPolicy, audit: AuditService, evaluators: readonly RuleEvaluator[], subjectId: string, now: Date): Promise<EvaluationReport> {
  const report: EvaluationReport = { rules: 0, unsupported: 0, findings: 0, created: 0, suppressedDuplicate: 0, suppressedCooldown: 0 }
  const rules = await loadExecutableRules(prisma)
  report.rules = rules.length
  for (const rule of rules) {
    const ev = evaluators.find((e) => e.type === typeOf(rule.definition))
    if (!ev) { report.unsupported++; continue }
    await prisma.$transaction(async (tx) => {
      const findings = await ev.evaluate(rule, subjectId, tx, now)
      report.findings += findings.length
      for (const f of findings) {
        const r = await createAlert(tx, policy, audit, rule, subjectId, f, now)
        if (r === 'created') report.created++
        else if (r === 'duplicate') report.suppressedDuplicate++
        else report.suppressedCooldown++
      }
    })
  }
  return report
}

export async function createAlert(tx: Tx, policy: AccessPolicy, audit: AuditService, rule: ExecutableRule, subjectId: string, f: Finding, now: Date): Promise<'created' | 'duplicate' | 'cooldown'> {
  // One writer per (subject, rule, condition): the cooldown check below and the insert are then one atomic decision.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alert:${subjectId}:${rule.id}:${f.dedupKey}`}, 0))`
  const recent = await tx.$queryRaw<{ n: number }[]>`
    SELECT 1 AS n FROM health_alerts WHERE subject_user_id = ${subjectId}::uuid AND rule_id = ${rule.id}::uuid AND dedup_key = ${f.dedupKey}
      AND triggered_at > ${new Date(now.getTime() - rule.cooldownSeconds * 1000)} LIMIT 1`
  if (recent.length) return 'cooldown'
  const ins = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO health_alerts (subject_user_id, rule_id, severity, dedup_key, triggered_at, data_window, evidence)
    VALUES (${subjectId}::uuid, ${rule.id}::uuid, ${rule.severity}, ${f.dedupKey}, ${now}, tstzrange(${f.windowFrom}, ${f.windowTo}, '[]'), ${JSON.stringify(f.evidence)}::jsonb)
    ON CONFLICT DO NOTHING RETURNING id::text`
  const id = ins[0]?.id
  if (!id) return 'duplicate'
  await tx.alertEvent.create({ data: { alertId: id, fromState: null, toState: 'new' } })
  // Recipients are decided when the alert is created (the subject and everyone who may read alerts now); what each of them may SEE
  // is decided again on every read, so a later revocation hides the alert without touching this table.
  const recipients = [subjectId, ...(await policy.granteesFor(subjectId, 'alert', tx))]
  await tx.alertRecipient.createMany({ data: recipients.map((userId) => ({ alertId: id, userId })), skipDuplicates: true })
  await outbox.add(tx, 'alert.alert.created', { alertId: id, subjectId })
  await audit.record({ action: 'alerts.alert.created', outcome: 'allowed', actorType: 'system', subjectUserId: subjectId, resourceType: 'health_alert', resourceId: id, scope: 'alerts', details: { ruleVersion: rule.version, severity: rule.severity } }, tx)
  return 'created'
}
