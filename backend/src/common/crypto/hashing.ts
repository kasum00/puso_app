import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

/** SHA-256 hex. Used for high-entropy secrets (refresh tokens) where a pepper adds nothing. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** HMAC-SHA256 hex with a server-side pepper. Used for OTP codes and pseudonymous ids (IP, login). */
export function keyedHash(pepper: string, ...parts: string[]): string {
  const h = createHmac('sha256', pepper)
  // Length-prefix every part so ("ab","c") and ("a","bc") never collide.
  for (const p of parts) h.update(`${Buffer.byteLength(p, 'utf8')}:${p}|`, 'utf8')
  return h.digest('hex')
}

/** Constant-time comparison of two hex digests of equal expected length. */
export function hexEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex')
  const bb = Buffer.from(b, 'hex')
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb)
}

const SUCCESSOR_INFO = 'puso/refresh-successor/v1'

/**
 * Deterministic refresh-token successor (BD-85). The successor of a token is HMAC-SHA256 of the predecessor's hash under a key HKDF-derived from
 * OTP_PEPPER, so a recovery inside the grace window can hand back the SAME successor without ever storing a plaintext refresh token. Unpredictable
 * without the server key; possession of the predecessor alone does not reveal it.
 */
export function refreshSuccessor(pepper: string, predecessorHash: string): string {
  const key = Buffer.from(hkdfSync('sha256', Buffer.from(pepper, 'utf8'), Buffer.alloc(0), SUCCESSOR_INFO, 32))
  return createHmac('sha256', key).update(predecessorHash, 'utf8').digest('base64url')
}

/** 256-bit opaque token, base64url. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

const SEAL_INFO = 'puso/otp-delivery/v1'

function sealKey(pepper: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(pepper, 'utf8'), Buffer.alloc(0), SEAL_INFO, 32))
}

/**
 * Encrypts a short-lived secret (an OTP code on its way to the SMS worker) with AES-256-GCM.
 * The key is derived from OTP_PEPPER with HKDF; `aad` binds the ciphertext to its challenge id,
 * so a sealed code cannot be replayed onto another challenge.
 */
export function seal(pepper: string, aad: string, plaintext: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', sealKey(pepper), iv)
  c.setAAD(Buffer.from(aad, 'utf8'))
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')
}

/** Returns the plaintext, or null if the value was tampered with or sealed for another `aad`. */
export function unseal(pepper: string, aad: string, sealed: string): string | null {
  try {
    const raw = Buffer.from(sealed, 'base64url')
    if (raw.length < 29) return null
    const d = createDecipheriv('aes-256-gcm', sealKey(pepper), raw.subarray(0, 12))
    d.setAAD(Buffer.from(aad, 'utf8'))
    d.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}
