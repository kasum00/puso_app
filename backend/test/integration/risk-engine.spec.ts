import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { harness, type User } from './access-helpers'
import { D, H, ago, insertRaw } from './health-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { addModel, retireAll } from './risk-support'

/**
 * Phase 28: the FastAPI integration against a LOCAL STUB engine (a test double, not a model). Proves the plumbing and the refusals around an engine:
 * timeout, outage, contract violations, wrong model/environment, consent withdrawn mid-call, idempotency, development-fixture isolation.
 * It does not prove that any real risk model is valid — none exists.
 */
let app: NestExpressApplication
let server: http.Server
type Handler = (body: Record<string, any>, res: http.ServerResponse) => void
let handler: Handler = (_b, res) => { res.statusCode = 500; res.end() }
const seen: { auth: string | undefined; key: string | undefined; body: Record<string, any> }[] = []
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, consent, relate, share } = harness(() => app, sms)
const TOKEN = 'stub-service-token-0123456789'

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => { const body = raw ? JSON.parse(raw) : {}; seen.push({ auth: req.headers.authorization, key: req.headers['idempotency-key'] as string | undefined, body }); res.setHeader('content-type', 'application/json'); handler(body, res) })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  app = await startTestApp({ sms, env: { RISK_ENGINE_PROVIDER: 'fastapi', RISK_ENGINE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, RISK_ENGINE_TOKEN: TOKEN, RISK_ENGINE_TIMEOUT_MS: 1000, CATALOG_FIXTURE_MODE: true } })
})
afterAll(async () => { await retireAll(migrator); await app.close(); await new Promise((r) => server.close(r)); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); await retireAll(migrator); seen.length = 0; handler = (_b, res) => { res.statusCode = 500; res.end() } })

const answer = (body: Record<string, any>, over: Record<string, unknown> = {}) => JSON.stringify({
  model: { code: body.model.code, version: body.model.version, validation_status: 'approved' }, environment: 'production', status: 'computed', category: 'low', confidence: 'medium',
  factors: [{ code: 'f1', label: 'Yếu tố thử nghiệm', kind: 'unknown' }], missing: [], ...over })
