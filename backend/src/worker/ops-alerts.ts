import type { QueueStats } from './queue-monitor'

/**
 * Operational alert evaluation (Phase 31). A pure function over measurements the worker already collects: it decides which
 * conditions need a human, it does not page anyone (no paging provider is integrated; the worker logs `ops alert` at warn and
 * serves the result at GET /internal/ops-status on loopback). Thresholds are conservative starting points, not an SLA, and
 * contain no clinical or personal value.
 */
export interface OpsInput {
  stats: QueueStats
  /** null = no scanner configured. */
  scanner: { reachable: boolean; signatureBuiltAt: Date | null } | null
  /** null = no object store configured. */
  storageReachable: boolean | null
  /** Files stuck in `pending_scan` longer than the lease; oldest age in seconds, 0 when none. */
  oldestPendingScanSeconds: number
  now: Date
}
export interface OpsThresholds {
  queueOldestWaitingSeconds: number
  emergencyOldestWaitingSeconds: number
  outboxOldestSeconds: number
  signatureMaxAgeDays: number
  pendingScanSeconds: number
}
export const DEFAULT_THRESHOLDS: OpsThresholds = {
  queueOldestWaitingSeconds: 300,
  emergencyOldestWaitingSeconds: 30,
  outboxOldestSeconds: 60,
  signatureMaxAgeDays: 3,
  pendingScanSeconds: 900,
}
export type Severity = 'critical' | 'warning'
export interface OpsAlert { code: string; severity: Severity; detail: string }

export function evaluateOpsAlerts(i: OpsInput, t: OpsThresholds = DEFAULT_THRESHOLDS): OpsAlert[] {
  const out: OpsAlert[] = []
  for (const q of i.stats.queues) {
    const limit = q.queue.includes('emergency') ? t.emergencyOldestWaitingSeconds : t.queueOldestWaitingSeconds
    if (q.oldestWaitingAgeSeconds > limit) out.push({ code: 'queue_backlog', severity: q.queue.includes('emergency') ? 'critical' : 'warning', detail: `${q.queue}: oldest waiting ${Math.round(q.oldestWaitingAgeSeconds)}s > ${limit}s` })
    if (q.failed > 0) out.push({ code: 'queue_failed_jobs', severity: q.queue.includes('emergency') ? 'critical' : 'warning', detail: `${q.queue}: ${q.failed} job(s) exhausted their attempts` })
  }
  for (const o of i.stats.outbox) {
    if (o.unpublished > 0 && o.oldestUnpublishedAgeSeconds > t.outboxOldestSeconds) out.push({ code: 'outbox_stalled', severity: o.class === 'emergency' ? 'critical' : 'warning', detail: `${o.class}: ${o.unpublished} unpublished, oldest ${Math.round(o.oldestUnpublishedAgeSeconds)}s` })
  }
  if (i.scanner === null) out.push({ code: 'scanner_not_configured', severity: 'warning', detail: 'files stay in quarantine' })
  else if (!i.scanner.reachable) out.push({ code: 'scanner_down', severity: 'critical', detail: 'clamd did not answer PING; uploads cannot become available (fail closed)' })
  else if (i.scanner.signatureBuiltAt === null) out.push({ code: 'signature_unknown', severity: 'warning', detail: 'clamd VERSION gave no signature date' })
  else {
    const ageDays = (i.now.getTime() - i.scanner.signatureBuiltAt.getTime()) / 86_400_000
    if (ageDays > t.signatureMaxAgeDays) out.push({ code: 'signature_stale', severity: 'warning', detail: `signature database is ${ageDays.toFixed(1)} days old (> ${t.signatureMaxAgeDays})` })
  }
  if (i.storageReachable === false) out.push({ code: 'storage_down', severity: 'critical', detail: 'object store unreachable' })
  if (i.oldestPendingScanSeconds > t.pendingScanSeconds) out.push({ code: 'scan_stuck', severity: 'warning', detail: `oldest file waiting for scan ${Math.round(i.oldestPendingScanSeconds)}s` })
  return out
}
