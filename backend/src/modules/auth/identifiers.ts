const E164 = /^\+[1-9]\d{7,14}$/

/** Accepts E.164, or a Vietnamese national number (0xxxxxxxxx) which becomes +84xxxxxxxxx. */
export function normalizePhone(input: string): string | null {
  const s = input.trim().replace(/[\s.()-]/g, '')
  if (E164.test(s)) return s
  if (/^0\d{9}$/.test(s)) return `+84${s.slice(1)}`
  return null
}

/** Only the verified phone number identifies an account. An unverified email is never a login identifier (BD-37). */
export type LoginIdentifier = { kind: 'phone'; phone: string }

export function parseLogin(input: string): LoginIdentifier | null {
  const s = input.trim()
  if (s.length === 0 || s.length > 254) return null
  if (s.includes('@')) return null
  const phone = normalizePhone(s)
  return phone ? { kind: 'phone', phone } : null
}

/** Short, non-identifying label for the session list ("Chrome · Windows"). Never the full UA. */
export function clientLabelFrom(userAgent: string | undefined): string | null {
  if (!userAgent) return null
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /OPR\//.test(userAgent) ? 'Opera' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : null
  const os = /Windows/.test(userAgent) ? 'Windows' : /Android/.test(userAgent) ? 'Android' : /iPhone|iPad|iOS/.test(userAgent) ? 'iOS' : /Mac OS X/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : null
  if (!browser && !os) return null
  return [browser, os].filter(Boolean).join(' · ')
}
