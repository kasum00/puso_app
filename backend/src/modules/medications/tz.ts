/**
 * Wall-clock ⇄ instant conversion in an IANA time zone, with explicit daylight-saving behaviour.
 * Vietnam has no DST, but schedules are stored against a zone name, so the same code must stay correct if a zone has it:
 *  - a wall time that does NOT exist (spring-forward gap) is moved forward by the gap, so the dose still happens once that day;
 *  - a wall time that happens TWICE (fall-back overlap) resolves to the FIRST occurrence, so the dose is generated once, not twice.
 */
const partsCache = new Map<string, Intl.DateTimeFormat>()
const formatter = (tz: string): Intl.DateTimeFormat => {
  let f = partsCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    partsCache.set(tz, f)
  }
  return f
}

export const isValidTimeZone = (tz: string): boolean => {
  try { formatter(tz); return true } catch { return false }
}

interface Local { y: number; mo: number; d: number; h: number; mi: number; s: number }
const localParts = (ms: number, tz: string): Local => {
  const o: Record<string, number> = {}
  for (const p of formatter(tz).formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return { y: o.year as number, mo: o.month as number, d: o.day as number, h: (o.hour as number) % 24, mi: o.minute as number, s: o.second as number }
}
const asUtc = (l: Local): number => Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi, l.s)
/** Offset of the zone from UTC at an instant, in milliseconds (positive east of Greenwich). */
export const offsetMs = (ms: number, tz: string): number => asUtc(localParts(ms, tz)) - Math.floor(ms / 1000) * 1000

const pad = (n: number, w = 2): string => String(n).padStart(w, '0')
/** `YYYY-MM-DD` of an instant on the wall clock of `tz`. */
export const localDateOf = (instant: Date, tz: string): string => {
  const l = localParts(instant.getTime(), tz)
  return `${pad(l.y, 4)}-${pad(l.mo)}-${pad(l.d)}`
}

/** Calendar arithmetic on date strings (zone-free). */
export const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** The instant at which the wall clock of `tz` reads `date time`. `time` is `HH:MM` or `HH:MM:SS`. */
export function zonedInstant(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  const [h, mi, s] = time.split(':').map(Number) as [number, number, number | undefined]
  const naive = Date.UTC(y, mo - 1, d, h, mi, s ?? 0)
  const before = offsetMs(naive - 36 * 3_600_000, tz)
  const after = offsetMs(naive + 36 * 3_600_000, tz)
  const want = naive
  const candidates = [...new Set([naive - before, naive - after])].filter((c) => asUtc(localParts(c, tz)) === want).sort((a, b) => a - b)
  if (candidates[0] !== undefined) return new Date(candidates[0]) // exactly one instant, or the first of two (overlap)
  return new Date(naive - before) // gap: the wall time does not exist; keep the pre-transition offset so it lands after the gap
}

/** Start of the local day `date` in `tz`. */
export const startOfLocalDay = (date: string, tz: string): Date => zonedInstant(date, '00:00:00', tz)

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
