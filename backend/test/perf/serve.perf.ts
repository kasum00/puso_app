import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'
import { CapturingSmsSender, startTestApp } from '../integration/helpers'

/**
 * Phase 30 load harness (NOT part of the regular suites; run with `npm run perf:serve`).
 * Boots the real API on PERF_PORT against the isolated test database, seeds SYNTHETIC users (+ fixture-ingested vitals) with
 * real signup, writes their bearer tokens to PERF_OUT/users.json, then serves until PERF_OUT/stop exists. k6 (perf/k6) drives it.
 * Seeding goes through the public API with per-user X-Forwarded-For so no rate limit is relaxed; the measured paths run with every limit intact.
 */
jest.setTimeout(3_600_000)
const OUT = process.env.PERF_OUT ?? path.join(process.cwd(), '.scratch_p30')
const PORT = Number(process.env.PERF_PORT ?? 3120)
const USERS = Number(process.env.PERF_USERS ?? 120)
const DAYS = Number(process.env.PERF_DAYS ?? 14)
const PASSWORD = 'đi chợ sáng mai 2026'
const sms = new CapturingSmsSender()
let app: NestExpressApplication

afterAll(async () => { await app?.close() })

it('serves a seeded API until PERF_OUT/stop appears', async () => {
  mkdirSync(OUT, { recursive: true }); rmSync(path.join(OUT, 'stop'), { force: true })
  app = await startTestApp({ sms, env: { HEALTH_INGEST_FIXTURE_MODE: true, ACCESS_TOKEN_TTL_SECONDS: 3600 } })
  const http = app.getHttpServer()
  const users: { token: string; userId: string }[] = []
  const t0 = Date.now()
  for (let i = 0; i < USERS; i++) {
    const phone = `+8479${String(randomInt(0, 100_000_000)).padStart(8, '0')}`; const ip = `10.${(i >> 8) & 255}.${i & 255}.${1 + (i % 250)}`
    const reg = await request(http).post('/api/v1/auth/register').set('X-Forwarded-For', ip).send({ fullName: `Synthetic ${i}`, phone, password: PASSWORD }).expect(202)
    const ver = await request(http).post('/api/v1/auth/otp/verify').set('X-Forwarded-For', ip).send({ challengeId: reg.body.challengeId, code: await sms.codeFor(phone) }).expect(200)
    const token = ver.body.accessToken as string
    await request(http).put('/api/v1/me/consents/device_data').set('Authorization', `Bearer ${token}`).send({ granted: true, textVersion: '0' }).expect(200)
    // fixture ingest: heart_rate hourly + spo2 every 4 h + blood_pressure 2/day for DAYS days
    const deviceId = randomUUID(); const now = Date.now(); const recs: unknown[] = []
    for (let h = 1; h <= DAYS * 24; h++) {
      const at = new Date(now - h * 3_600_000).toISOString()
      recs.push({ clientRecordId: `hr${h}`, metric: 'heart_rate', measuredAt: at, value: 60 + ((i + h) % 25) })
      if (h % 4 === 0) recs.push({ clientRecordId: `sp${h}`, metric: 'spo2', measuredAt: at, value: 95 + ((i + h) % 4) })
      if (h % 12 === 0) recs.push({ clientRecordId: `bp${h}`, metric: 'blood_pressure', measuredAt: at, value: 115 + ((i + h) % 20), value2: 75 + ((i + h) % 12) })
    }
    for (let k = 0; k < recs.length; k += 500) await request(http).post('/api/v1/ingest/batches').set('Authorization', `Bearer ${token}`).send({ batchId: randomUUID(), deviceId, records: recs.slice(k, k + 500) }).expect((r) => { if (r.status >= 300) throw new Error(`ingest ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`) })
    users.push({ token, userId: ver.body.user.id as string })
  }
  process.stdout.write(`[perf] seeded ${USERS} users, ${DAYS} days in ${Math.round((Date.now() - t0) / 1000)}s\n`)
  await app.listen(PORT, '0.0.0.0')
  writeFileSync(path.join(OUT, 'users.json'), JSON.stringify({ port: PORT, users, deviceHint: 'fixture' }))
  process.stdout.write(`[perf] READY on :${PORT}\n`)
  while (!existsSync(path.join(OUT, 'stop'))) await new Promise((r) => setTimeout(r, 1000))
})
