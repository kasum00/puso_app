import type { Queue } from 'bullmq'
import type { PrismaService } from '../infra/prisma/prisma.service'

/**
 * Queue and outbox monitoring (Phase 24: "giám sát tuổi job thông báo"). A pure read of BullMQ counters and one outbox query;
 * it changes nothing. The worker exposes it at GET /internal/queue-stats (loopback only) and logs it periodically.
 *
 * Metric names (stable; label = queue name or outbox class):
 *   puso_queue_waiting{queue}                         jobs waiting to start (queue depth)
 *   puso_queue_active{queue}                          jobs running now
 *   puso_queue_retrying{queue}                        delayed jobs = jobs waiting out a retry backoff
 *   puso_queue_failed{queue}                          jobs that exhausted their attempts (kept 7 days)
 *   puso_queue_oldest_waiting_age_seconds{queue}      age of the oldest waiting job (0 when none)
 *   puso_queue_processing_ms_avg|max{queue}           over the last 50 completed jobs (0 when none)
 *   puso_outbox_unpublished{class}                    outbox rows not yet handed to a queue (class = emergency|other)
 *   puso_outbox_oldest_unpublished_age_seconds{class} age of the oldest of them
 * No clinical or personal value is ever read or returned. These are measurements, not an SLA.
 */
export interface QueueSnapshot {
  queue: string
  waiting: number; active: number; retrying: number; failed: number
  oldestWaitingAgeSeconds: number
  processingMsAvg: number; processingMsMax: number
}
export interface OutboxSnapshot { class: 'emergency' | 'other'; unpublished: number; oldestUnpublishedAgeSeconds: number }
export interface QueueStats { at: string; queues: QueueSnapshot[]; outbox: OutboxSnapshot[] }

const COMPLETED_SAMPLE = 50

export async function snapshotQueue(queue: Queue, now: Date): Promise<QueueSnapshot> {
  const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed')
  const [oldest] = await queue.getJobs(['waiting'], 0, 0, true) // ascending: the oldest waiting job
  const done = await queue.getJobs(['completed'], 0, COMPLETED_SAMPLE - 1, false)
  const durations = done.flatMap((j) => (j.finishedOn && j.processedOn ? [j.finishedOn - j.processedOn] : []))
  return {
    queue: queue.name,
    waiting: counts.waiting ?? 0, active: counts.active ?? 0, retrying: counts.delayed ?? 0, failed: counts.failed ?? 0,
    oldestWaitingAgeSeconds: oldest ? Math.max(0, (now.getTime() - oldest.timestamp) / 1000) : 0,
    processingMsAvg: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    processingMsMax: durations.length ? Math.max(...durations) : 0,
  }
}

export async function snapshotOutbox(prisma: PrismaService): Promise<OutboxSnapshot[]> {
  const rows = await prisma.$queryRaw<{ cls: 'emergency' | 'other'; n: bigint; oldest: Date | null; now: Date }[]>`
    SELECT CASE WHEN type LIKE 'emergency.%' THEN 'emergency' ELSE 'other' END AS cls, count(*) AS n, min(created_at) AS oldest, clock_timestamp() AS now
    FROM outbox_events WHERE published_at IS NULL GROUP BY 1`
  return (['emergency', 'other'] as const).map((cls) => {
    const r = rows.find((x) => x.cls === cls)
    return { class: cls, unpublished: Number(r?.n ?? 0), oldestUnpublishedAgeSeconds: r?.oldest ? Math.max(0, (r.now.getTime() - r.oldest.getTime()) / 1000) : 0 }
  })
}

export async function collectQueueStats(prisma: PrismaService, queues: readonly Queue[], now = new Date()): Promise<QueueStats> {
  return { at: now.toISOString(), queues: await Promise.all(queues.map((q) => snapshotQueue(q, now))), outbox: await snapshotOutbox(prisma) }
}
