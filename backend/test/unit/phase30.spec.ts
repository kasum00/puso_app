import { refreshSuccessor, sha256Hex } from '../../src/common/crypto/hashing'
import { loadEnv } from '../../src/config/env'
import { authEnv } from '../support/auth-secrets'

const base = { APP_ORIGIN: 'http://localhost:5173', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/puso', REDIS_URL: 'redis://127.0.0.1:6379' }
const K1 = 'k'.repeat(40); const K2 = 'j'.repeat(40)

describe('refresh successor key separation (BD-85, Phase 30)', () => {
  it('is deterministic per (key, predecessor), differs per key and per predecessor, and is not the predecessor hash', () => {
    const h = sha256Hex('token-a')
    expect(refreshSuccessor(K1, h)).toBe(refreshSuccessor(K1, h))
    expect(refreshSuccessor(K1, h)).not.toBe(refreshSuccessor(K2, h))
    expect(refreshSuccessor(K1, h)).not.toBe(refreshSuccessor(K1, sha256Hex('token-b')))
    expect(refreshSuccessor(K1, h)).not.toBe(h)
    expect(refreshSuccessor(K1, h)).toHaveLength(43) // 256-bit base64url
  })
  it('a REFRESH_DERIVATION_KEY equal to another pepper is refused; a distinct one is accepted', () => {
    const ok = { ...base, ...authEnv() } as Record<string, string>
    expect(() => loadEnv({ ...ok, REFRESH_DERIVATION_KEY: ok.OTP_PEPPER as string })).toThrow(/REFRESH_DERIVATION_KEY/)
    expect(() => loadEnv({ ...ok, REFRESH_DERIVATION_KEY: 'r'.repeat(40) })).not.toThrow()
    expect(() => loadEnv({ ...ok, REFRESH_DERIVATION_KEY: 'short' })).toThrow(/REFRESH_DERIVATION_KEY/)
  })
})
