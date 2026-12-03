import { Logger } from '@nestjs/common'
import type { Queue } from 'bullmq'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import type { DomainEventJob } from '../../infra/queue/queues'

interface OutboxRow {
  id: bigint
  type: string
  payload: Record<string, unknown>
  created_at: Date
}

/**
 * Moves committed outbox rows to BullMQ. At-least-once: a crash between enqueue and marking
 * published re-enqueues the row, but jobId = `outbox-<id>` makes BullMQ drop the duplicate,
 * and consumers must still be idempotent. Rows are claimed with FOR UPDATE SKIP LOCKED so
 * several workers can run concurrently.
 */
export class OutboxRelay {
  private readonly logger = new Logger('OutboxRelay')
  private timer: NodeJS.Timeout | undefined
  private running = false
  private stopped = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: Queue<DomainEventJob>,
    private readonly pollMs: number,
    private readonly batchSize = 100,
  ) {}

  start(): void {
    this.stopped = false
    const tick = async () => {
      if (this.stopped) return
      try {
        await this.drainOnce()
      } catch (err) {
        this.logger.error({ err }, 'Outbox relay iteration failed')
      }
      if (!this.stopped) this.timer = setTimeout(tick, this.pollMs)
    }
    void tick()
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    while (this.running) await new Promise((r) => setTimeout(r, 20))
  }

  /** Publishes up to batchSize rows. Returns the number published. */
  async drainOnce(): Promise<number> {
    if (this.running) return 0
    this.running = true
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<OutboxRow[]>`
          SELECT id, type, payload, created_at FROM outbox_events
          WHERE published_at IS NULL
          ORDER BY id
          LIMIT ${this.batchSize}
          FOR UPDATE SKIP LOCKED`
        const published: bigint[] = []
        for (const row of rows) {
          try {
            await this.queue.add(row.type, { outboxId: row.id.toString(), type: row.type, payload: row.payload, createdAt: row.created_at.toISOString() }, { jobId: `outbox-${row.id}` })
            published.push(row.id)
          } catch (err) {
            this.logger.warn({ err, outboxId: row.id.toString() }, 'Enqueue failed; will retry')
            await tx.$executeRaw`UPDATE outbox_events SET attempts = LEAST(attempts + 1, 32767), last_error = ${String((err as Error).message).slice(0, 500)} WHERE id = ${row.id}`
          }
        }
        if (published.length) {
          await tx.$executeRaw`UPDATE outbox_events SET published_at = now() WHERE id = ANY(${published}::bigint[])`
        }
        return published.length
      }, { timeout: 30_000 })
    } finally {
      this.running = false
    }
  }
}
