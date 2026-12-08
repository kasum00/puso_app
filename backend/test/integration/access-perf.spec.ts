import { performance } from 'node:perf_hooks'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { AuditService } from '../../src/common/audit/audit.service'
import { RateLimiter } from '../../src/common/rate-limit/rate-limiter'
import { Clock, SystemClock } from '../../src/common/time/clock'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { AccessPolicy } from '../../src/modules/access'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'
import { harness } from './access-helpers'

/**
 * Phase 21 policy overhead on SYNTHETIC data (no real data, no production-scalability claim).
 *  - correctness-style assertions: query counts are constant (no N+1), plans use the indexes;
 *  - timings are printed (`[perf] …`) for PHASE_21_REPORT, and only loosely bounded here because a
 *    shared laptop's wall-clock is noise (see PHASE_21_REPORT §Performance for the limits).
 * The dataset is fixed (deterministic ids) and seeded once; re-runs reuse it.
 */
jest.setTimeout(180_000)

const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const sms = new CapturingSmsSender()
let app: NestExpressApplication
const h = harness(() => app, sms)

const VIEWER = '00000000-0000-4000-8000-0000000000aa'
const MEMBERS = 300 // people the heavy viewer looks after (10 grants each = 3,000 rows)
const NOISE_PAIRS = 3000 // unrelated pairs (10 grants each = 30,000 rows)
const log = (k: string, v: unknown) => process.stdout.write(`[perf] ${k}: ${JSON.stringify(v)}\n`)
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] as number
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] as number

