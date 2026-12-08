import { loadEnv } from '../../src/config/env'
import { evaluateOpsAlerts, DEFAULT_THRESHOLDS, type OpsInput } from '../../src/worker/ops-alerts'
import { parseClamVersion } from '../../src/infra/storage/clamav'
import type { QueueStats } from '../../src/worker/queue-monitor'

const K = 'k'.repeat(40)
const base = {
  NODE_ENV: 'staging', APP_ORIGIN: 'https://app.example.test', DATABASE_URL: 'postgresql://u:p@db/puso', REDIS_URL: 'redis://r:6379',
  JWT_SIGNING_KEYS: JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', kid: 'kid-0001', x: 'x'.repeat(43), d: 'd'.repeat(43) }] }),
  OTP_PEPPER: 'o'.repeat(40), LOG_HASH_PEPPER: 'l'.repeat(40),
} as const
const problems = (e: Record<string, string>): string => { try { loadEnv({ ...e } as NodeJS.ProcessEnv); return '' } catch (x) { return (x as Error).message } }

describe('environment restrictions (executable, staging/production)', () => {
  it('staging/production without REFRESH_DERIVATION_KEY is refused, with it the key rule is satisfied', () => {
    expect(problems({ ...base })).toContain('REFRESH_DERIVATION_KEY: required in staging/production')
    expect(problems({ ...base, NODE_ENV: 'production' })).toContain('REFRESH_DERIVATION_KEY: required in staging/production')
    expect(problems({ ...base, REFRESH_DERIVATION_KEY: K })).not.toContain('REFRESH_DERIVATION_KEY')
  })
  it('the key must differ from OTP_PEPPER and LOG_HASH_PEPPER', () => {
    expect(problems({ ...base, REFRESH_DERIVATION_KEY: base.OTP_PEPPER })).toContain('must differ from OTP_PEPPER and LOG_HASH_PEPPER')
    expect(problems({ ...base, REFRESH_DERIVATION_KEY: base.LOG_HASH_PEPPER })).toContain('must differ from OTP_PEPPER and LOG_HASH_PEPPER')
  })
  it('fixture/test adapters are refused outside development/test, and reported together', () => {
    const m = problems({ ...base, REFRESH_DERIVATION_KEY: K, HEALTH_INGEST_FIXTURE_MODE: 'true', CATALOG_FIXTURE_MODE: 'true', LLM_PROVIDER: 'test_deterministic' })
    for (const v of ['HEALTH_INGEST_FIXTURE_MODE', 'CATALOG_FIXTURE_MODE', 'LLM_PROVIDER', 'SMS_PROVIDER']) expect(m).toContain(v)
  })
  it('error messages never contain secret values', () => { expect(problems({ ...base })).not.toContain('ooooo') })
  it('irreversible purges are OFF by default', () => {
    const e = loadEnv({ ...base, NODE_ENV: 'development', DATABASE_URL: base.DATABASE_URL, REFRESH_DERIVATION_KEY: K } as NodeJS.ProcessEnv)
    expect([e.PURGE_NOTIFICATIONS_ENABLED, e.PURGE_AI_CONVERSATIONS_ENABLED, e.PURGE_EMERGENCY_LOCATIONS_ENABLED]).toEqual([false, false, false])
  })
})

const idle = (): QueueStats => ({ at: '', queues: [
  { queue: 'domain-events', waiting: 0, active: 0, retrying: 0, failed: 0, oldestWaitingAgeSeconds: 0, processingMsAvg: 0, processingMsMax: 0 },
  { queue: 'emergency', waiting: 0, active: 0, retrying: 0, failed: 0, oldestWaitingAgeSeconds: 0, processingMsAvg: 0, processingMsMax: 0 },
], outbox: [{ class: 'emergency', unpublished: 0, oldestUnpublishedAgeSeconds: 0 }, { class: 'other', unpublished: 0, oldestUnpublishedAgeSeconds: 0 }] })
const now = new Date('2026-12-08T00:00:00Z')
const healthy = (): OpsInput => ({ stats: idle(), scanner: { reachable: true, signatureBuiltAt: new Date('2026-12-07T08:00:00Z') }, storageReachable: true, oldestPendingScanSeconds: 0, now })
const codes = (i: OpsInput) => evaluateOpsAlerts(i).map((a) => a.code)

