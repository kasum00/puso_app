import { createPrivateKey, createPublicKey, randomUUID, sign, verify, type KeyObject } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { ENV, type Env, type SigningKey } from '../../config/env'

export const TOKEN_ISSUER = 'puso-api'
export const TOKEN_AUDIENCE = 'puso-api'

export interface AccessClaims {
  iss: string
  aud: string
  sub: string
  sid: string
  role: string
  iat: number
  exp: number
  jti: string
}

const B64URL = /^[A-Za-z0-9_-]+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ROLES = new Set(['user', 'provider_staff', 'admin'])
/** Tolerated clock skew for `iat` in the future (seconds). `exp` gets none. */
const IAT_SKEW = 30

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64url')

function parseJson(part: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Access tokens: compact JWS, EdDSA (Ed25519) only, `kid` in the header (SECURITY_ARCHITECTURE §1.2).
 * Implemented on node:crypto to avoid an ESM-only dependency; the verifier accepts exactly one
 * algorithm and never trusts the header beyond selecting a configured key by `kid`.
 */
@Injectable()
export class AccessTokenService {
  private readonly signer: { kid: string; key: KeyObject }
  private readonly verifiers = new Map<string, KeyObject>()
  readonly ttlSeconds: number

  constructor(@Inject(ENV) env: Env) {
    const keys: SigningKey[] = env.JWT_SIGNING_KEYS.keys
    for (const k of keys) {
      this.verifiers.set(k.kid, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: k.x }, format: 'jwk' }))
    }
    const first = keys[0] as SigningKey
    this.signer = { kid: first.kid, key: createPrivateKey({ key: first, format: 'jwk' }) }
    this.ttlSeconds = env.ACCESS_TOKEN_TTL_SECONDS
  }

  sign(subject: { userId: string; sessionId: string; role: string }, now: Date): { token: string; claims: AccessClaims } {
    const iat = Math.floor(now.getTime() / 1000)
    const claims: AccessClaims = { iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE, sub: subject.userId, sid: subject.sessionId, role: subject.role, iat, exp: iat + this.ttlSeconds, jti: randomUUID() }
    const input = `${b64({ alg: 'EdDSA', typ: 'JWT', kid: this.signer.kid })}.${b64(claims)}`
    const sig = sign(null, Buffer.from(input, 'ascii'), this.signer.key).toString('base64url')
    return { token: `${input}.${sig}`, claims }
  }

  /** Returns the claims of a valid, unexpired token, otherwise null. Never throws on bad input. */
  verify(token: string, now: Date): AccessClaims | null {
    if (token.length > 2048) return null
    const parts = token.split('.')
    if (parts.length !== 3 || !parts.every((p) => p.length > 0 && B64URL.test(p))) return null
    const [h, p, s] = parts as [string, string, string]
    const header = parseJson(h)
    if (!header || header.alg !== 'EdDSA' || header.typ !== 'JWT' || typeof header.kid !== 'string') return null
    if (Object.keys(header).some((k) => !['alg', 'typ', 'kid'].includes(k))) return null // no jku/jwk/x5u/crit
    const key = this.verifiers.get(header.kid)
    if (!key) return null
    if (!verify(null, Buffer.from(`${h}.${p}`, 'ascii'), key, Buffer.from(s, 'base64url'))) return null
    const c = parseJson(p)
    if (!c) return null
    const nowSec = Math.floor(now.getTime() / 1000)
    const ok =
      c.iss === TOKEN_ISSUER &&
      c.aud === TOKEN_AUDIENCE &&
      typeof c.sub === 'string' && UUID.test(c.sub) &&
      typeof c.sid === 'string' && UUID.test(c.sid) &&
      typeof c.role === 'string' && ROLES.has(c.role) &&
      typeof c.jti === 'string' &&
      Number.isInteger(c.iat) && Number.isInteger(c.exp) &&
      (c.iat as number) <= nowSec + IAT_SKEW &&
      (c.exp as number) > nowSec &&
      (c.exp as number) - (c.iat as number) <= 3600
    return ok ? (c as unknown as AccessClaims) : null
  }
}
