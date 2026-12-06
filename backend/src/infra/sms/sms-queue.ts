import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common'
import { Queue, UnrecoverableError, Worker, type Job } from 'bullmq'
import type { Redis } from 'ioredis'
import { ENV, type Env } from '../../config/env'
import { hexEquals, keyedHash, unseal } from '../../common/crypto/hashing'
import type { PrismaService } from '../prisma/prisma.service'
import { QUEUE_SMS } from '../queue/queues'
import { REDIS } from '../redis/redis'
import type { SmsMessage, SmsResult, SmsSender } from './sms-sender'

/**
 * SMS delivery job (Phase 19.1, M-1). The API never calls the SMS provider inside a request:
 * it commits the OTP challenge, enqueues one of these and answers. The job holds no phone
 * number (the worker reads it from the challenge / user row) and the OTP code only as an
 * AES-256-GCM ciphertext bound to the challenge id (`seal`), so neither Redis nor logs ever hold
 * a plaintext code. Jobs are removed as soon as they finish, succeed or fail.
 */
export type SmsJob =
  | { type: 'otp_challenge'; challengeId: string; message: 'code'; sealedCode: string }
  | { type: 'otp_challenge'; challengeId: string; message: 'account_exists' | 'none' }
  | { type: 'account_locked'; userId: string; minutes: number }

export type SmsOutcome = 'sent' | 'dev_logged' | 'cancelled' | 'skipped' | 'delivery_failed'

/** Enqueues SMS jobs from the API process. */
@Injectable()
export class SmsDispatcher implements OnApplicationShutdown {
  readonly queue: Queue<SmsJob>

  constructor(@Inject(REDIS) redis: Redis, @Inject(ENV) private readonly env: Env) {
    this.queue = new Queue<SmsJob>(QUEUE_SMS, { connection: redis, prefix: env.QUEUE_PREFIX })
  }

  /**
   * `jobId` makes enqueueing idempotent: the same challenge is never queued twice. Delivery itself
   * is at-least-once (a worker crash between the provider call and the status update re-runs the
   * job), so a duplicate SMS carrying the SAME code is possible; a different code never is.
   */
  async dispatch(job: SmsJob, jobId: string): Promise<void> {
    await this.queue.add('deliver', job, {
      jobId,
      attempts: this.env.SMS_MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: this.env.SMS_RETRY_BACKOFF_MS },
      removeOnComplete: true,
      removeOnFail: true,
    })
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close().catch(() => undefined)
  }
}

export interface SmsDeliveryDeps {
  prisma: PrismaService
  sender: SmsSender
  pepper: string
  now?: () => Date
  /** A provider call that takes longer than this counts as failed (and is retried). */
  sendTimeoutMs?: number
  log?: { warn: (obj: object, msg: string) => void }
}

const DEFAULT_SEND_TIMEOUT_MS = 10_000

async function sendWithTimeout(sender: SmsSender, phone: string, message: SmsMessage, ms: number): Promise<SmsResult> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      sender.send(phone, message),
      new Promise<SmsResult>((resolve) => {
        timer = setTimeout(() => resolve({ status: 'failed' }), ms)
      }),
    ])
  } catch {
    return { status: 'failed' }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Processes one job. Rules:
 *  - a challenge that is no longer `queued` is skipped (already handled, or a decoy);
 *  - a consumed (used / superseded by resend) or expired challenge is never sent: `cancelled`;
 *  - the decrypted code must match the challenge's stored HMAC, otherwise nothing is sent;
 *  - a provider failure throws so BullMQ retries with backoff; on the last attempt the challenge
 *    is marked `delivery_failed`. Nothing is ever recorded as sent unless the provider said so
 *    (`dev_logged` for the development adapter).
 */
export async function processSmsJob(deps: SmsDeliveryDeps, data: SmsJob, attempt: { attemptsMade: number; maxAttempts: number }): Promise<SmsOutcome> {
  const now = deps.now?.() ?? new Date()
  const last = attempt.attemptsMade + 1 >= attempt.maxAttempts
  const timeout = deps.sendTimeoutMs ?? DEFAULT_SEND_TIMEOUT_MS

  if (data.type === 'account_locked') {
    const user = await deps.prisma.user.findUnique({ where: { id: data.userId }, select: { phoneE164: true, status: true } })
    if (!user || user.status !== 'active') return 'skipped'
    const r = await sendWithTimeout(deps.sender, user.phoneE164, { kind: 'account_locked', minutes: data.minutes }, timeout)
    if (r.status === 'failed') {
      if (last) return 'delivery_failed'
      throw new Error('SMS provider failed')
    }
    return r.status
  }

  const c = await deps.prisma.otpChallenge.findUnique({ where: { id: data.challengeId } })
  if (!c || c.deliveryStatus !== 'queued' || data.message === 'none') return 'skipped'
  const setStatus = async (status: 'sent' | 'dev_logged' | 'cancelled' | 'delivery_failed') => {
    await deps.prisma.otpChallenge.updateMany({ where: { id: c.id, deliveryStatus: 'queued' }, data: { deliveryStatus: status } })
  }
  if (c.consumedAt || c.expiresAt.getTime() <= now.getTime()) {
    await setStatus('cancelled')
    return 'cancelled'
  }
  let message: SmsMessage
  if (data.message === 'code') {
    const code = unseal(deps.pepper, c.id, data.sealedCode)
    if (code === null || !hexEquals(keyedHash(deps.pepper, 'otp', c.id, code), c.codeHash)) {
      await setStatus('delivery_failed')
      throw new UnrecoverableError('sealed code does not belong to this challenge')
    }
    const ttlMinutes = Math.max(1, Math.ceil((c.expiresAt.getTime() - now.getTime()) / 60_000))
    message = { kind: 'otp', purpose: c.purpose as 'register' | 'login' | 'recovery' | 'phone_change', code, ttlMinutes }
  } else {
    message = { kind: 'account_exists' }
  }
  const r = await sendWithTimeout(deps.sender, c.phoneE164, message, timeout)
  if (r.status === 'failed') {
    deps.log?.warn({ challengeId: c.id, attempt: attempt.attemptsMade + 1 }, 'SMS delivery attempt failed')
    if (last) {
      await setStatus('delivery_failed')
      return 'delivery_failed'
    }
    throw new Error('SMS provider failed')
  }
  await setStatus(r.status)
  return r.status
}

/** Worker for the `sms-delivery` queue. Used by worker.ts and by integration tests. */
export function createSmsWorker(connection: Redis, deps: SmsDeliveryDeps, opts: { prefix: string; concurrency?: number }): Worker<SmsJob, SmsOutcome> {
  return new Worker<SmsJob, SmsOutcome>(
    QUEUE_SMS,
    async (job: Job<SmsJob>) => processSmsJob(deps, job.data, { attemptsMade: job.attemptsMade, maxAttempts: job.opts.attempts ?? 1 }),
    { connection, prefix: opts.prefix, concurrency: opts.concurrency ?? 4 },
  )
}
