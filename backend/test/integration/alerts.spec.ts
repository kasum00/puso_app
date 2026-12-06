import type { NestExpressApplication } from '@nestjs/platform-express'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import request from 'supertest'
import { AuditService } from '../../src/common/audit/audit.service'
import { PrismaService } from '../../src/infra/prisma/prisma.service'
import { AccessPolicy } from '../../src/modules/access'
import { createAlert, evaluateAlerts, loadExecutableRules, onAlertCreated, type ExecutableRule, type Finding, type RuleEvaluator } from '../../src/modules/alerts'
import { defaultChannelAdapters } from '../../src/modules/notifications'
import { harness, type User } from './access-helpers'
import { CapturingSmsSender, resetRedis, startTestApp } from './helpers'

/**
 * Phase 24 (1/3): the alert-rule registry, the alert state machine and who may see an alert.
 * Every rule here is SYNTHETIC (code `synthetic_*`, type `test.*`): no clinical rule and no threshold is invented or seeded, and the
 * synthetic evaluators below exist only in this file — they are not reachable from production code (PRODUCTION_EVALUATORS is empty).
 */
let app: NestExpressApplication
const sms = new CapturingSmsSender()
const migrator = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL })
const redis = new Redis(process.env.REDIS_URL as string)
const { signUp, api, relate, share } = harness(() => app, sms)
const revoke = async (subject: User, viewer: User) => { const items = (await api.get(subject, '/me/grants').expect(200)).body.items as { id: string; granteeUserId: string | null }[]; for (const g of items.filter((x) => x.granteeUserId === viewer.userId)) await api.del(subject, `/me/grants/${g.id}`).expect(204) }
const shared = async (...a: Parameters<typeof share>) => { expect((await share(...a)).status).toBe(200) }

let prisma: PrismaService
let policy: AccessPolicy
let audit: AuditService
beforeAll(async () => {
  app = await startTestApp({ sms })
  prisma = app.get(PrismaService)
  policy = app.get(AccessPolicy, { strict: false })
  audit = app.get(AuditService, { strict: false })
})
afterAll(async () => { await retireAll(); await app.close(); await migrator.$disconnect(); redis.disconnect() })
beforeEach(async () => { await sms.settled(); await resetRedis(redis); sms.clear(); await retireAll() })

/** Approved rules cannot be deleted (by design), so tests retire them: a retired rule never executes. */
async function retireAll(): Promise<void> {
  await migrator.$executeRaw`UPDATE alert_rules SET enabled = false, approval_status = 'retired', retired_at = now() WHERE approval_status <> 'retired' AND approval_status = 'approved'`
  await migrator.$executeRaw`DELETE FROM alert_rules WHERE approval_status = 'draft'`
}

let seq = 0
const code = () => `synthetic_${Date.now()}_${++seq}`
interface RuleOpts { code?: string; version?: number; status?: 'draft' | 'approved'; enabled?: boolean; cooldown?: string; type?: string; key?: string; severity?: string }
async function rule(o: RuleOpts = {}): Promise<{ id: string; code: string }> {
  const c = o.code ?? code()
  const status = o.status ?? 'approved'
  const def = JSON.stringify({ type: o.type ?? 'test.always', key: o.key ?? 'k' })
  const wording = status === 'approved' ? JSON.stringify({ title: 'Synthetic alert', body: 'Synthetic wording for tests.' }) : null
  const rows = await migrator.$queryRaw<{ id: string }[]>`
    INSERT INTO alert_rules (code, version, kind, definition, severity, approval_status, approved_wording, approved_at, enabled, cooldown)
    VALUES (${c}, ${o.version ?? 1}, 'technical', ${def}::jsonb, ${o.severity ?? 'attention'}, ${status}, ${wording}::jsonb, ${status === 'approved' ? new Date() : null}, ${o.enabled ?? status === 'approved'}, ${o.cooldown ?? '1 hour'}::interval)
    RETURNING id::text`
  return { id: (rows[0] as { id: string }).id, code: c }
}

