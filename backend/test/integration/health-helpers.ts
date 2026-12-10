import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import request from 'supertest'
import { bearer, type User } from './access-helpers'

export const H = 3_600_000
export const D = 86_400_000
export const ago = (ms: number) => new Date(Date.now() - ms)
export const iso = (ms: number) => ago(ms).toISOString()

export interface RawRow { subject: string; metric: string; value: number; value2?: number | null; at: Date; until?: Date | null; quality?: string; source?: string; variant?: string }

/**
 * Inserts a row exactly as a restored backup or an older writer could (bypassing the API), as the migrator role.
 * Used for historical dates the API refuses (older than the delayed-sync window) and for precise fixtures.
 */
export async function insertRaw(db: PrismaClient, r: RawRow): Promise<string> {
  const publicId = randomUUID()
  const source = r.source ?? 'watch'
  await db.$executeRaw`
    INSERT INTO health_measurements (public_id, subject_user_id, metric, variant, value, value2, unit, measured_at, measured_until, source, device_id, quality, verification, idempotency_key, created_by)
    SELECT ${publicId}::uuid, ${r.subject}::uuid, d.code, ${r.variant ?? ''}, ${r.value}, ${r.value2 ?? null}, d.unit, ${r.at}, ${r.until ?? null}, ${source},
           ${source === 'watch' || source === 'cuff' ? randomUUID() : null}::uuid, ${r.quality ?? 'good'},
           ${source === 'manual' ? 'unverified' : 'device_reported'}, ${randomUUID()}, ${source === 'manual' ? r.subject : null}::uuid
    FROM metric_definitions d WHERE d.code = ${r.metric}`
  return publicId
}

export function healthApi(getHttp: () => import('http').Server) {
  const http = getHttp
  return {
    create: (u: User, body: Record<string, unknown>, memberId = 'me', key: string = randomUUID()) =>
      request(http()).post(`/api/v1/members/${memberId}/measurements`).set(bearer(u.access)).set('Idempotency-Key', key).send(body),
    patch: (u: User, id: string, body: Record<string, unknown>) => request(http()).patch(`/api/v1/measurements/${id}`).set(bearer(u.access)).send(body),
    remove: (u: User, id: string) => request(http()).delete(`/api/v1/measurements/${id}`).set(bearer(u.access)),
    list: (u: User, memberId = 'me', qs = '') => request(http()).get(`/api/v1/members/${memberId}/measurements${qs}`).set(bearer(u.access)),
    latest: (u: User, memberId = 'me', qs = '') => request(http()).get(`/api/v1/members/${memberId}/vitals/latest${qs}`).set(bearer(u.access)),
    series: (u: User, metric: string, qs = '', memberId = 'me') => request(http()).get(`/api/v1/members/${memberId}/vitals/${metric}/series${qs}`).set(bearer(u.access)),
    baselines: (u: User, memberId = 'me') => request(http()).get(`/api/v1/members/${memberId}/baselines`).set(bearer(u.access)),
    ingest: (u: User, body: Record<string, unknown>) => request(http()).post('/api/v1/ingest/batches').set(bearer(u.access)).send(body),
  }
}

export const rec = (over: Record<string, unknown> = {}) => ({ clientRecordId: randomUUID().slice(0, 12), metric: 'heart_rate', measuredAt: iso(H), value: 70, ...over })
export const batch = (records: unknown[], over: Record<string, unknown> = {}) => ({ batchId: randomUUID(), deviceId: randomUUID(), records, ...over })

/**
 * Deterministic time for the lifestyle specs: `Date` is pinned (nothing else is faked) to 15:00 Asia/Ho_Chi_Minh on a fixed day, so "2–10 hours ago"
 * never crosses a local midnight whatever time the suite runs. Pinned in the PAST so nothing can be "in the future" for the database.
 */
export const PINNED_NOW = '2026-12-08T08:00:00.000Z'
export function pinDate(now: string = PINNED_NOW): void {
  beforeEach(() => { jest.useFakeTimers({ now: new Date(now), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }) })
  afterEach(() => { jest.useRealTimers() })
}