describe('operational alerts', () => {
  it('a healthy system raises nothing', () => expect(codes(healthy())).toEqual([]))
  it('queue backlog and failed jobs: emergency is critical and has a tighter limit', () => {
    const i = healthy(); i.stats.queues[1]!.oldestWaitingAgeSeconds = DEFAULT_THRESHOLDS.emergencyOldestWaitingSeconds + 1; i.stats.queues[0]!.failed = 2
    const a = evaluateOpsAlerts(i)
    expect(a).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'queue_backlog', severity: 'critical' }), expect.objectContaining({ code: 'queue_failed_jobs', severity: 'warning' })]))
    const j = healthy(); j.stats.queues[0]!.oldestWaitingAgeSeconds = 100 // below the 300 s limit of a normal queue
    expect(codes(j)).toEqual([])
  })
  it('stalled outbox, scanner down, stale signatures, storage down, stuck scans', () => {
    const i = healthy(); i.stats.outbox[0] = { class: 'emergency', unpublished: 1, oldestUnpublishedAgeSeconds: 120 }
    i.scanner = { reachable: false, signatureBuiltAt: null }; i.storageReachable = false; i.oldestPendingScanSeconds = 2000
    expect(codes(i).sort()).toEqual(['outbox_stalled', 'scan_stuck', 'scanner_down', 'storage_down'])
    const s = healthy(); s.scanner = { reachable: true, signatureBuiltAt: new Date('2026-12-01T00:00:00Z') }
    expect(codes(s)).toEqual(['signature_stale'])
    const u = healthy(); u.scanner = { reachable: true, signatureBuiltAt: null }
    expect(codes(u)).toEqual(['signature_unknown'])
  })
  it('an unconfigured scanner/store is reported (files stay in quarantine), not treated as healthy', () => {
    const i = healthy(); i.scanner = null; i.storageReachable = null
    expect(codes(i)).toEqual(['scanner_not_configured'])
  })
})

describe('clamd VERSION parsing', () => {
  it('reads the signature build time', () => expect(parseClamVersion('ClamAV 1.4.3/27800/Tue Dec  8 07:24:43 2026')?.toISOString()).toBe('2026-12-08T07:24:43.000Z'))
  it('rejects garbage', () => { expect(parseClamVersion('PONG')).toBeNull(); expect(parseClamVersion('ClamAV 1.4/1/not a date')).toBeNull() })
})

import fs from 'node:fs'
import path from 'node:path'
import { validateEnv, parseEnvFile } from '../../scripts/validate-env'

describe('deployment environment validation (scripts/validate-env)', () => {
  const ok = { ...base, REFRESH_DERIVATION_KEY: K, SMS_PROVIDER: 'log' }
  it('development passes the application schema; production refuses the dev adapter and dev-only values', () => {
    const dev = { ...base, REFRESH_DERIVATION_KEY: K, APP_ORIGIN: 'http://localhost:5173' }
    expect(validateEnv(dev, 'development')).toEqual([])
    const p = validateEnv({ ...ok, APP_ORIGIN: 'http://x.test', MIGRATION_DATABASE_URL: 'postgresql://puso_migrator:p@db/puso', LOG_PRETTY: 'true', PURGE_NOTIFICATIONS_ENABLED: 'true' }, 'production').join('\n')
    for (const v of ['SMS_PROVIDER', 'APP_ORIGIN', 'MIGRATION_DATABASE_URL', 'LOG_PRETTY', 'PURGE_NOTIFICATIONS_ENABLED', 'DATABASE_URL']) expect(p).toContain(v)
  })
  it('flags placeholder secrets and never prints a secret value', () => {
    const p = validateEnv({ ...ok, OTP_PEPPER: 'change-me-change-me-change-me-change-me' }, 'staging').join('\n')
    expect(p).toContain('OTP_PEPPER: looks like a placeholder')
    expect(p).not.toContain('change-me-change-me')
  })
  it('parses an env file without evaluating it', () => { expect(parseEnvFile('A=1\n# c\nB="x y"\nbad line')).toEqual({ A: '1', B: 'x y' }) })
})

describe('retention / deletion controls (no unapproved automatic deletion)', () => {
  const src = (f: string) => fs.readFileSync(path.join(__dirname, '..', '..', 'src', f), 'utf8')
  it('the maintenance jobs delete only the documented technical tables', () => {
    const m = src('worker/maintenance.ts')
    const targets = [...m.matchAll(/prisma\.(\w+)\.deleteMany/g)].map((x) => x[1]).concat([...m.matchAll(/DELETE FROM (\w+)/g)].map((x) => x[1] as string)).sort()
    expect(targets).toEqual(['ai_conversations', 'authSession', 'idempotencyKey', 'notification', 'otpChallenge', 'outboxEvent'])
  })
  it('no source file deletes clinical, consent or audit data automatically', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
    const hits = walk(path.join(__dirname, '..', '..', 'src')).filter((f) => f.endsWith('.ts') && /DELETE FROM (health_measurements|health_records|consent_records|audit_logs|file_objects|medications)\b/i.test(fs.readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
  it('the irreversible purges stay behind their PURGE_*_ENABLED switch in the worker', () => {
    const w = src('worker.ts')
    for (const [job, flag] of [['JOB_PURGE_NOTIFICATIONS', 'PURGE_NOTIFICATIONS_ENABLED'], ['JOB_PURGE_AI_CONVERSATIONS', 'PURGE_AI_CONVERSATIONS_ENABLED'], ['JOB_PURGE_EMERGENCY_LOCATIONS', 'PURGE_EMERGENCY_LOCATIONS_ENABLED']] as const) {
      expect(w).toContain(`job.name === ${job}) return env.${flag} ?`)
    }
  })
})