/** Test-only evaluator: reports one finding whose key comes from the rule definition. */
const always: RuleEvaluator = {
  type: 'test.always',
  async evaluate(r: ExecutableRule, _s, _tx, now): Promise<Finding[]> {
    const key = (r.definition as { key: string }).key
    return [{ dedupKey: key, windowFrom: new Date(now.getTime() - 3_600_000), windowTo: now, evidence: { synthetic: true } }]
  },
}
const run = (subjectId: string, evaluators: readonly RuleEvaluator[] = [always], now = new Date()) => evaluateAlerts(prisma, policy, audit, evaluators, subjectId, now)
const alertsOf = (subjectId: string) => migrator.$queryRaw<{ id: string; rule_id: string; state: string }[]>`SELECT id::text, rule_id::text, state FROM health_alerts WHERE subject_user_id = ${subjectId}::uuid ORDER BY triggered_at`

describe('rule registry', () => {
  it('an EMPTY registry is valid: nothing is evaluated, nothing is created, no error', async () => {
    const u = await signUp()
    expect(await loadExecutableRules(prisma)).toEqual([])
    expect(await run(u.userId)).toEqual({ rules: 0, unsupported: 0, findings: 0, created: 0, suppressedDuplicate: 0, suppressedCooldown: 0 })
    expect(await alertsOf(u.userId)).toEqual([])
    expect((await api.get(u, '/alerts').expect(200)).body.items).toEqual([])
  })

  it('production registers no evaluator and no rule is seeded by the migrations', async () => {
    const { PRODUCTION_EVALUATORS } = await import('../../src/modules/alerts')
    expect(PRODUCTION_EVALUATORS).toHaveLength(0)
    const total = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM alert_rules WHERE code NOT LIKE 'synthetic\_%'`
    expect(Number(total[0]?.n)).toBe(0)
  })

  it('only approved + enabled + not-retired rules run; draft, disabled and retired rules never do', async () => {
    const u = await signUp()
    await rule({ status: 'draft' })
    await rule({ status: 'approved', enabled: false })
    const retired = await rule()
    await migrator.$executeRaw`UPDATE alert_rules SET enabled = false, approval_status = 'retired', retired_at = now() WHERE id = ${retired.id}::uuid`
    expect(await loadExecutableRules(prisma)).toEqual([])
    expect((await run(u.userId)).created).toBe(0)
    const live = await rule()
    expect((await loadExecutableRules(prisma)).map((r) => r.id)).toEqual([live.id])
    expect((await run(u.userId)).created).toBe(1)
  })

  it('the database refuses to enable a rule that is not approved, and to edit or delete an approved rule', async () => {
    const draft = await rule({ status: 'draft' })
    await expect(migrator.$executeRaw`UPDATE alert_rules SET enabled = true WHERE id = ${draft.id}::uuid`).rejects.toThrow()
    const ok = await rule()
    await expect(migrator.$executeRaw`UPDATE alert_rules SET definition = '{"type":"test.always","key":"other"}'::jsonb WHERE id = ${ok.id}::uuid`).rejects.toThrow(/immutable/)
    await expect(migrator.$executeRaw`UPDATE alert_rules SET cooldown = '1 minute'::interval WHERE id = ${ok.id}::uuid`).rejects.toThrow(/immutable/)
    await expect(migrator.$executeRaw`DELETE FROM alert_rules WHERE id = ${ok.id}::uuid`).rejects.toThrow()
    await migrator.$executeRaw`UPDATE alert_rules SET enabled = false WHERE id = ${ok.id}::uuid` // the one allowed edit
    await migrator.$executeRaw`UPDATE alert_rules SET approval_status = 'retired', retired_at = now() WHERE id = ${ok.id}::uuid`
    await expect(migrator.$executeRaw`UPDATE alert_rules SET approval_status = 'approved', retired_at = NULL WHERE id = ${ok.id}::uuid`).rejects.toThrow()
  })

  it('a clinical rule cannot be approved without a clinical owner and an evidence reference', async () => {
    await expect(migrator.$executeRaw`
      INSERT INTO alert_rules (code, version, kind, definition, severity, approval_status, approved_wording, approved_at, enabled)
      VALUES (${code()}, 1, 'clinical', '{"type":"test.always"}'::jsonb, 'attention', 'approved', '{"title":"t","body":"b"}'::jsonb, now(), true)`).rejects.toThrow()
  })

  it('the application role can read the registry but never write it', async () => {
    await expect(prisma.$executeRaw`INSERT INTO alert_rules (code, version, kind, definition, severity) VALUES ('x', 1, 'technical', '{}'::jsonb, 'monitor')`).rejects.toThrow(/permission denied/i)
    await expect(prisma.$executeRaw`UPDATE alert_rules SET enabled = false`).rejects.toThrow(/permission denied/i)
  })

  it('an approved rule whose type nobody implements is skipped and counted, never guessed at', async () => {
    const u = await signUp()
    await rule({ type: 'unknown.type' })
    expect(await run(u.userId)).toMatchObject({ rules: 1, unsupported: 1, created: 0 })
  })

  it('a new rule version is a new row: old alerts keep pointing at the version that created them', async () => {
    const u = await signUp()
    const c = code()
    const v1 = await rule({ code: c, version: 1, key: 'a' })
    expect((await run(u.userId)).created).toBe(1)
    await migrator.$executeRaw`UPDATE alert_rules SET enabled = false, approval_status = 'retired', retired_at = now() WHERE id = ${v1.id}::uuid`
    const v2 = await rule({ code: c, version: 2, key: 'a' })
    expect((await run(u.userId)).created).toBe(1) // the open alert belongs to v1, so v2's identical finding is NOT suppressed by it
    const rows = await alertsOf(u.userId)
    expect(rows.map((r) => r.rule_id).sort()).toEqual([v1.id, v2.id].sort())
    const list = (await api.get(u, '/alerts').expect(200)).body.items as { ruleCode: string; ruleVersion: string }[]
    expect(list.map((a) => a.ruleVersion).sort()).toEqual(['1', '2'])
    expect(list.every((a) => a.ruleCode === c)).toBe(true)
  })
})

describe('dedup, cooldown and concurrency', () => {
  it('the same condition while an alert is open creates one alert', async () => {
    const u = await signUp()
    await rule()
    expect((await run(u.userId)).created).toBe(1)
    expect(await run(u.userId)).toMatchObject({ created: 0, suppressedCooldown: 1 })
    expect(await alertsOf(u.userId)).toHaveLength(1)
  })

  it('a different condition key is a different alert', async () => {
    const u = await signUp()
    const r = await rule({ key: 'one' })
    const rules = (await loadExecutableRules(prisma)).filter((x) => x.id === r.id)
    const other: Finding = { dedupKey: 'two', windowFrom: new Date(), windowTo: new Date(), evidence: {} }
    await prisma.$transaction((tx) => createAlert(tx, policy, audit, rules[0] as ExecutableRule, u.userId, { ...other, dedupKey: 'one' }, new Date()))
    await prisma.$transaction((tx) => createAlert(tx, policy, audit, rules[0] as ExecutableRule, u.userId, other, new Date()))
    expect(await alertsOf(u.userId)).toHaveLength(2)
  })

  it('after the alert is resolved the cooldown still holds, and expires on time', async () => {
    const u = await signUp()
    await rule({ cooldown: '1 hour' })
    const t0 = new Date()
    expect((await run(u.userId, [always], t0)).created).toBe(1)
    const [a] = await alertsOf(u.userId)
    await api.get(u, `/alerts/${a?.id}`).expect(200)
    expect((await patch(u, a?.id as string, 'resolved')).status).toBe(200)
    expect(await run(u.userId, [always], new Date(t0.getTime() + 30 * 60_000))).toMatchObject({ created: 0, suppressedCooldown: 1 })
    expect(await run(u.userId, [always], new Date(t0.getTime() + 61 * 60_000))).toMatchObject({ created: 1 })
    expect(await alertsOf(u.userId)).toHaveLength(2)
  })

  it('concurrent creation of the same condition yields exactly one alert', async () => {
    const u = await signUp()
    await rule()
    const results = await Promise.all(Array.from({ length: 12 }, () => run(u.userId)))
    expect(results.reduce((n, r) => n + r.created, 0)).toBe(1)
    expect(await alertsOf(u.userId)).toHaveLength(1)
    const events = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM outbox_events WHERE type = 'alert.alert.created' AND payload->>'subjectId' = ${u.userId}`
    expect(Number(events[0]?.n)).toBe(1)
  })
})

