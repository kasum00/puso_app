import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { loadEnv } from '../../src/config/env'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 26: synthetic fixtures are isolated from production. This app runs WITHOUT CATALOG_FIXTURE_MODE (the production setting), so a
 * fixture row that exists in the database must be invisible everywhere, and the real registries answer "empty", not an error.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api } = harness(() => app, sms)

beforeAll(async () => { app = await startTestApp({ sms, env: { CATALOG_FIXTURE_MODE: false } }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

it('fixture providers, doctors and programmes are invisible and unusable without CATALOG_FIXTURE_MODE', async () => {
  const [p] = await migrator.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO healthcare_providers (name, provider_type, accepts_online_booking, source) VALUES ('Fixture không hiển thị', 'clinic', true, 'synthetic_fixture') RETURNING id::text`)
  const [d] = await migrator.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO doctors (provider_id, full_name, specialty, source) VALUES ($1::uuid, 'BS Fixture', 'Nội', 'synthetic_fixture') RETURNING id::text`, (p as { id: string }).id)
  const plan = [{ week: 1, actions: [{ id: randomUUID(), title: 'x' }] }]
  const [g] = await migrator.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO prevention_programs (code, title, total_weeks, plan, content_status, clinical_owner, approved_at, source) VALUES ($1, 't', 1, $2::jsonb, 'approved', 'owner', now(), 'synthetic_fixture') RETURNING id::text`, `iso-${randomUUID().slice(0, 8)}`, JSON.stringify(plan))
  const pid = (p as { id: string }).id; const did = (d as { id: string }).id; const gid = (g as { id: string }).id
  const u = await signUp()
  expect((await api.get(u, '/providers?limit=100').expect(200)).body.items.some((x: { id: string }) => x.id === pid)).toBe(false)
  await api.get(u, `/providers/${pid}`).expect(404)
  await api.get(u, `/doctors/${did}`).expect(404)
  expect((await api.get(u, '/doctors?limit=100').expect(200)).body.items.some((x: { id: string }) => x.id === did)).toBe(false)
  expect((await api.get(u, '/programs').expect(200)).body.items.some((x: { id: string }) => x.id === gid)).toBe(false)
  await api.get(u, `/programs/${gid}`).expect(404)
  await api.keyed(u, `/programs/${gid}/enrollments`, { memberId: 'me', consentConfirmed: true }).expect(404)
  expect((await api.keyed(u, '/appointments', { memberId: 'me', providerId: pid, startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString() })).status).toBe(422) // unknown provider
})

it('the environment check refuses fixture mode in staging and production', () => {
  for (const nodeEnv of ['production', 'staging']) {
    expect(() => loadEnv({ ...process.env, NODE_ENV: nodeEnv, CATALOG_FIXTURE_MODE: 'true' })).toThrow()
  }
})
