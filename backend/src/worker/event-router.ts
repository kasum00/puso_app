import type { Job } from 'bullmq'
import type { DomainEventJob } from '../infra/queue/queues'

export type EventHandler = (job: Job<DomainEventJob>) => Promise<void>

/**
 * Dispatches domain events to the handlers registered by modules (later phases).
 * Handlers must be idempotent: the outbox guarantees at-least-once delivery.
 */
export class EventRouter {
  private readonly handlers = new Map<string, EventHandler[]>()

  on(type: string, handler: EventHandler): this {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler])
    return this
  }

  /** Returns how many handlers ran. Events without handlers are acknowledged (nothing subscribes yet). */
  async dispatch(job: Job<DomainEventJob>): Promise<number> {
    const list = this.handlers.get(job.data.type) ?? []
    for (const h of list) await h(job)
    return list.length
  }
}
