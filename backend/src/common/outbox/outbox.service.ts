import { Injectable } from '@nestjs/common'
import { AppError } from '../errors/app-error'
import type { Tx } from '../../infra/prisma/prisma.service'

/** Event type format: `<module>.<entity>.<verb>` in snake_case (BACKEND_MODULE_DESIGN §3). */
const TYPE_RE = /^[a-z_]+\.[a-z_]+\.[a-z_]+$/
/** Keys that would carry personal or health content. Payloads carry ids/codes/timestamps only. */
const FORBIDDEN_KEYS = new Set(['value', 'value2', 'note', 'text', 'body', 'phone', 'email', 'lat', 'lng', 'password', 'code', 'token', 'name', 'fullName'])
const MAX_PAYLOAD_BYTES = 2048

type Scalar = string | number | boolean | null
export type OutboxPayload = { [key: string]: Scalar | Scalar[] }

export function assertSafePayload(type: string, payload: OutboxPayload): void {
  if (!TYPE_RE.test(type)) throw new Error(`Invalid outbox event type: ${type}`)
  for (const [k, v] of Object.entries(payload)) {
    if (FORBIDDEN_KEYS.has(k)) throw new Error(`Outbox payload must not contain "${k}" (ids only)`)
    const values = Array.isArray(v) ? v : [v]
    if (values.some((x) => x !== null && typeof x === 'object')) throw new Error(`Outbox payload "${k}" must be flat`)
  }
  if (Buffer.byteLength(JSON.stringify(payload)) > MAX_PAYLOAD_BYTES) throw new Error('Outbox payload too large')
}

/**
 * Writes domain events in the SAME transaction as the business change (BD-06), so an event is
 * published if and only if the change committed. The worker's OutboxRelay delivers them.
 */
@Injectable()
export class OutboxService {
  async add(tx: Tx, type: string, payload: OutboxPayload): Promise<void> {
    try {
      assertSafePayload(type, payload)
    } catch (e) {
      // Programming error, not a client error.
      throw new AppError('INTERNAL', (e as Error).message)
    }
    await tx.outboxEvent.create({ data: { type, payload } })
  }
}
