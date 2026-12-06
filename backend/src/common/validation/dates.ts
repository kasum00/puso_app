import { z } from 'zod'

/** `YYYY-MM-DD`, a real calendar date, not in the future, not before 1900. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '1900-01-01' && d.getTime() <= Date.now()
}, 'Ngày không hợp lệ')

