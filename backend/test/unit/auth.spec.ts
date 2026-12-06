import { generateKeyPairSync } from 'node:crypto'
import type { Request, Response } from 'express'
import { loadEnv, type Env } from '../../src/config/env'
import { AccessTokenService } from '../../src/common/auth/jwt'
import { hexEquals, keyedHash, randomToken, seal, sha256Hex, unseal } from '../../src/common/crypto/hashing'
import { LogSmsSender } from '../../src/infra/sms/sms-sender'
import { clearRefreshCookie, readRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from '../../src/modules/auth/cookie'
import { clientLabelFrom, normalizePhone, parseLogin } from '../../src/modules/auth/identifiers'
import { PasswordHasher, passwordPolicyError } from '../../src/modules/auth/password'
import { RegisterSchema } from '../../src/modules/auth/schemas'
import { authEnv, testPepper } from '../support/auth-secrets'

const base = { APP_ORIGIN: 'http://localhost:5173', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/puso', REDIS_URL: 'redis://127.0.0.1:6379' }
const env = (over: Record<string, string> = {}): Env => loadEnv({ ...base, ...authEnv(), ...over })
const NOW = new Date('2026-12-03T10:00:00Z')
const subject = { userId: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222', role: 'user' }

function key(kid: string) {
  const jwk = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' })
  return { kty: 'OKP', crv: 'Ed25519', kid, x: jwk.x, d: jwk.d }
}
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

describe('auth env', () => {
  it('requires signing keys and peppers', () => {
    expect(() => loadEnv(base)).toThrow(/JWT_SIGNING_KEYS/)
    expect(() => loadEnv({ ...base, ...authEnv(), OTP_PEPPER: 'short' })).toThrow(/OTP_PEPPER/)
  })
  it('rejects malformed keys without printing them', () => {
    const bad = JSON.stringify({ keys: [{ kty: 'RSA', kid: 'x', d: 'SECRETVALUE' }] })
    try {
      loadEnv({ ...base, ...authEnv(), JWT_SIGNING_KEYS: bad })
      throw new Error('should fail')
    } catch (e) {
      expect((e as Error).message).toMatch(/JWT_SIGNING_KEYS/)
      expect((e as Error).message).not.toContain('SECRETVALUE')
    }
  })
  it('refuses the log SMS adapter outside development/test (no real provider exists)', () => {
    expect(() => env({ NODE_ENV: 'production' })).toThrow(/SMS_PROVIDER/)
    expect(() => env({ NODE_ENV: 'staging' })).toThrow(/SMS_PROVIDER/)
    expect(env({ NODE_ENV: 'development' }).SMS_PROVIDER).toBe('log')
  })
  it('requires different OTP and log peppers', () => {
    const p = testPepper()
    expect(() => env({ OTP_PEPPER: p, LOG_HASH_PEPPER: p })).toThrow(/LOG_HASH_PEPPER/)
  })
})

describe('access tokens (EdDSA, jose)', () => {
  const e = env()
  const svc = new AccessTokenService(e)
  const header = (t: string) => JSON.parse(Buffer.from(t.split('.')[0] as string, 'base64url').toString()) as Record<string, unknown>

  it('signs with kid and verifies claims', async () => {
    const { token, claims } = await svc.sign(subject, NOW)
    expect(header(token)).toEqual({ alg: 'EdDSA', typ: 'JWT', kid: 'test-key-1' })
    expect(claims).toMatchObject({ iss: 'puso-api', aud: 'puso-api', sub: subject.userId, sid: subject.sessionId, role: 'user', exp: claims.iat + 600 })
    expect(await svc.verify(token, NOW)).toEqual(claims)
  })

  it('rejects expired tokens (no leeway on exp) and tokens issued in the future', async () => {
    const { token } = await svc.sign(subject, NOW)
    expect(await svc.verify(token, new Date(NOW.getTime() + 599_000))).not.toBeNull()
    expect(await svc.verify(token, new Date(NOW.getTime() + 600_000))).toBeNull()
    expect(await svc.verify(token, new Date(NOW.getTime() - 31_000))).toBeNull()
  })

  it('rejects tampered payloads, alg=none, HS256, foreign keys, unknown kid and extra header params', async () => {
    const { token } = await svc.sign(subject, NOW)
    const [h, p, s] = token.split('.') as [string, string, string]
    const evil = b64({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), role: 'admin' })
    expect(await svc.verify(`${h}.${evil}.${s}`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'none', typ: 'JWT', kid: 'test-key-1' })}.${p}.`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'none', typ: 'JWT', kid: 'test-key-1' })}.${p}.${s}`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'HS256', typ: 'JWT', kid: 'test-key-1' })}.${p}.${s}`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'EdDSA', typ: 'JWT', kid: 'test-key-1', jku: 'https://evil' })}.${p}.${s}`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'EdDSA', typ: 'JWT', kid: 'nope-1' })}.${p}.${s}`, NOW)).toBeNull()
    expect(await svc.verify(`${b64({ alg: 'EdDSA', typ: 'at+jwt', kid: 'test-key-1' })}.${p}.${s}`, NOW)).toBeNull()
    const other = new AccessTokenService(env())
    expect(await svc.verify((await other.sign(subject, NOW)).token, NOW)).toBeNull()
    for (const junk of ['a.b', '', 'a.b.c', '...', 'x'.repeat(3000)]) expect(await svc.verify(junk, NOW)).toBeNull()
  })

  it('rejects wrong claim shapes even when correctly signed', async () => {
    const bad = new AccessTokenService(e)
    expect(await bad.verify((await bad.sign({ ...subject, role: 'superuser' }, NOW)).token, NOW)).toBeNull()
    expect(await bad.verify((await bad.sign({ ...subject, userId: 'not-a-uuid' }, NOW)).token, NOW)).toBeNull()
  })

  it('supports rotation: new key signs, old key still verifies', async () => {
    const oldKey = key('old-1')
    const oldSvc = new AccessTokenService(env({ JWT_SIGNING_KEYS: JSON.stringify({ keys: [oldKey] }) }))
    const rotated = new AccessTokenService(env({ JWT_SIGNING_KEYS: JSON.stringify({ keys: [key('new-1'), oldKey] }) }))
    const oldToken = (await oldSvc.sign(subject, NOW)).token
    expect(await rotated.verify(oldToken, NOW)).not.toBeNull()
    const fresh = (await rotated.sign(subject, NOW)).token
    expect(header(fresh).kid).toBe('new-1')
    expect(await oldSvc.verify(fresh, NOW)).toBeNull()
  })
})

describe('sealed OTP codes (queue payloads)', () => {
  const pepper = testPepper()
  it('round-trips only for the same pepper and challenge id', () => {
    const sealed = seal(pepper, 'challenge-1', '123456')
    expect(sealed).not.toContain('123456')
    expect(Buffer.from(sealed, 'base64url').toString('latin1')).not.toContain('123456')
    expect(unseal(pepper, 'challenge-1', sealed)).toBe('123456')
    expect(unseal(pepper, 'challenge-2', sealed)).toBeNull()
    expect(unseal(testPepper(), 'challenge-1', sealed)).toBeNull()
    const raw = Buffer.from(sealed, 'base64url')
    raw[raw.length - 1] = (raw[raw.length - 1] as number) ^ 1
    expect(unseal(pepper, 'challenge-1', raw.toString('base64url'))).toBeNull()
    expect(unseal(pepper, 'challenge-1', 'short')).toBeNull()
  })
  it('uses a fresh IV every time', () => {
    expect(seal(pepper, 'c', '123456')).not.toBe(seal(pepper, 'c', '123456'))
  })
})

describe('passwords', () => {
  const hasher = new PasswordHasher()
  it('hashes with argon2id at the OWASP minimum parameters', async () => {
    const h = await hasher.hash('correct horse battery')
    expect(h.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true)
    expect(await hasher.verify(h, 'correct horse battery')).toBe(true)
    expect(await hasher.verify(h, 'wrong')).toBe(false)
    expect(hasher.needsRehash(h)).toBe(false)
    expect(hasher.needsRehash('$argon2id$v=19$m=4096,t=3,p=1$abc$def')).toBe(true)
  })
  it('verify without a stored hash still does the work and returns false', async () => {
    expect(await hasher.verify(null, 'anything')).toBe(false)
  })
  it('policy: 8–128 chars, blocks common passwords, no composition rules', () => {
    expect(passwordPolicyError('short')).not.toBeNull()
    expect(passwordPolicyError('12345678')).not.toBeNull()
    expect(passwordPolicyError('MatKhau123')).not.toBeNull()
    expect(passwordPolicyError('aaaaaaaaa')).not.toBeNull()
    expect(passwordPolicyError('x'.repeat(129))).not.toBeNull()
    expect(passwordPolicyError('đi chợ sáng mai')).toBeNull()
  })
  it('register schema rejects unknown fields (no client-chosen role)', () => {
    expect(RegisterSchema.safeParse({ fullName: 'A', phone: '+84901234567', password: 'đi chợ sáng mai', role: 'admin' }).success).toBe(false)
  })
})

describe('hashing helpers', () => {
  it('keyedHash is peppered and length-prefixed', () => {
    expect(keyedHash('p', 'ab', 'c')).not.toBe(keyedHash('p', 'a', 'bc'))
    expect(keyedHash('p1', 'x')).not.toBe(keyedHash('p2', 'x'))
  })
  it('hexEquals compares digests in constant time and rejects empty/mismatched lengths', () => {
    const d = sha256Hex('x')
    expect(hexEquals(d, d)).toBe(true)
    expect(hexEquals(d, sha256Hex('y'))).toBe(false)
    expect(hexEquals('', '')).toBe(false)
    expect(hexEquals(d, d.slice(0, 10))).toBe(false)
  })
  it('refresh tokens are 256-bit base64url', () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})

describe('refresh cookie', () => {
  const resMock = () => {
    const headers: string[] = []
    return { headers, res: { append: (_: string, v: string) => headers.push(v) } as unknown as Response }
  }
  it('sets __Host- cookie with HttpOnly, Secure, SameSite=Strict, Path=/ and no Domain', () => {
    const { headers, res } = resMock()
    setRefreshCookie(res, 'a'.repeat(43), new Date(NOW.getTime() + 3600_000), NOW)
    expect(headers[0]).toBe(`${REFRESH_COOKIE}=${'a'.repeat(43)}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict`)
    expect(headers[0]).not.toMatch(/Domain=/i)
    clearRefreshCookie(res)
    expect(headers[1]).toMatch(/Max-Age=0; HttpOnly; Secure; SameSite=Strict$/)
  })
  it('reads only a well-formed, single cookie', () => {
    const req = (cookie?: string) => ({ headers: { cookie } }) as unknown as Request
    const t = randomToken()
    expect(readRefreshCookie(req(`a=1; ${REFRESH_COOKIE}=${t}`))).toBe(t)
    expect(readRefreshCookie(req(`${REFRESH_COOKIE}=${t}; ${REFRESH_COOKIE}=${randomToken()}`))).toBeNull()
    expect(readRefreshCookie(req(`${REFRESH_COOKIE}=../../etc`))).toBeNull()
    expect(readRefreshCookie(req())).toBeNull()
  })
})

describe('identifiers', () => {
  it('normalizes phone numbers', () => {
    expect(normalizePhone('0901 234 567')).toBe('+84901234567')
    expect(normalizePhone('+84901234567')).toBe('+84901234567')
    expect(normalizePhone('12345')).toBeNull()
  })
  it('parses login as a phone number only; an email is never an identifier (BD-37)', () => {
    expect(parseLogin('A@B.vn')).toBeNull()
    expect(parseLogin('someone@example.com')).toBeNull()
    expect(parseLogin('0901234567')).toEqual({ kind: 'phone', phone: '+84901234567' })
    expect(parseLogin('nonsense')).toBeNull()
  })
  it('client label is coarse, never the full user agent', () => {
    expect(clientLabelFrom('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36')).toBe('Chrome · Windows')
    expect(clientLabelFrom(undefined)).toBeNull()
  })
})

describe('LogSmsSender', () => {
  it('never reports an SMS as sent', async () => {
    for (const nodeEnv of ['development', 'test']) {
      const r = await new LogSmsSender(nodeEnv).send('+84901234567', { kind: 'otp', purpose: 'register', code: '123456', ttlMinutes: 5 })
      expect(r.status).toBe('dev_logged')
    }
  })
})