async function seed(): Promise<void> {
  const seeded = (await migrator.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE id = ${VIEWER}::uuid`)[0]?.n
  if (seeded === 1) return
  await migrator.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES (${VIEWER}::uuid, '+84800000001', 'active', now())`
  const total = MEMBERS + NOISE_PAIRS * 2
  await migrator.$executeRawUnsafe(`
    INSERT INTO users (id, phone_e164, status, phone_verified_at)
    SELECT uuid_in(md5('perf-subject-' || i)::cstring), '+8480' || lpad((i + 100)::text, 8, '0'), 'active', now() FROM generate_series(1, ${total}) AS i`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO user_profiles (user_id, full_name) SELECT uuid_in(md5('perf-subject-' || i)::cstring), 'Thành viên ' || i FROM generate_series(1, ${MEMBERS}) AS i`)
  // The heavy viewer → MEMBERS subjects; noise: pair (2k+MEMBERS+1) views (2k+MEMBERS+2).
  await migrator.$executeRawUnsafe(`
    INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label)
    SELECT '${VIEWER}'::uuid, uuid_in(md5('perf-subject-' || i)::cstring), 'Người thân' FROM generate_series(1, ${MEMBERS}) AS i`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label)
    SELECT uuid_in(md5('perf-subject-' || (${MEMBERS} + 2*k - 1))::cstring), uuid_in(md5('perf-subject-' || (${MEMBERS} + 2*k))::cstring), 'x' FROM generate_series(1, ${NOISE_PAIRS}) AS k`)
  const scopes = "ARRAY['summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact']"
  await migrator.$executeRawUnsafe(`
    INSERT INTO access_grants (grant_set_id, subject_user_id, grantee_type, grantee_user_id, scope, source, granted_by, granted_at)
    SELECT uuid_in(md5('perf-set-' || i)::cstring), uuid_in(md5('perf-subject-' || i)::cstring), 'user', '${VIEWER}'::uuid, s, 'manual', uuid_in(md5('perf-subject-' || i)::cstring), now() - interval '1 hour'
    FROM generate_series(1, ${MEMBERS}) AS i, unnest(${scopes}) AS s`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO access_grants (grant_set_id, subject_user_id, grantee_type, grantee_user_id, scope, source, granted_by, granted_at)
    SELECT uuid_in(md5('perf-nset-' || k)::cstring), uuid_in(md5('perf-subject-' || (${MEMBERS} + 2*k))::cstring), 'user', uuid_in(md5('perf-subject-' || (${MEMBERS} + 2*k - 1))::cstring), s, 'manual', uuid_in(md5('perf-subject-' || (${MEMBERS} + 2*k))::cstring), now() - interval '1 hour'
    FROM generate_series(1, ${NOISE_PAIRS}) AS k, unnest(${scopes}) AS s`)
  await migrator.$executeRawUnsafe(`
    INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source)
    SELECT uuid_in(md5('perf-subject-' || i)::cstring), 'family_sharing', 0, true, 'settings' FROM generate_series(1, ${total}) AS i`)
  for (const t of ['access_grants', 'care_relationships', 'consent_records', 'users']) await migrator.$executeRawUnsafe(`ANALYZE ${t}`) // one statement per call: a prepared statement cannot hold several
}

/** A policy wired to a Prisma client that records every SQL statement. */
function countingPolicy() {
  const prisma = new PrismaService({ log: [{ emit: 'event', level: 'query' }] } as never)
  const queries: string[] = []
  ;(prisma as unknown as PrismaClient & { $on: (e: 'query', cb: (q: { query: string }) => void) => void }).$on('query', (q) => queries.push(q.query))
  const clock: Clock = new SystemClock()
  const policy = new AccessPolicy(prisma, clock, new AuditService(prisma), new RateLimiter(redis))
  return { prisma, policy, queries }
}

beforeAll(async () => {
  await seed()
  app = await startTestApp({ sms })
})
afterAll(async () => {
  await app.close()
  await migrator.$disconnect()
  redis.disconnect()
})
beforeEach(async () => { await resetRedis(redis) })

describe('policy overhead on synthetic data', () => {
  it('uses a constant number of queries however many members (no N+1)', async () => {
    const { policy, queries, prisma } = countingPolicy()
    const withMembers = async (): Promise<number> => { queries.length = 0; const r = await policy.effectiveAccess(VIEWER); expect(r.length).toBe(MEMBERS); return queries.length }
    const one = async (): Promise<number> => { queries.length = 0; const r = await policy.effectiveAccess('11111111-1111-4111-8111-111111111111'); expect(r.length).toBe(0); return queries.length }
    const [heavy, empty] = [await withMembers(), await one()]
    expect(heavy).toBe(1)
    expect(empty).toBe(1)
    const sample = (await policy.effectiveAccess(VIEWER))[0]!
    expect(sample.scopes).toHaveLength(10)
    queries.length = 0
    await policy.decide({ actorId: VIEWER, subjectId: sample.subjectId, action: 'read', resourceType: 'health_profile' })
    const grantDecision = queries.length
    queries.length = 0
    await policy.decide({ actorId: VIEWER, subjectId: VIEWER, action: 'read', resourceType: 'health_profile' })
    const selfDecision = queries.length
    queries.length = 0
    await policy.decide({ actorId: VIEWER, subjectId: '99999999-9999-4999-8999-999999999999', action: 'read', resourceType: 'health_profile' })
    const strangerDecision = queries.length
    log('queries', { effectiveAccess_300_members: heavy, effectiveAccess_0_members: empty, decide_grant: grantDecision, decide_self: selfDecision, decide_stranger: strangerDecision })
    expect([grantDecision, selfDecision, strangerDecision]).toEqual([2, 1, 2])
    await prisma.$disconnect()
  })

  it('the list and the single-subject decision use the indexes (no sequential scan of grants or relationships)', async () => {
    const explain = async (subject: string | null): Promise<string> => {
      const rows = await migrator.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(`
        EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING ON)
        SELECT r.subject_user_id, count(g.id)
        FROM care_relationships r
        JOIN users s ON s.id = r.subject_user_id AND s.status = 'active'
        LEFT JOIN access_grants g ON g.grantee_type = 'user' AND g.grantee_user_id = r.viewer_user_id AND g.subject_user_id = r.subject_user_id
          AND g.revoked_at IS NULL AND g.granted_at <= now() AND (g.expires_at IS NULL OR g.expires_at > now())
          AND COALESCE((SELECT c.granted AND (c.expires_at IS NULL OR c.expires_at > now()) FROM consent_records c WHERE c.user_id = s.id AND c.purpose = 'family_sharing' ORDER BY c.recorded_at DESC, c.id DESC LIMIT 1), false)
        WHERE r.viewer_user_id = '${VIEWER}'::uuid AND r.status = 'active' ${subject ? `AND r.subject_user_id = '${subject}'::uuid` : ''}
        GROUP BY r.id`)
      return rows.map((r) => r['QUERY PLAN']).join('\n')
    }
    const subject = (await countingPolicy().policy.effectiveAccess(VIEWER))[5]!.subjectId
    const [listPlan, onePlan] = [await explain(null), await explain(subject)]
    for (const plan of [listPlan, onePlan]) {
      expect(plan).not.toMatch(/Seq Scan on (access_grants|care_relationships|consent_records)/)
      expect(plan).toMatch(/Index (Only )?Scan|Bitmap Index Scan/)
    }
    const ms = (p: string) => Number(/Execution Time: ([\d.]+) ms/.exec(p)?.[1])
    log('explain', { list_300_members_ms: ms(listPlan), single_subject_ms: ms(onePlan), indexes_used: [...new Set([...listPlan.matchAll(/(?:using|Bitmap Index Scan on) (\w+)/g)].map((m) => m[1]))].sort() })
    expect(ms(onePlan)).toBeLessThan(500)
  })

  it('latency of decisions and lists (printed for the report; bounded only loosely)', async () => {
    const { policy, prisma } = countingPolicy()
    const members = await policy.effectiveAccess(VIEWER)
    const time = async (n: number, fn: (i: number) => Promise<unknown>): Promise<number[]> => {
      const out: number[] = []
      for (let i = 0; i < n; i++) { const t = performance.now(); await fn(i); out.push(performance.now() - t) }
      return out
    }
    await time(10, (i) => policy.decide({ actorId: VIEWER, subjectId: members[i]!.subjectId, action: 'read', resourceType: 'health_profile' })) // warm up
    const decide = await time(200, (i) => policy.decide({ actorId: VIEWER, subjectId: members[i % MEMBERS]!.subjectId, action: 'read', resourceType: 'health_profile' }))
    const list = await time(30, () => policy.effectiveAccess(VIEWER))
    const t0 = performance.now()
    await Promise.all(Array.from({ length: 100 }, (_, i) => policy.decide({ actorId: VIEWER, subjectId: members[i]!.subjectId, action: 'read', resourceType: 'health_profile' })))
    const parallel = performance.now() - t0
    log('latency_ms', { decide_p50: +median(decide).toFixed(2), decide_p95: +pct(decide, 0.95).toFixed(2), list300_p50: +median(list).toFixed(2), list300_p95: +pct(list, 0.95).toFixed(2), parallel_100_decisions_total: +parallel.toFixed(1) })
    expect(median(decide)).toBeLessThan(250)
    expect(median(list)).toBeLessThan(1000)
    await prisma.$disconnect()
  })

  it('end to end: an authorized read of another member vs a read of your own profile (HTTP, same app)', async () => {
    const [subject, viewer] = [await h.signUp('Bố'), await h.signUp('Con')]
    await h.api.put(subject, '/me/health-profile', { heightCm: 170, bloodType: 'O+' }).expect(200)
    await h.relate(viewer, subject)
    await h.share(subject, viewer, ['vitals']).then((r) => expect(r.status).toBe(200))
    const run = async (n: number, path: string, u: typeof viewer): Promise<number[]> => {
      const out: number[] = []
      for (let i = 0; i < n; i++) { const t = performance.now(); await h.api.get(u, path).expect(200); out.push(performance.now() - t) }
      return out
    }
    await run(10, `/members/${subject.userId}/health-profile`, viewer)
    const own = await run(100, '/me/health-profile', subject)
    const other = await run(100, `/members/${subject.userId}/health-profile`, viewer)
    log('http_ms', { own_p50: +median(own).toFixed(1), own_p95: +pct(own, 0.95).toFixed(1), authorized_other_p50: +median(other).toFixed(1), authorized_other_p95: +pct(other, 0.95).toFixed(1), overhead_p50: +(median(other) - median(own)).toFixed(1) })
    expect(median(other)).toBeLessThan(1000)
    // Every one of those reads was audited (append-only trail grows linearly with accesses).
    expect(await migrator.auditLog.count({ where: { actorUserId: viewer.userId, action: 'data.health_profile.read' } })).toBe(110)
  })

  it('config sanity: the perf dataset really holds the stated volume', async () => {
    const g = (await migrator.$queryRaw<{ g: number }[]>`SELECT count(*)::int AS g FROM access_grants WHERE source = 'manual' AND subject_user_id IN (SELECT subject_user_id FROM care_relationships WHERE viewer_user_id = ${VIEWER}::uuid)`)[0]?.g
    expect(g).toBe(MEMBERS * 10)
    const t = (await migrator.$queryRaw<{ t: number }[]>`SELECT count(*)::int AS t FROM access_grants`)[0]?.t as number
    log('dataset', { grants_total: t, members_of_heavy_viewer: MEMBERS })
    expect(t).toBeGreaterThanOrEqual(MEMBERS * 10 + NOISE_PAIRS * 10)
  })
})
