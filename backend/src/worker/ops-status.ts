import type { Queue } from 'bullmq'
import type { PrismaService } from '../infra/prisma/prisma.service'
import type { ObjectStore } from '../infra/storage/s3'
import type { Scanner } from '../infra/storage/clamav'
import { collectQueueStats } from './queue-monitor'
import { evaluateOpsAlerts, type OpsAlert, type OpsThresholds, DEFAULT_THRESHOLDS } from './ops-alerts'

export interface OpsStatus { at: string; alerts: OpsAlert[]; ok: boolean }

/** Gathers the inputs for `evaluateOpsAlerts`. Reads only counters, ages and reachability; each probe has its own short timeout and failure = "down". */
export async function collectOpsStatus(
  d: { prisma: PrismaService; queues: readonly Queue[]; store: ObjectStore | null; scanner: Scanner | null },
  now = new Date(),
  thresholds: OpsThresholds = DEFAULT_THRESHOLDS,
): Promise<OpsStatus> {
  const probe = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
    let t: NodeJS.Timeout | undefined
    try { return await Promise.race([p, new Promise<T>((r) => { t = setTimeout(() => r(fallback), 3000) })]) } catch { return fallback } finally { if (t) clearTimeout(t) }
  }
  const stats = await collectQueueStats(d.prisma, d.queues, now)
  const scanner = d.scanner
    ? { reachable: await probe(d.scanner.ping(), false), signatureBuiltAt: d.scanner.signatureBuiltAt ? await probe(d.scanner.signatureBuiltAt(), null) : null }
    : null
  const storageReachable = d.store ? await probe(d.store.head('quarantine/00000000-0000-0000-0000-000000000000').then(() => true), false) : null
  const [row] = await d.prisma.$queryRaw<{ oldest: Date | null; now: Date }[]>`
    SELECT min(completed_at) AS oldest, clock_timestamp() AS now FROM file_objects WHERE scan_status = 'pending_scan' AND deleted_at IS NULL`
  const oldestPendingScanSeconds = row?.oldest ? Math.max(0, (row.now.getTime() - row.oldest.getTime()) / 1000) : 0
  const alerts = evaluateOpsAlerts({ stats, scanner, storageReachable, oldestPendingScanSeconds, now }, thresholds)
  return { at: now.toISOString(), alerts, ok: alerts.every((a) => a.severity !== 'critical') }
}
