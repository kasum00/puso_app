import net from 'node:net'
import type { Redis } from 'ioredis'
import { loadEnv } from '../../src/config/env'
import { createApp } from '../../src/bootstrap'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { REDIS } from '../../src/infra/redis/redis'
import { SmsDispatcher } from '../../src/infra/sms/sms-queue'
import { OtpService } from '../../src/modules/auth/otp.service'
import { startWorker } from '../../src/worker'
import { CapturingSmsSender } from './helpers'

/** Graceful shutdown (Phase 19.1 hardening): SIGTERM handlers call exactly these close paths. */
jest.setTimeout(30_000)

const portOpen = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(port, '127.0.0.1')
    s.once('connect', () => (s.destroy(), resolve(true)))
    s.once('error', () => resolve(false))
  })

it('API: app.close() stops accepting connections and releases Redis', async () => {
  const app = await createApp(loadEnv())
  await app.listen(0, '127.0.0.1')
  const port = (app.getHttpServer().address() as net.AddressInfo).port
  const res = await fetch(`http://127.0.0.1:${port}/healthz`)
  expect(res.status).toBe(200)
  const redis = app.get<Redis>(REDIS)
  const t = Date.now()
  await app.close()
  expect(Date.now() - t).toBeLessThan(5000)
  expect(await portOpen(port)).toBe(false)
  expect(redis.status).toBe('end')
})

it('worker: stop() lets an in-flight SMS job finish, then closes queues, health server and connections', async () => {
  const base = loadEnv()
  const env = { ...base, QUEUE_PREFIX: `${base.QUEUE_PREFIX}-shutdown`, WORKER_HEALTH_PORT: 3902 }
  const sender = new CapturingSmsSender()
  sender.delayMs = 800
  const worker = await startWorker(env, undefined, sender)
  expect(await portOpen(3902)).toBe(true)

  // Enqueue through the API's own dispatcher so the job is exactly what production sends.
  const api = await createApp(env)
  await api.init()
  try {
    const { challenge, job } = await api.get(OtpService).create({ phone: '+84909990001', userId: null, purpose: 'recovery', delivery: 'code', ipHash: 'shutdown-test' })
    await api.get(OtpService).enqueue(job)
    const queue = api.get(SmsDispatcher).queue
    for (let i = 0; i < 200 && (await queue.getActiveCount()) === 0; i++) await new Promise((r) => setTimeout(r, 10))
    expect(await queue.getActiveCount()).toBe(1)

    const t = Date.now()
    await worker.stop()
    expect(Date.now() - t).toBeLessThan(10_000)
    expect(sender.sent).toHaveLength(1) // the job was not abandoned mid-way
    const row = await api.get(PrismaService).otpChallenge.findUniqueOrThrow({ where: { id: challenge.id } })
    expect(row.deliveryStatus).toBe('dev_logged')
    expect(await portOpen(3902)).toBe(false)
  } finally {
    await api.close()
  }
})
