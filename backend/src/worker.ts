import 'reflect-metadata'
import { createServer, type Server } from 'node:http'
import { Queue, Worker, type Job } from 'bullmq'
import pino from 'pino'
import { loadEnv, type Env } from './config/env'
import { REDACT_PATHS } from './common/logging/logger'
import { OutboxRelay } from './common/outbox/outbox.relay'
import { PrismaService } from './infra/prisma/prisma.service'
import { createRedis } from './infra/redis/redis'
import { JOB_PURGE_IDEMPOTENCY, JOB_PURGE_OUTBOX, QUEUE_DOMAIN_EVENTS, QUEUE_MAINTENANCE, type DomainEventJob } from './infra/queue/queues'
import { EventRouter } from './worker/event-router'
import { purgeIdempotencyKeys, purgePublishedOutbox } from './worker/maintenance'

/**
 * Background process (BD-01): outbox relay, domain event consumers, maintenance jobs.
 * Liveness: GET /healthz on WORKER_HEALTH_PORT returns 200 while the loop heartbeats.
 */
export async function startWorker(env: Env, router = new EventRouter()) {
  const log = pino({ level: env.LOG_LEVEL, redact: { paths: REDACT_PATHS, censor: '[REDACTED]' }, name: 'worker' })
  const prisma = new PrismaService()
  const connection = createRedis(env.REDIS_URL, 'puso-worker')
  const defaultJobOptions = { attempts: 8, backoff: { type: 'exponential' as const, delay: 2000 }, removeOnComplete: { age: 86_400, count: 10_000 }, removeOnFail: { age: 7 * 86_400 } }

  const eventsQueue = new Queue<DomainEventJob>(QUEUE_DOMAIN_EVENTS, { connection, defaultJobOptions })
  const maintenanceQueue = new Queue(QUEUE_MAINTENANCE, { connection, defaultJobOptions })

  const eventsWorker = new Worker<DomainEventJob>(QUEUE_DOMAIN_EVENTS, async (job) => {
    const handled = await router.dispatch(job)
    log.debug({ type: job.data.type, outboxId: job.data.outboxId, handled }, 'domain event processed')
  }, { connection, concurrency: 8 })

  const maintenanceWorker = new Worker(QUEUE_MAINTENANCE, async (job: Job) => {
    if (job.name === JOB_PURGE_IDEMPOTENCY) return purgeIdempotencyKeys(prisma, env.IDEMPOTENCY_TTL_HOURS)
    if (job.name === JOB_PURGE_OUTBOX) return purgePublishedOutbox(prisma)
    throw new Error(`Unknown maintenance job ${job.name}`)
  }, { connection, concurrency: 1 })

  for (const w of [eventsWorker, maintenanceWorker]) {
    w.on('failed', (job, err) => log.warn({ queue: w.name, job: job?.name, attemptsMade: job?.attemptsMade, err: err.message }, 'job failed'))
  }

  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_IDEMPOTENCY, { every: 3_600_000 }, { name: JOB_PURGE_IDEMPOTENCY })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_OUTBOX, { pattern: '15 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_OUTBOX })

  const relay = new OutboxRelay(prisma, eventsQueue, env.OUTBOX_POLL_MS)
  relay.start()

  let lastBeat = Date.now()
  const beat = setInterval(() => (lastBeat = Date.now()), 5000)
  const health: Server = createServer((req, res) => {
    const alive = req.url === '/healthz' && Date.now() - lastBeat < 60_000 && eventsWorker.isRunning()
    res.writeHead(alive ? 200 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: alive ? 'ok' : 'unhealthy' }))
  })
  await new Promise<void>((resolve) => health.listen(env.WORKER_HEALTH_PORT, '127.0.0.1', resolve))
  log.info('worker started')

  const stop = async () => {
    clearInterval(beat)
    await relay.stop()
    await Promise.allSettled([eventsWorker.close(), maintenanceWorker.close()])
    await Promise.allSettled([eventsQueue.close(), maintenanceQueue.close()])
    await new Promise<void>((resolve) => health.close(() => resolve()))
    await prisma.$disconnect()
    await connection.quit().catch(() => undefined)
  }
  return { stop, relay, eventsQueue, eventsWorker }
}

if (require.main === module) {
  let env: Env
  try {
    env = loadEnv()
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
  startWorker(env)
    .then(({ stop }) => {
      const shutdown = () => void stop().then(() => process.exit(0))
      process.once('SIGTERM', shutdown)
      process.once('SIGINT', shutdown)
    })
    .catch((err: unknown) => {
      console.error(err)
      process.exit(1)
    })
}
