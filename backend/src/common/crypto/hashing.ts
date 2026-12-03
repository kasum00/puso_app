import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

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

/** 256-bit opaque token, base64url. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}
