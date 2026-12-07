import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { loadEnv } from '../../src/config/env'
import { RISK_ENGINE } from '../../src/modules/risk'
import { harness } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { addModel, retireAll } from './risk-support'

/**
 * Phase 28, default configuration: NO risk engine, fixtures off (what production is today). The answer is `not_available` whatever the registry holds.
 * Also the database guarantees: results only from approved models, model version integrity.
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)

beforeAll(async () => { app = await startTestApp({ sms, env: { RISK_ENGINE_PROVIDER: 'none', CATALOG_FIXTURE_MODE: false } }) })
afterAll(async () => { await retireAll(migrator); await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); await retireAll(migrator) })

const rejects = (sql: string, ...p: unknown[]) => expect(migrator.$executeRawUnsafe(sql, ...p)).rejects.toThrow()
const insertAssessment = (subject: string, modelId: string, completeness = 1, status = 'computed') =>
  migrator.$executeRawUnsafe(`INSERT INTO risk_assessments (subject_user_id, model_version_id, status, category, confidence, data_completeness, input_window, input_refs)
    VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, tstzrange(now() - interval '3 days', now()), '{}'::jsonb)`, subject, modelId, status, status === 'computed' ? 'low' : null, status === 'computed' ? 'low' : null, completeness)

describe('truthful defaults', () => {
  it('with no engine and no approved model the answer is not_available — with a disclaimer and no number', async () => {
    const u = await signUp()
    await consent(u, 'ai_analysis').expect(200)
    const body = (await api.get(u, '/members/me/risk-assessment').expect(200)).body
    expect(body).toEqual({ memberId: u.userId, status: 'not_available', category: null, modelVersion: null, computedAt: null, dataCompleteness: null, confidence: null, missingData: [], factors: [], disclaimer: expect.any(String) })
    expect((await api.get(u, '/members/me/risk-assessment/history').expect(200)).body).toEqual({ items: [] })
  })

  it('an approved model without a configured engine is still not_available (nothing is computed in-process)', async () => {
    const u = await signUp()
    await consent(u, 'ai_analysis').expect(200)
    await addModel(migrator)
    expect(((app.get(RISK_ENGINE)) as { configured: boolean }).configured).toBe(false)
    expect((await api.get(u, '/members/me/risk-assessment').expect(200)).body).toMatchObject({ status: 'not_available', category: null, modelVersion: null })
  })

  it('without ai_analysis consent: consent_required, and history is not served', async () => {
    const u = await signUp()
    expect((await api.get(u, '/members/me/risk-assessment').expect(200)).body).toMatchObject({ status: 'consent_required', category: null })
    expect((await api.get(u, '/members/me/risk-assessment/history').expect(200)).body).toEqual({ items: [] })
  })

  it('authorization: stranger 404, relative without scope 403, with insights + vitals allowed (audited as a non-self read)', async () => {
    const viewer = await signUp(); const subject = await signUp(); const stranger = await signUp()
    await consent(subject, 'ai_analysis').expect(200)
    expect((await api.get(stranger, `/members/${subject.userId}/risk-assessment`).expect(404)).body.code).toBe('NOT_FOUND')
    await relate(viewer, subject); await share(subject, viewer, ['summary'])
    expect((await api.get(viewer, `/members/${subject.userId}/risk-assessment`).expect(403)).body.code).toBe('PERMISSION_DENIED')
    await api.get(viewer, `/members/${subject.userId}/risk-assessment/history`).expect(403)
    for (const g of (await api.get(subject, '/me/grants').expect(200)).body.items as { id: string }[]) await api.del(subject, `/me/grants/${g.id}`).expect(204)
    await share(subject, viewer, ['insights', 'vitals'])
    expect((await api.get(viewer, `/members/${subject.userId}/risk-assessment`).expect(200)).body.status).toBe('not_available')
    const [n] = await migrator.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM audit_logs WHERE actor_user_id = $1::uuid AND subject_user_id = $2::uuid AND action = 'data.risk_assessment.read'`, viewer.userId, subject.userId)
    expect(Number((n as { n: bigint }).n)).toBeGreaterThanOrEqual(1)
  })
})

describe('database: only approved models may produce a result', () => {
  it.each(['development', 'clinical_validation', 'suspended', 'retired'])('refuses an assessment from a %s model', async (status) => {
    const u = await signUp()
    const m = await addModel(migrator, { status })
    await expect(insertAssessment(u.userId, m.id)).rejects.toThrow(/approved model/)
    expect(Number(((await migrator.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM risk_assessments WHERE subject_user_id = $1::uuid`, u.userId))[0] as { n: bigint }).n)).toBe(0)
  })

  it('accepts one from an approved model only with the completeness its owner required; append-only', async () => {
    const u = await signUp()
    const m = await addModel(migrator, { min: 0.6 })
    await expect(insertAssessment(u.userId, m.id, 0.59)).rejects.toThrow(/completeness/)
    await insertAssessment(u.userId, m.id, 0.6)
    await expect(insertAssessment(u.userId, '00000000-0000-4000-8000-000000000000')).rejects.toThrow()
    await rejects(`UPDATE risk_assessments SET category = 'elevated' WHERE subject_user_id = $1::uuid`, u.userId)
    await rejects(`DELETE FROM risk_assessments WHERE subject_user_id = $1::uuid`, u.userId)
    await expect(insertAssessment(u.userId, m.id, 1, 'insufficient_data')).resolves.toBeDefined() // a truthful non-result is storable, but never carries a category
    await rejects(`INSERT INTO risk_assessments (subject_user_id, model_version_id, status, category, data_completeness, input_window, input_refs) VALUES ($1::uuid, $2::uuid, 'insufficient_data', 'low', 1, tstzrange(now(), now()), '{}')`, u.userId, m.id)
  })

  it('a model that is later suspended stops accepting results', async () => {
    const u = await signUp()
    const m = await addModel(migrator)
    await insertAssessment(u.userId, m.id)
    await migrator.$executeRawUnsafe(`UPDATE risk_model_versions SET validation_status = 'suspended' WHERE id = $1::uuid`, m.id)
    await expect(insertAssessment(u.userId, m.id)).rejects.toThrow(/approved model/)
  })

  it('the API role can read the registry and append assessments, but never write the registry or change results', async () => {
    const [p] = await migrator.$queryRawUnsafe<Record<string, boolean>[]>(`SELECT
      has_table_privilege('puso_app','risk_model_versions','SELECT') AS m_sel, has_table_privilege('puso_app','risk_model_versions','INSERT') AS m_ins, has_table_privilege('puso_app','risk_model_versions','UPDATE') AS m_upd, has_table_privilege('puso_app','risk_model_versions','DELETE') AS m_del,
      has_table_privilege('puso_app','risk_assessments','INSERT') AS a_ins, has_table_privilege('puso_app','risk_assessments','UPDATE') AS a_upd, has_table_privilege('puso_app','risk_assessments','DELETE') AS a_del`)
    expect(p).toEqual({ m_sel: true, m_ins: false, m_upd: false, m_del: false, a_ins: true, a_upd: false, a_del: false })
  })
})

describe('model version integrity', () => {
  it('(code, version) is unique', async () => {
    const m = await addModel(migrator, { status: 'development' })
    await rejects(`INSERT INTO risk_model_versions (code, version, kind, source) VALUES ($1, '1', 'rules', 'puso_entered')`, m.code)
  })

  it('approval requires owner, model card, minimum completeness, input spec and date', async () => {
    const m = await addModel(migrator, { status: 'clinical_validation' })
    await rejects(`UPDATE risk_model_versions SET validation_status = 'approved' WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET validation_status = 'approved', clinical_owner = 'o', model_card_ref = 'c', approved_at = now() WHERE id = $1::uuid`, m.id) // no completeness / spec
    await migrator.$executeRawUnsafe(`UPDATE risk_model_versions SET validation_status = 'approved', clinical_owner = 'o', model_card_ref = 'c', min_data_completeness = 0.5, input_spec = '{"windowDays":3,"features":["heart_rate"]}', approved_at = now() WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET min_data_completeness = 0 WHERE id = $1::uuid`, m.id) // CHECK: must be > 0
  })

  it('transitions are one-way: development cannot jump to approved; approved content is frozen; retired is final', async () => {
    const dev = await addModel(migrator, { status: 'development' })
    await rejects(`UPDATE risk_model_versions SET validation_status = 'approved', clinical_owner = 'o', model_card_ref = 'c', min_data_completeness = 0.5, input_spec = '{}', approved_at = now() WHERE id = $1::uuid`, dev.id)
    const m = await addModel(migrator)
    await rejects(`UPDATE risk_model_versions SET min_data_completeness = 0.1 WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET version = '2' WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET input_spec = '{"windowDays":1,"features":["heart_rate"]}' WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET source = 'synthetic_fixture' WHERE id = $1::uuid`, m.id)
    await rejects(`DELETE FROM risk_model_versions WHERE id = $1::uuid`, m.id)
    await migrator.$executeRawUnsafe(`UPDATE risk_model_versions SET validation_status = 'retired' WHERE id = $1::uuid`, m.id)
    await rejects(`UPDATE risk_model_versions SET validation_status = 'approved' WHERE id = $1::uuid`, m.id)
    await migrator.$executeRawUnsafe(`DELETE FROM risk_model_versions WHERE id = $1::uuid`, dev.id) // a never-approved draft may be discarded
  })

  it('a model that left development cannot be deleted', async () => {
    const m = await addModel(migrator, { status: 'development' })
    await migrator.$executeRawUnsafe(`UPDATE risk_model_versions SET validation_status = 'clinical_validation' WHERE id = $1::uuid`, m.id)
    await rejects(`DELETE FROM risk_model_versions WHERE id = $1::uuid`, m.id)
  })
})

describe('configuration guards', () => {
  it('the risk engine must be on the private network unless external transmission was approved; fastapi needs url + token', () => {
    const base = { ...process.env, RISK_ENGINE_PROVIDER: 'fastapi', RISK_ENGINE_TOKEN: 'x'.repeat(16) }
    expect(() => loadEnv({ ...base, RISK_ENGINE_URL: undefined })).toThrow()
    expect(() => loadEnv({ ...base, RISK_ENGINE_URL: 'https://risk.example.com' })).toThrow()
    expect(loadEnv({ ...base, RISK_ENGINE_URL: 'http://risk-engine:8000' }).RISK_ENGINE_PROVIDER).toBe('fastapi')
    expect(loadEnv({ ...base, RISK_ENGINE_URL: 'https://risk.example.com', AI_EXTERNAL_TRANSMISSION_APPROVED: 'true' }).RISK_ENGINE_PROVIDER).toBe('fastapi')
    expect(loadEnv({ ...process.env }).RISK_ENGINE_PROVIDER).toBe('none')
    expect(loadEnv({ ...process.env }).PURGE_AI_CONVERSATIONS_ENABLED).toBe(false) // Phase 27 carry-over: automatic purge is off until a retention policy is approved
  })

  it('synthetic fixture models are invisible when fixtures are off, even if approved', async () => {
    const u = await signUp()
    await consent(u, 'ai_analysis').expect(200)
    await addModel(migrator, { source: 'synthetic_fixture' })
    expect((await api.get(u, '/members/me/risk-assessment').expect(200)).body.status).toBe('not_available')
  })
})
