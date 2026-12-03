import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'
import { PrismaClient } from '@prisma/client'
import { calls, holdNextRequest, startTestApp, USER_A, USER_B } from './helpers'

let app: NestExpressApplication
const db = new PrismaClient()

beforeAll(async () => {
  app = await startTestApp()
})
afterAll(async () => {
  await app.close()
  await db.$disconnect()
})
beforeEach(async () => {
  calls.count = 0
  await db.idempotencyKey.deleteMany()
})

const ORDERS = '/api/v1/test-fixtures/orders'

describe('health probes', () => {
  it('GET /healthz is live and outside /api/v1', async () => {
    await request(app.getHttpServer()).get('/healthz').expect(200, { status: 'ok' })
    await request(app.getHttpServer()).get('/api/v1/healthz').expect(404)
  })

  it('GET /readyz reports database and redis without internals', async () => {
    const res = await request(app.getHttpServer()).get('/readyz').expect(200)
    expect(res.body).toEqual({ status: 'ready', checks: { database: 'up', redis: 'up' } })
  })
})

describe('HTTP baseline', () => {
  it('unknown routes return problem+json 404 with requestId', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404)
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(res.body).toMatchObject({ status: 404, code: 'NOT_FOUND', instance: '/api/v1/does-not-exist' })
    expect(res.body.requestId).toBe(res.headers['x-request-id'])
  })

  it('sets security headers and no-store on API responses', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['x-powered-by']).toBeUndefined()
  })

  it('propagates a well-formed X-Request-Id and replaces a malformed one', async () => {
    const ok = await request(app.getHttpServer()).get('/healthz').set('X-Request-Id', 'trace-12345678')
    expect(ok.headers['x-request-id']).toBe('trace-12345678')
    const bad = await request(app.getHttpServer()).get('/healthz').set('X-Request-Id', '<script>')
    expect(bad.headers['x-request-id']).not.toBe('<script>')
  })

  it('malformed JSON → 422 VALIDATION_FAILED', async () => {
    const res = await request(app.getHttpServer()).post(ORDERS).set('Content-Type', 'application/json').send('{bad').expect(422)
    expect(res.body.code).toBe('VALIDATION_FAILED')
  })

  it('body over 1 MB → 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(app.getHttpServer()).post(ORDERS).set('Content-Type', 'application/json').send(JSON.stringify({ item: 'x'.repeat(1_100_000) })).expect(413)
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('CORS allows only the configured origin', async () => {
    const allowed = await request(app.getHttpServer()).options(ORDERS).set('Origin', process.env.APP_ORIGIN as string).set('Access-Control-Request-Method', 'POST')
    expect(allowed.headers['access-control-allow-origin']).toBe(process.env.APP_ORIGIN)
    const denied = await request(app.getHttpServer()).options(ORDERS).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST')
    expect(denied.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('Idempotency-Key', () => {
  const post = (user: string, key: string | null, body: object) => {
    const r = request(app.getHttpServer()).post(ORDERS).set('x-test-user', user)
    return (key ? r.set('Idempotency-Key', key) : r).send(body)
  }

  it('requires an authenticated principal', async () => {
    const res = await request(app.getHttpServer()).post(ORDERS).set('Idempotency-Key', 'key-00000001').send({}).expect(401)
    expect(res.body.code).toBe('UNAUTHENTICATED')
  })

  it('requires a well-formed key', async () => {
    expect((await post(USER_A, null, {}).expect(422)).body.errors[0].path).toBe('header.Idempotency-Key')
    await post(USER_A, 'short', {}).expect(422)
    expect(calls.count).toBe(0)
  })

  it('replays the stored response for the same key and body without re-running the handler', async () => {
    const first = await post(USER_A, 'key-replay-0001', { item: 'a' }).expect(201)
    const second = await post(USER_A, 'key-replay-0001', { item: 'a' }).expect(201)
    expect(second.body).toEqual(first.body)
    expect(second.headers['idempotent-replayed']).toBe('true')
    expect(calls.count).toBe(1)
  })

  it('respects @HttpCode and empty bodies on replay', async () => {
    await request(app.getHttpServer()).post('/api/v1/test-fixtures/actions').set('x-test-user', USER_A).set('Idempotency-Key', 'key-action-0001').send({}).expect(202)
    const again = await request(app.getHttpServer()).post('/api/v1/test-fixtures/actions').set('x-test-user', USER_A).set('Idempotency-Key', 'key-action-0001').send({}).expect(202)
    expect(again.headers['idempotent-replayed']).toBe('true')
    expect(calls.count).toBe(1)
  })

  it('same key with a different body → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    await post(USER_A, 'key-reuse-00001', { item: 'a' }).expect(201)
    const res = await post(USER_A, 'key-reuse-00001', { item: 'b' }).expect(422)
    expect(res.body.code).toBe('IDEMPOTENCY_KEY_REUSED')
  })

  it('keys are scoped per user', async () => {
    await post(USER_A, 'key-shared-0001', { item: 'a' }).expect(201)
    const b = await post(USER_B, 'key-shared-0001', { item: 'a' }).expect(201)
    expect(b.body.by).toBe(USER_B)
    expect(calls.count).toBe(2)
  })

  it('a failed request releases the key so the client can retry', async () => {
    const failed = await post(USER_A, 'key-retry-00001', { item: 'a', fail: true }).expect(409)
    expect(failed.body.code).toBe('SLOT_TAKEN')
    expect(await db.idempotencyKey.count()).toBe(0)
    await post(USER_A, 'key-retry-00001', { item: 'a', fail: true }).expect(409)
    expect(calls.count).toBe(2)
  })

  it('a concurrent duplicate while the first is running → 409 IDEMPOTENCY_IN_PROGRESS', async () => {
    const release = holdNextRequest()
    const first = post(USER_A, 'key-concurrent-1', { item: 'a' }).then((r) => r)
    // wait until the first request has reserved the key
    for (let i = 0; i < 50 && (await db.idempotencyKey.count()) === 0; i++) await new Promise((r) => setTimeout(r, 20))
    const dup = await post(USER_A, 'key-concurrent-1', { item: 'a' }).expect(409)
    expect(dup.body.code).toBe('IDEMPOTENCY_IN_PROGRESS')
    release()
    expect((await first).status).toBe(201)
    expect(calls.count).toBe(1)
  })

  it('an expired key is treated as new', async () => {
    await post(USER_A, 'key-expired-001', { item: 'a' }).expect(201)
    await db.idempotencyKey.updateMany({ data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } })
    const res = await post(USER_A, 'key-expired-001', { item: 'b' }).expect(201)
    expect(res.headers['idempotent-replayed']).toBeUndefined()
    expect(calls.count).toBe(2)
  })
})
