import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { loadEnv } from '../../src/config/env'
import { LLM_GATEWAY } from '../../src/modules/ai'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 27: the default (and only production-safe) configuration has NO LLM provider. Every answer path must say so truthfully:
 * no canned reply is ever dressed up as AI. Also covers the environment guards and fixture isolation of insight templates.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent } = harness(() => app, sms)

beforeAll(async () => { app = await startTestApp({ sms, env: { LLM_PROVIDER: 'none', CATALOG_FIXTURE_MODE: false } }) })
afterAll(async () => { await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear() })

it('with no provider, conversations are 503 AI_UNAVAILABLE after authorization and nothing is stored', async () => {
  const u = await signUp()
  expect((await api.post(u, '/ai/conversations', {}).expect(403)).body.code).toBe('CONSENT_REQUIRED') // authorization first
  await consent(u, 'ai_analysis').expect(200)
  expect((await api.post(u, '/ai/conversations', {}).expect(503)).body.code).toBe('AI_UNAVAILABLE')
  expect(Number(((await migrator.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ai_conversations WHERE owner_user_id = $1::uuid`, u.userId))[0] as { n: bigint }).n)).toBe(0)
})

it('a conversation that predates the outage answers 503, except the fixed emergency text', async () => {
  const u = await signUp()
  await consent(u, 'ai_analysis').expect(200)
  const [c] = await migrator.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO ai_conversations (owner_user_id, subject_user_id, expires_at) VALUES ($1::uuid, $1::uuid, now() + interval '30 days') RETURNING id::text`, u.userId)
  const id = (c as { id: string }).id
  expect((await api.keyed(u, `/ai/conversations/${id}/messages`, { text: 'xin chào' }).expect(503)).body.code).toBe('AI_UNAVAILABLE')
  const e = (await api.keyed(u, `/ai/conversations/${id}/messages`, { text: 'tôi bị nói khó và méo miệng' }).expect(201)).body
  expect(e).toMatchObject({ safety: { flag: 'emergency_redirect' }, generator: { kind: 'static_safety' } })
  expect(e.text).toContain('115')
})

it('the registered gateway is the unconfigured one; insight templates marked as fixtures are invisible', async () => {
  expect((app.get(LLM_GATEWAY) as { configured: boolean }).configured).toBe(false)
  const u = await signUp()
  await consent(u, 'ai_analysis').expect(200)
  await migrator.$executeRawUnsafe(`INSERT INTO insight_templates (code, version, rule, text_template, content_status, clinical_owner, approved_at, source) VALUES ('fx-hidden', 1, '{"metric":"heart_rate","windowDays":7,"minDays":1,"deltaThreshold":1}', 't', 'approved', 'owner', now(), 'synthetic_fixture') ON CONFLICT DO NOTHING`)
  expect((await api.get(u, '/members/me/insights/latest').expect(200)).body).toMatchObject({ status: 'not_available', text: null })
})

it('the environment check refuses the canned test adapter in staging/production', () => {
  for (const nodeEnv of ['production', 'staging']) expect(() => loadEnv({ ...process.env, NODE_ENV: nodeEnv, LLM_PROVIDER: 'test_deterministic' })).toThrow()
  expect(loadEnv({ ...process.env, LLM_PROVIDER: 'none' }).LLM_PROVIDER).toBe('none')
  expect(loadEnv({ ...process.env }).AI_EXTERNAL_TRANSMISSION_APPROVED).toBe(false)
})
