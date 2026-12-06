import { OPENAPI_REQUEST_BODIES, openApiSchemaOf } from '../../src/contract/request-bodies'
import { ERROR_CODES } from '../../src/common/errors/error-codes'
import { Contract, type Exchange } from '../support/contract'

/**
 * BD-27: openapi.yaml is hand-maintained but cannot silently drift.
 *  - request-body components must equal the JSON Schema of the zod schemas that validate them;
 *  - the exchange validator used by the integration tests must reject contract violations.
 */
const c = new Contract()
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: `https://docs.puso.vn/errors/${code.toLowerCase()}`, title: 't', status, code, instance: '/x', requestId: 'r', ...extra })
const x = (over: Partial<Exchange>): Exchange => ({ method: 'POST', url: '/api/v1/auth/login', requestBody: { login: '0901234567', password: 'pw' }, status: 401, headers: { 'content-type': 'application/problem+json; charset=utf-8' }, body: problem(401, 'INVALID_CREDENTIALS'), ...over })

describe('openapi.yaml ↔ zod request schemas', () => {
  it.each(Object.entries(OPENAPI_REQUEST_BODIES))('%s matches its zod schema (run `npm run openapi:sync` if not)', (name, schema) => {
    expect(c.spec.components.schemas[name]).toEqual(openApiSchemaOf(schema))
  })

  it('every implemented operation with a body references a zod-backed component, and every component is used', () => {
    const used = new Set<string>()
    for (const o of c.implemented) {
      const ref: string | undefined = o.op.requestBody?.content?.['application/json']?.schema?.$ref
      if (!o.op.requestBody) continue
      expect(ref).toMatch(/^#\/components\/schemas\//)
      const name = (ref as string).split('/').pop() as string
      expect(Object.keys(OPENAPI_REQUEST_BODIES)).toContain(name)
      used.add(name)
    }
    expect([...used].sort()).toEqual(Object.keys(OPENAPI_REQUEST_BODIES).sort())
  })

  it('every implemented error response is problem+json and every 429/423 documents Retry-After', () => {
    for (const o of c.implemented) {
      for (const [status, r] of Object.entries(o.op.responses as Record<string, { content?: Record<string, unknown>; headers?: Record<string, unknown> }>)) {
        if (Number(status) >= 400 && o.id !== 'getReadyz') expect(Object.keys(r.content ?? {})).toEqual(['application/problem+json'])
        if (status === '429' || status === '423') expect(r.headers?.['Retry-After']).toBeDefined()
      }
    }
  })

  it('error codes named in implemented responses exist in the error catalog', () => {
    for (const o of c.implemented) {
      for (const r of Object.values(o.op.responses as Record<string, { description: string }>)) {
        for (const code of r.description.match(/\b[A-Z][A-Z_]{3,}\b/g) ?? []) {
          if (code === 'OK') continue
          expect(Object.keys(ERROR_CODES)).toContain(code)
        }
      }
    }
  })
})

describe('exchange validator rejects violations (so the integration suite fails on drift)', () => {
  it('accepts a conforming exchange', () => {
    expect(c.validate(x({})).violations).toEqual([])
  })
  it('undocumented status', () => {
    expect(c.validate(x({ status: 409, body: problem(409, 'CONFLICT') })).violations.join()).toMatch(/not documented/)
  })
  it('wrong content type', () => {
    expect(c.validate(x({ headers: { 'content-type': 'application/json' } })).violations.join()).toMatch(/content-type/)
  })
  it('extra or missing response fields', () => {
    expect(c.validate(x({ body: problem(401, 'INVALID_CREDENTIALS', { stack: 'at …' }) })).violations.join()).toMatch(/stack/)
    expect(c.validate(x({ status: 200, headers: { 'content-type': 'application/json', 'set-cookie': [`__Host-puso_rt=${'a'.repeat(43)}; Path=/; Max-Age=10; HttpOnly; Secure; SameSite=Strict`] }, body: JSON.stringify({ accessToken: 't', tokenType: 'Bearer', expiresIn: 600 }) })).violations.join()).toMatch(/user/)
  })
  it('problem.status must equal the HTTP status', () => {
    expect(c.validate(x({ body: problem(400, 'INVALID_CREDENTIALS') })).violations.join()).toMatch(/problem.status/)
  })
  it('missing or malformed required headers (Retry-After, Set-Cookie)', () => {
    expect(c.validate(x({ status: 429, body: problem(429, 'RATE_LIMITED') })).violations.join()).toMatch(/Retry-After missing/)
    const ok = { accessToken: 't', tokenType: 'Bearer', expiresIn: 600, user: { id: '11111111-1111-4111-8111-111111111111', fullName: 'A', phone: '+84901234567', email: null, timeZone: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', birthDate: null, sex: null, usageRole: null } }
    const res = (cookie?: string) => x({ status: 200, headers: { 'content-type': 'application/json', ...(cookie ? { 'set-cookie': [cookie] } : {}) }, body: JSON.stringify(ok) })
    expect(c.validate(res()).violations.join()).toMatch(/Set-Cookie missing/)
    expect(c.validate(res('__Host-puso_rt=x; Path=/')).violations.join()).toMatch(/Set-Cookie does not match/)
    expect(c.validate(res(`__Host-puso_rt=${'a'.repeat(43)}; Path=/; Max-Age=10; HttpOnly; Secure; SameSite=Strict`)).violations).toEqual([])
  })
  it('a successful call with a request body the spec does not allow', () => {
    const r = c.validate(x({ status: 202, url: '/api/v1/auth/recovery/start', requestBody: { phone: '1', extra: true }, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ challengeId: '9b2f6c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b', expiresAt: '2026-12-05T10:00:00.000Z', resendAfter: '2026-12-05T10:01:00.000Z' }) }))
    expect(r.violations.join()).toMatch(/request body.*extra/)
  })
  it('a route that answers but is not marked implemented', () => {
    expect(c.validate(x({ method: 'GET', url: '/api/v1/devices', status: 200, headers: { 'content-type': 'application/json' }, body: '{}' })).violations.join()).toMatch(/undocumented route/)
  })
  it('a body on a 204', () => {
    expect(c.validate(x({ url: '/api/v1/auth/logout', status: 204, headers: {}, body: 'x' })).violations.join()).toMatch(/without a body/)
  })
})