const patch = (u: User, id: string, state: string, note?: string) => request(app.getHttpServer()).patch(`/api/v1/alerts/${id}`).set('Authorization', `Bearer ${u.access}`).send({ state, ...(note ? { note } : {}) })

describe('alert state machine', () => {
  async function fresh() {
    const subject = await signUp('Chủ')
    await rule()
    await run(subject.userId)
    const [a] = await alertsOf(subject.userId)
    return { subject, id: (a as { id: string }).id }
  }

  it('walks new → acknowledged → follow_up → resolved, recording every step; resolved is final', async () => {
    const { subject, id } = await fresh()
    expect((await patch(subject, id, 'acknowledged', 'đã xem').expect(200)).body.state).toBe('acknowledged')
    expect((await patch(subject, id, 'follow_up').expect(200)).body.state).toBe('follow_up')
    expect((await patch(subject, id, 'resolved').expect(200)).body.state).toBe('resolved')
    const events = await migrator.$queryRaw<{ from_state: string | null; to_state: string }[]>`SELECT from_state, to_state FROM alert_events WHERE alert_id = ${id}::uuid ORDER BY id`
    expect(events.map((e) => `${e.from_state}>${e.to_state}`)).toEqual(['null>new', 'new>acknowledged', 'acknowledged>follow_up', 'follow_up>resolved'])
    for (const s of ['acknowledged', 'follow_up', 'resolved']) {
      const r = await patch(subject, id, s)
      expect(r.status).toBe(409)
      expect(r.body.code).toBe('INVALID_STATE_TRANSITION')
    }
  })

  it('refuses backward and repeated transitions', async () => {
    const { subject, id } = await fresh()
    await patch(subject, id, 'follow_up').expect(200)
    expect((await patch(subject, id, 'acknowledged')).status).toBe(409)
    expect((await patch(subject, id, 'follow_up')).status).toBe(409)
    expect((await patch(subject, id, 'new')).status).toBe(422)
  })

  it('two concurrent resolves: one wins, one is a clean 409, and exactly one event is recorded', async () => {
    const { subject, id } = await fresh()
    const [a, b] = await Promise.all([patch(subject, id, 'resolved'), patch(subject, id, 'resolved')])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    const n = await migrator.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM alert_events WHERE alert_id = ${id}::uuid AND to_state = 'resolved'`
    expect(Number(n[0]?.n)).toBe(1)
  })

  it('history is append-only for the application role; alert facts cannot be edited', async () => {
    const { id } = await fresh()
    await expect(prisma.$executeRaw`UPDATE alert_events SET to_state = 'new' WHERE alert_id = ${id}::uuid`).rejects.toThrow(/permission denied/i)
    await expect(prisma.$executeRaw`DELETE FROM alert_events WHERE alert_id = ${id}::uuid`).rejects.toThrow(/permission denied/i)
    await expect(prisma.$executeRaw`UPDATE health_alerts SET severity = 'urgent' WHERE id = ${id}::uuid`).rejects.toThrow(/immutable/)
  })

  it('the note is bounded and is never copied into the audit trail', async () => {
    const { subject, id } = await fresh()
    expect((await patch(subject, id, 'acknowledged', 'x'.repeat(301))).status).toBe(422)
    await patch(subject, id, 'acknowledged', 'ghi chú riêng tư').expect(200)
    const logs = await migrator.auditLog.findMany({ where: { resourceId: id } })
    expect(JSON.stringify(logs, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('riêng tư')
  })
})

describe('who may see an alert (checked on every read)', () => {
  async function scenario() {
    const [subject, family, stranger] = [await signUp('Bố'), await signUp('Con'), await signUp('Người lạ')]
    await relate(family, subject)
    await rule()
    await run(subject.userId)
    const [a] = await alertsOf(subject.userId)
    return { subject, family, stranger, id: (a as { id: string }).id }
  }

  it('self sees it; a relative sees it only with the alerts scope; a stranger gets 404', async () => {
    const { subject, family, stranger, id } = await scenario()
    await api.get(subject, `/alerts/${id}`).expect(200)
    expect((await api.get(family, `/alerts/${id}`)).status).toBe(403) // related but nothing granted: the missing scope is named
    await share(subject, family, ['vitals'])
    expect((await api.get(family, `/alerts/${id}`)).status).toBe(403)
    expect((await api.get(family, `/alerts?memberId=${subject.userId}`)).status).toBe(403) // explicit member: missing scope is named
    await share(subject, family, ['alerts'])
    expect((await api.get(family, `/alerts/${id}`).expect(200)).body.id).toBe(id)
    expect((await api.get(family, `/alerts?memberId=${subject.userId}`).expect(200)).body.items).toHaveLength(1)
    expect((await api.get(stranger, `/alerts/${id}`)).status).toBe(404)
    expect((await api.get(stranger, `/alerts?memberId=${subject.userId}`)).status).toBe(404)
    expect((await api.get(stranger, '/alerts').expect(200)).body.items).toEqual([])
  })

  it('a grant never lets the relative change the alert (owner-only writes)', async () => {
    const { subject, family, id } = await scenario()
    await share(subject, family, ['alerts'], { level: 'read_write' })
    expect((await patch(family, id, 'acknowledged')).status).toBe(403)
    expect((await api.get(subject, `/alerts/${id}`).expect(200)).body.state).toBe('new')
  })

  it('revoking the grant hides the alert at once; withdrawing family sharing does too', async () => {
    const { subject, family, id } = await scenario()
    await shared(subject, family, ['alerts'])
    await api.get(family, `/alerts/${id}`).expect(200)
    await revoke(subject, family)
    expect((await api.get(family, `/alerts/${id}`)).status).toBe(403)
    await shared(subject, family, ['alerts'])
    await api.get(family, `/alerts/${id}`).expect(200)
    await api.put(subject, '/me/consents/family_sharing', { granted: false, textVersion: '0' }).expect(200)
    expect((await api.get(family, `/alerts/${id}`)).status).toBe(403)
  })

  it('read state is per recipient', async () => {
    const { subject, family, id } = await scenario()
    await shared(subject, family, ['alerts'])
    await api.post(family, `/alerts/${id}/read`).expect(204)
    expect((await api.get(family, `/alerts/${id}`).expect(200)).body.read).toBe(true)
    expect((await api.get(subject, `/alerts/${id}`).expect(200)).body.read).toBe(false)
  })

  it('a stranger cannot mark an alert read or probe ids', async () => {
    const { stranger, id } = await scenario()
    expect((await api.post(stranger, `/alerts/${id}/read`)).status).toBe(404)
    expect((await api.get(stranger, '/alerts/00000000-0000-4000-8000-000000000000')).status).toBe(404)
  })

  it('a suspended account is refused', async () => {
    const { subject, id } = await scenario()
    await migrator.user.update({ where: { id: subject.userId }, data: { status: 'suspended' } })
    expect([401, 403]).toContain((await api.get(subject, `/alerts/${id}`)).status)
    await migrator.user.update({ where: { id: subject.userId }, data: { status: 'active' } })
  })
})

describe('alert → notification (worker handler)', () => {
  it('notifies the subject and each current grantee exactly once, with no measurement or wording in the row', async () => {
    const [subject, family, unrelated] = [await signUp('Bố'), await signUp('Con'), await signUp('Lạ')]
    await relate(family, subject)
    await shared(subject, family, ['alerts'])
    await rule()
    await run(subject.userId)
    const [a] = await alertsOf(subject.userId)
    const job = { data: { outboxId: '1', type: 'alert.alert.created', payload: { alertId: (a as { id: string }).id, subjectId: subject.userId }, createdAt: new Date().toISOString() } }
    const deps = { prisma, policy, audit, evaluators: [], adapters: defaultChannelAdapters(), now: () => new Date() }
    await onAlertCreated(deps, job)
    await onAlertCreated(deps, job) // redelivery
    const rows = await migrator.notification.findMany({ where: { sourceKey: `alert:${(a as { id: string }).id}` } })
    expect(rows.map((r) => r.recipientUserId).sort()).toEqual([subject.userId, family.userId].sort())
    expect(JSON.stringify(rows)).not.toMatch(/Synthetic|evidence/)
    expect((await api.get(unrelated, '/notifications').expect(200)).body.items).toEqual([])
    expect((await api.get(family, '/notifications').expect(200)).body.items).toHaveLength(1)
    await revoke(subject, family)
    expect((await api.get(family, '/notifications').expect(200)).body.items).toEqual([]) // revoked after creation: hidden at read time
  })
})
