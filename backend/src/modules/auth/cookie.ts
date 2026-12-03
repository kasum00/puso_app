import type { Request, Response } from 'express'

/** `__Host-` prefix forces Secure, Path=/ and no Domain (SECURITY_ARCHITECTURE §1.2). */
export const REFRESH_COOKIE = '__Host-puso_rt'
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export function setRefreshCookie(res: Response, token: string, expiresAt: Date, now: Date): void {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000))
  res.append('Set-Cookie', `${REFRESH_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`)
}

export function clearRefreshCookie(res: Response): void {
  res.append('Set-Cookie', `${REFRESH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`)
}

/** Reads the refresh cookie without a cookie-parser dependency. Malformed values are ignored. */
export function readRefreshCookie(req: Request): string | null {
  const header = req.headers.cookie
  if (!header) return null
  let found: string | null = null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    if (part.slice(0, i).trim() !== REFRESH_COOKIE) continue
    if (found !== null) return null // duplicated cookie (e.g. injected by a sibling) → refuse
    found = part.slice(i + 1).trim()
  }
  return found && TOKEN_RE.test(found) ? found : null
}