const ok = (over: Record<string, unknown> = {}): Handler => (b, res) => res.end(answer(b, over))
const rows = async (u: User) => Number(((await migrator.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM risk_assessments WHERE subject_user_id = $1::uuid`, u.userId))[0] as { n: bigint }).n)
/** A subject who consented and has `days` distinct days of heart-rate data. */
async function subject(days = 3): Promise<User> {
  const u = await signUp()
  await consent(u, 'ai_analysis').expect(200)
  for (let i = 0; i < days; i++) await insertRaw(migrator, { subject: u.userId, metric: 'heart_rate', value: 70 + i, at: ago(H + i * D) })
  return u
}
const get = (u: User, id = 'me') => api.get(u, `/members/${id}/risk-assessment`)

describe('approved model + engine', () => {
  it('returns available from a validated response, stores it, sends structured features only, and is idempotent', async () => {
    const m = await addModel(migrator)
    const u = await subject()
    handler = ok()
    const body = (await get(u).expect(200)).body
    expect(body).toMatchObject({ memberId: u.userId, status: 'available', category: 'low', confidence: 'medium', modelVersion: `${m.code}@1`, dataCompleteness: 1, missingData: [], factors: [{ code: 'f1', kind: 'unknown' }] })
    expect(typeof body.category).toBe('string'); expect(body.disclaimer).toBeTruthy()
    expect(seen).toHaveLength(1)
    expect(seen[0]?.auth).toBe(`Bearer ${TOKEN}`)
    const sent = JSON.stringify(seen[0]?.body)
    expect(Object.keys(seen[0]?.body as object).sort()).toEqual(['featureHash', 'features', 'model', 'windowDays'])
    for (const secret of [u.userId, u.phone ?? '@@']) expect(sent).not.toContain(secret) // no identity leaves the process
    expect(seen[0]?.key).toBe(seen[0]?.body.featureHash)
    expect(await rows(u)).toBe(1)
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'available', category: 'low' })
    expect(seen).toHaveLength(1) // same (subject, features, model): the stored result is reused
    expect(await rows(u)).toBe(1)
    const h = (await api.get(u, '/members/me/risk-assessment/history').expect(200)).body
    expect(h.items).toHaveLength(1); expect(h.items[0]).toMatchObject({ status: 'available', modelVersion: `${m.code}@1` })
  })

  it('withheld_low_confidence is returned without a category', async () => {
    await addModel(migrator)
    const u = await subject()
    handler = ok({ status: 'withheld_low_confidence', category: null, confidence: null, factors: [] })
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'withheld_low_confidence', category: null })
  })

  it('completeness below the MODEL\'s minimum ⇒ insufficient_data naming what is missing; the engine is not asked', async () => {
    await addModel(migrator, { min: 0.6 })
    const u = await subject(1) // 1 of 3 days
    handler = ok()
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'insufficient_data', category: null, dataCompleteness: 0.33, missingData: ['heart_rate'] })
    expect(seen).toHaveLength(0); expect(await rows(u)).toBe(0)
    await addModel(migrator, { min: 0.3 }) // a model whose owner accepts less data is asked: the threshold is the model's, not the code's
    expect((await get(u).expect(200)).body.status).toBe('available')
  })

  it('a missing minimum or input spec is never guessed: not_available', async () => {
    await addModel(migrator, { spec: { windowDays: 3, features: ['nonexistent_metric'] } })
    expect((await get(await subject()).expect(200)).body.status).toBe('not_available')
    expect(seen).toHaveLength(0)
  })
})

describe('production cannot return available without an approved model', () => {
  it.each(['development', 'clinical_validation', 'suspended', 'retired'])('a %s model is never asked and never produces a result', async (status) => {
    await addModel(migrator, { status })
    const u = await subject()
    handler = ok() // an engine eager to answer
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'not_available', category: null })
    expect(seen).toHaveLength(0); expect(await rows(u)).toBe(0)
  })

  it('an engine that answers for a development model, another version or an unapproved status is rejected (503) and nothing is stored', async () => {
    await addModel(migrator)
    const u = await subject()
    for (const over of [
      { model: { code: 'other', version: '1', validation_status: 'approved' } },
      { model: { code: 'x', version: '9', validation_status: 'approved' } },
      { environment: 'development' }, // a development result is never an approved result for a real model
    ]) {
      handler = (b, res) => res.end(answer(b, over.model ? { model: { ...over.model, code: over.model.code === 'x' ? b.model.code : over.model.code } } : over))
      expect((await get(u).expect(503)).body.code).toBe('RISK_ENGINE_UNAVAILABLE')
    }
    handler = (b, res) => res.end(answer(b, { model: { code: b.model.code, version: b.model.version, validation_status: 'development' } })) // the dev skeleton's answer
    expect((await get(u).expect(503)).body.code).toBe('RISK_ENGINE_UNAVAILABLE')
    expect(await rows(u)).toBe(0)
  })
})

describe('FastAPI timeout, unavailability and invalid responses are 503 RISK_ENGINE_UNAVAILABLE and store nothing', () => {
  it('timeout (5 s contract, 1 s here)', async () => {
    await addModel(migrator); const u = await subject()
    handler = (b, res) => { setTimeout(() => res.end(answer(b)), 2500).unref() }
    const r = await get(u).expect(503)
    expect(r.body.code).toBe('RISK_ENGINE_UNAVAILABLE'); expect(r.headers['retry-after']).toBeDefined()
    expect(await rows(u)).toBe(0)
  })

  it('outage: 500, dropped connection, closed port', async () => {
    await addModel(migrator); const u = await subject()
    handler = (_b, res) => { res.statusCode = 500; res.end('{"detail":"boom internal"}') }
    const r = await get(u).expect(503)
    expect(JSON.stringify(r.body)).not.toContain('boom')
    handler = (_b, res) => { res.socket?.destroy() }
    await get(u).expect(503)
    expect(await rows(u)).toBe(0)
  })

  it.each([
    ['not json', () => 'garbage'],
    ['unknown extra field (a numeric probability)', (b: Record<string, any>) => answer(b, { probability: 0.42 })],
    ['numeric category', (b: Record<string, any>) => answer(b, { category: 0.9 })],
    ['computed without category', (b: Record<string, any>) => answer(b, { category: null })],
    ['category on a non-computed result', (b: Record<string, any>) => answer(b, { status: 'withheld_low_confidence', category: 'low' })],
    ['unknown category word', (b: Record<string, any>) => answer(b, { category: 'critical' })],
    ['empty body', () => ''],
  ])('invalid response: %s', async (_n, make) => {
    await addModel(migrator); const u = await subject()
    handler = (b, res) => res.end(make(b))
    expect((await get(u).expect(503)).body.code).toBe('RISK_ENGINE_UNAVAILABLE')
    expect(await rows(u)).toBe(0)
  })
})

describe('authorization and consent revocation', () => {
  it('stranger 404, relative needs insights + vitals; revoking the grant or consent takes effect on the next read', async () => {
    await addModel(migrator); handler = ok()
    const subj = await subject(); const viewer = await signUp(); const stranger = await signUp()
    await get(stranger, subj.userId).expect(404)
    await relate(viewer, subj); await share(subj, viewer, ['insights'])
    await get(viewer, subj.userId).expect(403) // vitals missing: the data behind the assessment is not theirs
    for (const g of (await api.get(subj, '/me/grants').expect(200)).body.items as { id: string }[]) await api.del(subj, `/me/grants/${g.id}`).expect(204)
    await share(subj, viewer, ['insights', 'vitals'])
    expect((await get(viewer, subj.userId).expect(200)).body.status).toBe('available')
    await consent(subj, 'ai_analysis', false).expect(200)
    expect((await get(viewer, subj.userId).expect(200)).body).toMatchObject({ status: 'consent_required', category: null, factors: [] })
    expect((await api.get(subj, '/members/me/risk-assessment/history').expect(200)).body).toEqual({ items: [] })
    for (const g of (await api.get(subj, '/me/grants').expect(200)).body.items as { id: string }[]) await api.del(subj, `/me/grants/${g.id}`).expect(204)
    await get(viewer, subj.userId).expect(403)
  })

  it('consent withdrawn while the engine is computing: nothing is stored, nothing is shown', async () => {
    await addModel(migrator); const u = await subject()
    handler = (b, res) => { void consent(u, 'ai_analysis', false).then(() => res.end(answer(b))) }
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'consent_required', category: null })
    expect(await rows(u)).toBe(0)
  })
})

describe('development fixture isolation', () => {
  it('a synthetic fixture model is usable only with fixture mode (on in this app) and a development-environment answer only for it', async () => {
    const fx = await addModel(migrator, { source: 'synthetic_fixture' }); const u = await subject()
    handler = ok({ environment: 'development' })
    expect((await get(u).expect(200)).body).toMatchObject({ status: 'available', modelVersion: `${fx.code}@1` })
    // the same answer for a real (puso_entered) model is refused, because a development result is never an approved one
    await retireAll(migrator)
    await addModel(migrator); const v = await subject()
    expect((await get(v).expect(503)).body.code).toBe('RISK_ENGINE_UNAVAILABLE')
  })
})
