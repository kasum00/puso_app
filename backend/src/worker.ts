import 'reflect-metadata'
import { createServer, type Server } from 'node:http'
import { Queue, Worker, type Job } from 'bullmq'
import pino from 'pino'
import { loadEnv, type Env } from './config/env'
import { REDACT_PATHS } from './common/logging/logger'
import { OutboxRelay } from './common/outbox/outbox.relay'
import { PrismaService } from './infra/prisma/prisma.service'
import { createRedis } from './infra/redis/redis'
import { createSmsWorker } from './infra/sms/sms-queue'
import { LogSmsSender, type SmsSender } from './infra/sms/sms-sender'
import { JOB_AUDIT_PARTITIONS, JOB_HEALTH_PARTITIONS, JOB_NOTIFICATION_RETRY, JOB_PURGE_EMERGENCY_LOCATIONS, JOB_PURGE_IDEMPOTENCY, JOB_PURGE_NOTIFICATIONS, JOB_PURGE_AI_CONVERSATIONS, JOB_PURGE_OTP, JOB_PURGE_OUTBOX, JOB_PURGE_SESSIONS, JOB_QUEUE_STATS, JOB_MEDICATION_GENERATE, JOB_MEDICATION_MISSED, JOB_LIFESTYLE_REMINDERS, JOB_MEDICATION_REMINDERS, JOB_FILE_RECOVER, JOB_FILE_ABANDONED, QUEUE_DOMAIN_EVENTS, QUEUE_EMERGENCY, QUEUE_MAINTENANCE, type DomainEventJob } from './infra/queue/queues'
import { EventRouter } from './worker/event-router'
import { rebuildRollups } from './modules/health-data/rollup'
import { AuditService } from './common/audit/audit.service'
import { RateLimiter } from './common/rate-limit/rate-limiter'
import { SystemClock } from './common/time/clock'
import { AccessPolicy } from './modules/access'
import { onAlertCreated, onMeasurementsChanged, PRODUCTION_EVALUATORS, type RuleEvaluator } from './modules/alerts'
import { onEmergencyActivated, onEmergencyEnded } from './modules/emergency'
import { defaultChannelAdapters, onSessionReuseDetected, retryFailedDeliveries, type ChannelAdapter } from './modules/notifications'
import { collectQueueStats } from './worker/queue-monitor'
import { collectOpsStatus } from './worker/ops-status'
import { sendLifestyleReminders } from './modules/lifestyle'
import { generateAllDoses, markMissedDoses, sendDoseReminders, type MedicationJobDeps } from './modules/medications'
import { purgeAbandonedUploads, recoverStuckScans, scanFile, type ScanDeps } from './modules/records'
import { OutboxService } from './common/outbox/outbox.service'
import { createObjectStore, createScanner, type ObjectStore, type Scanner } from './infra/storage'
import { ensureAuditPartitions, purgeEmergencyLocations, purgeNotifications, purgeExpiredAiConversations, ensureHealthPartitions, healthDefaultPartitionRows, purgeAuthSessions, purgeIdempotencyKeys, purgeOtpChallenges, purgePublishedOutbox } from './worker/maintenance'

/**
 * Background process (BD-01): outbox relay, domain event consumers, maintenance jobs.
 * Liveness: GET /healthz on WORKER_HEALTH_PORT returns 200 while the loop heartbeats.
 */
export interface WorkerOptions {
  /** External notification channels. Production has no provider: the default adapters answer `not_supported`. */
  adapters?: readonly ChannelAdapter[]
  /** Alert rule evaluators. Production registers none (no approved clinical rule exists); tests may inject synthetic ones. */
  evaluators?: readonly RuleEvaluator[]
  /** Object store / antivirus. Default: built from the environment (null when not configured, which keeps files in quarantine). Tests inject failing ones. */
  store?: ObjectStore | null
  scanner?: Scanner | null
}

