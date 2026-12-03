import { generateKeyPairSync, randomBytes } from 'node:crypto'

/** Ephemeral Ed25519 JWK set for tests (never a real key). */
export function testSigningKeys(kid = 'test-key-1'): string {
  const jwk = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' })
  return JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', kid, x: jwk.x, d: jwk.d }] })
}

export const testPepper = () => randomBytes(32).toString('base64url')

export function authEnv() {
  return { JWT_SIGNING_KEYS: testSigningKeys(), OTP_PEPPER: testPepper(), LOG_HASH_PEPPER: testPepper() }
}
