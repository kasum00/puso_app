import { z } from 'zod'
import { AppError } from '../errors/app-error'

/**
 * Opaque keyset cursor: base64url(JSON [sortValue, id]). Lists are sorted newest first
 * by (sortValue DESC, id DESC). See API_DESIGN.md §1.
 */
export const MAX_LIMIT = 100
export const DEFAULT_LIMIT = 20

export const PageQuerySchema = z
  .object({
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  })
  .strict()
export type PageQuery = z.infer<typeof PageQuerySchema>

export interface CursorPosition {
  sort: string
  id: string
}

export function encodeCursor(pos: CursorPosition): string {
  return Buffer.from(JSON.stringify([pos.sort, pos.id]), 'utf8').toString('base64url')
}

export function decodeCursor(cursor: string): CursorPosition {
  try {
    const raw: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (Array.isArray(raw) && raw.length === 2 && typeof raw[0] === 'string' && typeof raw[1] === 'string') {
      return { sort: raw[0], id: raw[1] }
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
}

export interface Page<T> {
  items: T[]
  page: { nextCursor: string | null }
}

/**
 * Builds a page from rows fetched with `limit + 1` so we know whether another page exists.
 */
export function toPage<T>(rows: T[], limit: number, position: (row: T) => CursorPosition): Page<T> {
  const hasMore = rows.length > limit
  const items = hasMore ? rows.slice(0, limit) : rows
  const last = items[items.length - 1]
  return { items, page: { nextCursor: hasMore && last ? encodeCursor(position(last)) : null } }
}
