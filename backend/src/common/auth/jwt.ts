import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { errors, importJWK, jwtVerify, SignJWT, type CryptoKey, type JWTHeaderParameters, type JWTPayload } from 'jose'
import { ENV, type Env, type SigningKey } from '../../config/env'

export const TOKEN_ISSUER = 'puso-api'
export const TOKEN_AUDIENCE = 'puso-api'
const ALG = 'EdDSA'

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ROLES = new Set(['user', 'provider_staff', 'admin'])
/** Tolerated clock skew for `iat` (seconds). `exp` gets none. */
const IAT_SKEW = 30
const MAX_LIFETIME = 3600
const ALLOWED_HEADER = new Set(['alg', 'typ', 'kid'])

/**
 * Access tokens: JWT signed with EdDSA (Ed25519) through the maintained `jose` library (BD-23,
 * revised in Phase 19.1). Verification pins the algorithm, issuer, audience and `typ`, selects the
 * key only by a configured `kid`, rejects any other protected-header parameter (jku/jwk/x5u/crit…)
 * and enforces PUSO's own claim shape on top of jose's checks.
 */
@Injectable()
export class AccessTokenService implements OnModuleInit {
  private signer?: { kid: string; key: CryptoKey }
  private readonly verifiers = new Map<string, CryptoKey>()
  private ready?: Promise<void>
  readonly ttlSeconds: number

  constructor(@Inject(ENV) private readonly env: Env) {
    this.ttlSeconds = env.ACCESS_TOKEN_TTL_SECONDS
  }

  async onModuleInit(): Promise<void> {
    await this.init()
  }

  private init(): Promise<void> {
    this.ready ??= (async () => {
      const keys: SigningKey[] = this.env.JWT_SIGNING_KEYS.keys
      for (const k of keys) {
        this.verifiers.set(k.kid, (await importJWK({ kty: 'OKP', crv: 'Ed25519', x: k.x }, ALG)) as CryptoKey)
      }
      const first = keys[0] as SigningKey
      this.signer = { kid: first.kid, key: (await importJWK({ ...first }, ALG)) as CryptoKey }
    })()
    return this.ready
  }

  async sign(subject: { userId: string; sessionId: string; role: string }, now: Date): Promise<{ token: string; claims: AccessClaims }> {
    await this.init()
    const signer = this.signer as { kid: string; key: CryptoKey }
    const iat = Math.floor(now.getTime() / 1000)
    const claims: AccessClaims = { iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE, sub: subject.userId, sid: subject.sessionId, role: subject.role, iat, exp: iat + this.ttlSeconds, jti: randomUUID() }
    const token = await new SignJWT({ sid: claims.sid, role: claims.role })
      .setProtectedHeader({ alg: ALG, typ: 'JWT', kid: signer.kid })
      .setIssuer(claims.iss)
      .setAudience(claims.aud)
      .setSubject(claims.sub)
      .setIssuedAt(claims.iat)
      .setExpirationTime(claims.exp)
      .setJti(claims.jti)
      .sign(signer.key)
    return { token, claims }
  }

  /** Returns the claims of a valid, unexpired token, otherwise null. Never throws on bad input. */
  async verify(token: string, now: Date): Promise<AccessClaims | null> {
    if (token.length === 0 || token.length > 2048) return null
    await this.init()
    let payload: JWTPayload
    try {
      const res = await jwtVerify(
        token,
        async (h: JWTHeaderParameters) => {
          const extra = Object.keys(h).filter((k) => !ALLOWED_HEADER.has(k))
          if (extra.length > 0 || typeof h.kid !== 'string') throw new errors.JWSInvalid('unexpected header')
          const key = this.verifiers.get(h.kid)
          if (!key) throw new errors.JWKSNoMatchingKey()
          return key
        },
        {
          algorithms: [ALG],
          issuer: TOKEN_ISSUER,
          audience: TOKEN_AUDIENCE,
          typ: 'JWT',
          requiredClaims: ['sub', 'sid', 'role', 'iat', 'exp', 'jti'],
          currentDate: now,
          // No leeway on `exp`. `iat` skew and maximum lifetime are checked below (jose's
          // maxTokenAge would apply the same tolerance to `iat` and `exp`).
          clockTolerance: 0,
        },
      )
      payload = res.payload
    } catch {
      return null
    }
    const nowSec = Math.floor(now.getTime() / 1000)
    const { sub, sid, role, iat, exp, jti } = payload as JWTPayload & { sid?: unknown; role?: unknown }
    const ok =
      typeof sub === 'string' && UUID.test(sub) &&
      typeof sid === 'string' && UUID.test(sid) &&
      typeof role === 'string' && ROLES.has(role) &&
      typeof jti === 'string' &&
      Number.isInteger(iat) && Number.isInteger(exp) &&
      (iat as number) <= nowSec + IAT_SKEW &&
      (exp as number) - (iat as number) <= MAX_LIFETIME
    return ok ? { iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE, sub, sid, role, iat: iat as number, exp: exp as number, jti } : null
  }
}