export async function startWorker(env: Env, router = new EventRouter(), smsSender: SmsSender = new LogSmsSender(env.NODE_ENV), opts: WorkerOptions = {}) {
  const log = pino({ level: env.LOG_LEVEL, redact: { paths: REDACT_PATHS, censor: '[REDACTED]' }, name: 'worker' })
  const prisma = new PrismaService()
  const connection = createRedis(env.REDIS_URL, 'puso-worker')
  const defaultJobOptions = { attempts: 8, backoff: { type: 'exponential' as const, delay: 2000 }, removeOnComplete: { age: 86_400, count: 10_000 }, removeOnFail: { age: 7 * 86_400 } }

  const prefix = env.QUEUE_PREFIX
  const eventsQueue = new Queue<DomainEventJob>(QUEUE_DOMAIN_EVENTS, { connection, prefix, defaultJobOptions })
  const maintenanceQueue = new Queue(QUEUE_MAINTENANCE, { connection, prefix, defaultJobOptions })
  // SOS events have their own queue and worker: nothing on `domain-events` can ever sit in front of them.
  const emergencyQueue = new Queue<DomainEventJob>(QUEUE_EMERGENCY, { connection, prefix, defaultJobOptions: { ...defaultJobOptions, attempts: 12 } })
  const adapters = opts.adapters ?? defaultChannelAdapters()
  const clock = new SystemClock()
  const audit = new AuditService(prisma)
  const policy = new AccessPolicy(prisma, clock, audit, new RateLimiter(connection))
  const deps = { prisma, policy, audit, evaluators: opts.evaluators ?? PRODUCTION_EVALUATORS, adapters, now: () => clock.now() }
  const scanDeps: ScanDeps = {
    prisma, audit, store: opts.store !== undefined ? opts.store : createObjectStore(env), scanner: opts.scanner !== undefined ? opts.scanner : createScanner(env), now: () => clock.now(),
    maxAttempts: env.FILE_SCAN_MAX_ATTEMPTS, leaseSeconds: env.FILE_SCAN_LEASE_SECONDS, abandonedHours: env.FILE_ABANDONED_UPLOAD_HOURS,
  }
  const medDeps: MedicationJobDeps = { prisma, audit, adapters, now: () => clock.now(), generateDays: env.MEDICATION_GENERATE_DAYS, missedAfterMinutes: env.MEDICATION_MISSED_AFTER_MINUTES, reminders: env.MEDICATION_REMINDERS }
  const outbox = new OutboxService()

  // Derived data follows raw data: a value-free change event recomputes the affected buckets from the source of
  // truth. Idempotent, so at-least-once delivery and retries cannot double count.
  router.on('health.measurements.changed', async (job) => {
    const { subjectId, metric, from, to } = job.data.payload as { subjectId: string; metric: string; from: string; to: string }
    await rebuildRollups(prisma, { subjectId, metric, from: new Date(from), to: new Date(to) })
  })

  router.on('health.measurements.changed', (job) => onMeasurementsChanged(deps, job))
  router.on('alert.alert.created', (job) => onAlertCreated(deps, job))
  router.on('emergency.event.activated', (job) => onEmergencyActivated(deps, job))
  router.on('emergency.event.ended', (job) => onEmergencyEnded(deps, job))
  router.on('security.session.reuse_detected', (job) => onSessionReuseDetected(deps, job))
  // A file is scanned only after a record adopted it; the scan is idempotent (atomic claim), so a duplicate job does nothing.
  router.on('files.file.uploaded', async (job) => {
    const outcome = await scanFile(scanDeps, String((job.data.payload as { fileId?: unknown }).fileId))
    // Scanner/storage trouble: fail the job so BullMQ retries it with backoff (the row is back in pending_scan, never clean).
    if (outcome === 'retry') throw new Error('file scan postponed: scanner or storage unavailable')
  })

  const eventsWorker = new Worker<DomainEventJob>(QUEUE_DOMAIN_EVENTS, async (job) => {
    const handled = await router.dispatch(job)
    log.debug({ type: job.data.type, outboxId: job.data.outboxId, handled }, 'domain event processed')
  }, { connection, prefix, concurrency: 8 })

  const emergencyWorker = new Worker<DomainEventJob>(QUEUE_EMERGENCY, async (job) => {
    const handled = await router.dispatch(job)
    log.info({ type: job.data.type, outboxId: job.data.outboxId, handled }, 'emergency event processed')
  }, { connection, prefix, concurrency: 4 })

  const maintenanceWorker = new Worker(QUEUE_MAINTENANCE, async (job: Job) => {
    if (job.name === JOB_PURGE_IDEMPOTENCY) return purgeIdempotencyKeys(prisma, env.IDEMPOTENCY_TTL_HOURS)
    if (job.name === JOB_PURGE_OUTBOX) return purgePublishedOutbox(prisma)
    if (job.name === JOB_PURGE_OTP) return purgeOtpChallenges(prisma)
    if (job.name === JOB_PURGE_SESSIONS) return purgeAuthSessions(prisma)
    // Irreversible deletions of notifications and SOS coordinates are OFF until retention requirements are approved (BD-57 #7/#8): the job runs and does nothing.
    if (job.name === JOB_PURGE_NOTIFICATIONS) return env.PURGE_NOTIFICATIONS_ENABLED ? purgeNotifications(prisma, clock.now(), env.NOTIFICATION_RETENTION_DAYS) : 0
    if (job.name === JOB_PURGE_AI_CONVERSATIONS) return env.PURGE_AI_CONVERSATIONS_ENABLED ? purgeExpiredAiConversations(prisma, clock.now()) : 0
    if (job.name === JOB_PURGE_EMERGENCY_LOCATIONS) return env.PURGE_EMERGENCY_LOCATIONS_ENABLED ? purgeEmergencyLocations(prisma, clock.now(), env.EMERGENCY_LOCATION_RETENTION_DAYS) : 0
    if (job.name === JOB_NOTIFICATION_RETRY) return prisma.$transaction((tx) => retryFailedDeliveries(tx, adapters))
    if (job.name === JOB_MEDICATION_GENERATE) return generateAllDoses(medDeps)
    if (job.name === JOB_MEDICATION_MISSED) return markMissedDoses(prisma, env.MEDICATION_MISSED_AFTER_MINUTES, clock.now())
    if (job.name === JOB_MEDICATION_REMINDERS) return sendDoseReminders(medDeps)
    if (job.name === JOB_LIFESTYLE_REMINDERS) return sendLifestyleReminders({ prisma, adapters, now: () => clock.now() })
    if (job.name === JOB_FILE_RECOVER) return (await recoverStuckScans(scanDeps, outbox)).requeued.length
    if (job.name === JOB_FILE_ABANDONED) return purgeAbandonedUploads(scanDeps)
    if (job.name === JOB_QUEUE_STATS) {
      const stats = await collectQueueStats(prisma, [eventsQueue, emergencyQueue])
      log.info({ stats }, 'queue stats')
      const ops = await collectOpsStatus({ prisma, queues: [eventsQueue, emergencyQueue], store: scanDeps.store, scanner: scanDeps.scanner })
      for (const a of ops.alerts) log.warn({ alert: a.code, severity: a.severity, detail: a.detail }, 'ops alert')
      return stats.queues.length
    }
    if (job.name === JOB_AUDIT_PARTITIONS) return ensureAuditPartitions(prisma)
    if (job.name === JOB_HEALTH_PARTITIONS) {
      const created = await ensureHealthPartitions(prisma)
      const stray = await healthDefaultPartitionRows(prisma) // rows in the default partition = a month had no partition when data arrived (operational signal)
      if (stray > 0) log.warn({ stray }, 'health_measurements default partition holds rows')
      return created
    }
    throw new Error(`Unknown maintenance job ${job.name}`)
  }, { connection, prefix, concurrency: 1 })

  // SMS delivery (M-1). Retries/backoff are set per job by the API's SmsDispatcher.
  const smsWorker = createSmsWorker(connection, { prisma, sender: smsSender, pepper: env.OTP_PEPPER, log }, { prefix: env.QUEUE_PREFIX })

  for (const w of [eventsWorker, emergencyWorker, maintenanceWorker, smsWorker]) {
    w.on('failed', (job, err) => log.warn({ queue: w.name, job: job?.name, attemptsMade: job?.attemptsMade, err: err.message }, 'job failed'))
  }

  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_IDEMPOTENCY, { every: 3_600_000 }, { name: JOB_PURGE_IDEMPOTENCY })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_OUTBOX, { pattern: '15 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_OUTBOX })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_OTP, { every: 3_600_000 }, { name: JOB_PURGE_OTP })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_SESSIONS, { pattern: '30 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_SESSIONS })
  await maintenanceQueue.upsertJobScheduler(JOB_HEALTH_PARTITIONS, { pattern: '10 2 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_HEALTH_PARTITIONS })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_NOTIFICATIONS, { pattern: '45 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_NOTIFICATIONS })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_AI_CONVERSATIONS, { pattern: '55 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_AI_CONVERSATIONS })
  await maintenanceQueue.upsertJobScheduler(JOB_PURGE_EMERGENCY_LOCATIONS, { pattern: '50 3 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_PURGE_EMERGENCY_LOCATIONS })
  await maintenanceQueue.upsertJobScheduler(JOB_NOTIFICATION_RETRY, { every: 60_000 }, { name: JOB_NOTIFICATION_RETRY })
  await maintenanceQueue.upsertJobScheduler(JOB_QUEUE_STATS, { every: 60_000 }, { name: JOB_QUEUE_STATS })
  await maintenanceQueue.upsertJobScheduler(JOB_MEDICATION_GENERATE, { every: 600_000 }, { name: JOB_MEDICATION_GENERATE })
  await maintenanceQueue.upsertJobScheduler(JOB_MEDICATION_MISSED, { every: 60_000 }, { name: JOB_MEDICATION_MISSED })
  await maintenanceQueue.upsertJobScheduler(JOB_MEDICATION_REMINDERS, { every: 60_000 }, { name: JOB_MEDICATION_REMINDERS })
  await maintenanceQueue.upsertJobScheduler(JOB_LIFESTYLE_REMINDERS, { every: 60_000 }, { name: JOB_LIFESTYLE_REMINDERS })
  await maintenanceQueue.upsertJobScheduler(JOB_FILE_RECOVER, { every: 60_000 }, { name: JOB_FILE_RECOVER })
  await maintenanceQueue.upsertJobScheduler(JOB_FILE_ABANDONED, { every: 3_600_000 }, { name: JOB_FILE_ABANDONED })
  await maintenanceQueue.upsertJobScheduler(JOB_AUDIT_PARTITIONS, { pattern: '0 2 * * *', tz: 'Asia/Ho_Chi_Minh' }, { name: JOB_AUDIT_PARTITIONS })

  const relay = new OutboxRelay(prisma, eventsQueue, env.OUTBOX_POLL_MS, 100, emergencyQueue)
  relay.start()

  let lastBeat = Date.now()
  const beat = setInterval(() => (lastBeat = Date.now()), 5000)
  const health: Server = createServer((req, res) => {
    if (req.url === '/internal/queue-stats') {
      // Loopback only (the server binds 127.0.0.1). Counts and ages, never content.
      collectQueueStats(prisma, [eventsQueue, emergencyQueue]).then((st) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(st)), () => res.writeHead(503).end())
      return
    }
    if (req.url === '/internal/ops-status') {
      collectOpsStatus({ prisma, queues: [eventsQueue, emergencyQueue], store: scanDeps.store, scanner: scanDeps.scanner }).then((st) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(st)), () => res.writeHead(503).end())
      return
    }
    const alive = req.url === '/healthz' && Date.now() - lastBeat < 60_000 && eventsWorker.isRunning() && emergencyWorker.isRunning()
    res.writeHead(alive ? 200 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: alive ? 'ok' : 'unhealthy' }))
  })
  await new Promise<void>((resolve) => health.listen(env.WORKER_HEALTH_PORT, '127.0.0.1', resolve))
  log.info('worker started')

  const stop = async () => {
    clearInterval(beat)
    await relay.stop()
    await Promise.allSettled([eventsWorker.close(), emergencyWorker.close(), maintenanceWorker.close(), smsWorker.close()])
    await Promise.allSettled([eventsQueue.close(), emergencyQueue.close(), maintenanceQueue.close()])
    await new Promise<void>((resolve) => health.close(() => resolve()))
    await prisma.$disconnect()
    await connection.quit().catch(() => undefined)
  }
  return { stop, relay, eventsQueue, emergencyQueue, eventsWorker, emergencyWorker, smsWorker, deps, scanDeps, medDeps }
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
