import fs from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'
import pino from 'pino'
import { z } from 'zod'
import { loadEnv } from '../../src/config/env'
import { AppError } from '../../src/common/errors/app-error'
import { ERROR_CODES } from '../../src/common/errors/error-codes'
import { REDACT_PATHS } from '../../src/common/logging/logger'
import { decodeCursor, encodeCursor, PageQuerySchema, toPage } from '../../src/common/pagination/cursor'
import { ZodValidationPipe } from '../../src/common/validation/zod.pipe'
import { canonicalJson, requestHash } from '../../src/common/idempotency/idempotency.interceptor'
import { assertSafePayload } from '../../src/common/outbox/outbox.service'
import { authEnv } from '../support/auth-secrets'

const validEnv = {
  APP_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/puso',
  REDIS_URL: 'redis://127.0.0.1:6379',
  ...authEnv(),
}

describe('config', () => {
  it('applies defaults', () => {
    const env = loadEnv(validEnv)
    expect(env.PORT).toBe(3000)
    expect(env.IDEMPOTENCY_TTL_HOURS).toBe(24)
  })

  it('fails fast naming the variable but never printing values', () => {
    const secret = 'mysql://user:SuperSecret@host/db'
    expect(() => loadEnv({ ...validEnv, DATABASE_URL: secret })).toThrow(/DATABASE_URL/)
    try {
      loadEnv({ ...validEnv, DATABASE_URL: secret })
    } catch (e) {
      expect((e as Error).message).not.toContain('SuperSecret')
    }
    expect(() => loadEnv({ APP_ORIGIN: validEnv.APP_ORIGIN })).toThrow(/REDIS_URL/)
  })
})

describe('error catalog', () => {
  it('matches docs/backend/API_DESIGN.md §5 exactly (code and HTTP status)', () => {
    const doc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'backend', 'API_DESIGN.md'), 'utf8')
    const section = doc.slice(doc.indexOf('## 5.'), doc.indexOf('## 6.'))
    const documented = Object.fromEntries([...section.matchAll(/^\| `([A-Z_]+)` \| (\d{3}) \|/gm)].map((m) => [m[1], Number(m[2])]))
    const implemented = Object.fromEntries(Object.entries(ERROR_CODES).map(([k, v]) => [k, v.status]))
    expect(Object.keys(documented).length).toBeGreaterThan(30)
    expect(implemented).toEqual(documented)
  })

  it('AppError carries status from the catalog and PERMISSION_DENIED extras', () => {
    const e = new AppError('PERMISSION_DENIED', undefined, { memberId: 'm1', scope: 'vitals' })
    expect(e.status).toBe(403)
    expect(e.extras).toEqual({ memberId: 'm1', scope: 'vitals' })
  })
})

describe('cursor pagination', () => {
  it('round-trips and is opaque', () => {
    const c = encodeCursor({ sort: '2026-12-03T00:00:00.000Z', id: 'abc' })
    expect(c).not.toContain('abc')
    expect(decodeCursor(c)).toEqual({ sort: '2026-12-03T00:00:00.000Z', id: 'abc' })
  })

  it('rejects tampered cursors with VALIDATION_FAILED', () => {
    for (const bad of ['!!!', Buffer.from('{"a":1}').toString('base64url'), Buffer.from('[1,2]').toString('base64url')]) {
      expect(() => decodeCursor(bad)).toThrow(AppError)
    }
  })

  it('toPage uses limit+1 to decide nextCursor', () => {
    const rows = [1, 2, 3].map((n) => ({ id: String(n), at: `t${n}` }))
    const p = toPage(rows, 2, (r) => ({ sort: r.at, id: r.id }))
    expect(p.items).toHaveLength(2)
    expect(decodeCursor(p.page.nextCursor as string)).toEqual({ sort: 't2', id: '2' })
    expect(toPage(rows, 3, (r) => ({ sort: r.at, id: r.id })).page.nextCursor).toBeNull()
  })

  it('limit is bounded to 1..100 and unknown query params are rejected', () => {
    expect(PageQuerySchema.parse({}).limit).toBe(20)
    expect(PageQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(PageQuerySchema.safeParse({ limit: '0' }).success).toBe(false)
    expect(PageQuerySchema.safeParse({ userId: 'x' }).success).toBe(false)
  })
})

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.object({ title: z.string().min(1) }).strict())
  it('returns parsed data', () => expect(pipe.transform({ title: 'x' })).toEqual({ title: 'x' }))
  it('rejects mass-assignment fields with per-field errors', () => {
    try {
      pipe.transform({ title: '', role: 'admin', subjectUserId: 'u2' })
      fail('should throw')
    } catch (e) {
      const err = e as AppError
      expect(err.code).toBe('VALIDATION_FAILED')
      expect(err.extras.errors?.map((x) => x.path)).toEqual(expect.arrayContaining(['title', '(root)']))
    }
  })
})

describe('idempotency hashing', () => {
  it('canonical JSON ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }))
  })
  it('hash depends on method, path and body', () => {
    const h = requestHash('POST', '/api/v1/a', { x: 1 })
    expect(requestHash('POST', '/api/v1/a', { x: 1 })).toBe(h)
    expect(requestHash('POST', '/api/v1/a', { x: 2 })).not.toBe(h)
    expect(requestHash('POST', '/api/v1/b', { x: 1 })).not.toBe(h)
  })
})

describe('outbox payload guard', () => {
  it('accepts ids, codes and timestamps', () => {
    expect(() => assertSafePayload('health_data.measurements.ingested', { subjectId: 'u1', metrics: ['heart_rate'], from: '2026-12-01T00:00:00Z' })).not.toThrow()
  })
  it('rejects health values, personal fields, nesting and bad type names', () => {
    expect(() => assertSafePayload('health_data.measurements.ingested', { value: 140 })).toThrow(/value/)
    expect(() => assertSafePayload('family.invitation.sent', { phone: '+84901234567' })).toThrow(/phone/)
    expect(() => assertSafePayload('a.b.c', { x: [{ y: 1 }] as never })).toThrow(/flat/)
    expect(() => assertSafePayload('Bad.Type', {})).toThrow(/type/)
  })
})

describe('log redaction', () => {
  it('removes credentials, health values and request bodies', () => {
    const lines: string[] = []
    const sink = new Writable({ write(chunk, _e, cb) { lines.push(String(chunk)); cb() } })
    // base: null + no timestamp so pid/time digits cannot collide with the values checked below.
    const log = pino({ base: null, timestamp: false, redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink)
    log.info({
      req: { headers: { authorization: 'Bearer abc.def', cookie: '__Host-puso_rt=xyz' }, body: { password: 'pw' } },
      reading: { value: 141, value2: 92, note: 'đau đầu' },
      user: { phone: '+84901234567', password: 'hunter2' },
      entry: { stressLevel: 4, substanceCount: 31337, socialMinutes: 4242, relaxationMinutes: 5151, steps: 8765, foodGroups: ['bí mật'], description: 'ghi chú ăn uống', socialWith: 'bạn thân' }, // lifestyle fields (Phase 32–37)
    })
    const out = lines.join('')
    for (const leaked of ['abc.def', 'xyz', 'hunter2', '141', '92', 'đau đầu', '+84901234567', '"pw"', '31337', '4242', '5151', '8765', 'bí mật', 'ghi chú ăn uống', 'bạn thân']) expect(out).not.toContain(leaked)
    expect(out).toContain('[REDACTED]')
  })
})
