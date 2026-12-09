import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'

/**
 * Migration policy tests (MIGRATION_POLICY.md, Phase 19.1 M-3). All work happens in throw-away
 * databases created and dropped here; `puso` and `puso_test` are never touched.
 *  1. empty database → every migration applies, status is clean, no drift;
 *  2. upgrade: previous release's migrations + realistic data → latest migration applies and
 *     converts the data;
 *  3. backup (pg_dump -Fc) of the upgraded database → restore into another empty database →
 *     same data, same migration history, and the restored database accepts the app role.
 */
jest.setTimeout(180_000)

const ROOT = path.join(__dirname, '..', '..')
const MIG_URL = process.env.MIGRATION_DATABASE_URL as string
const suffix = randomUUID().slice(0, 8)
const DBS = { empty: `puso_mig_empty_${suffix}`, upgrade: `puso_mig_upgrade_${suffix}`, upgrade191: `puso_mig_u191_${suffix}`, upgrade20: `puso_mig_u20_${suffix}`, upgrade21: `puso_mig_u21_${suffix}`, upgrade22: `puso_mig_u22_${suffix}`, upgrade24: `puso_mig_u24_${suffix}`, restore: `puso_mig_restore_${suffix}` }
const urlFor = (db: string) => MIG_URL.replace(/\/puso_test(\?|$)/, `/${db}$1`)
const admin = new PrismaClient({ datasourceUrl: MIG_URL })
const clients: PrismaClient[] = []
const client = (db: string) => {
  const c = new PrismaClient({ datasourceUrl: urlFor(db) })
  clients.push(c)
  return c
}

function prisma(db: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'prisma-as-migrator.js'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, MIGRATION_DATABASE_URL: urlFor(db) },
  })
}

const migrations = fs.readdirSync(path.join(ROOT, 'prisma', 'migrations')).filter((d) => /^\d{14}_/.test(d)).sort()

/** pg_dump/pg_restore from the compose container (same major as the server), else from PATH (CI). */
function pgTool(tool: 'pg_dump' | 'pg_restore', args: string[], input?: Buffer): SpawnSyncReturns<Buffer> {
  const u = new URL(MIG_URL)
  const conn = ['-h', '127.0.0.1', '-U', decodeURIComponent(u.username)]
  const compose = spawnSync('docker', ['compose', 'ps', '-q', 'postgres'], { cwd: ROOT, encoding: 'utf8' })
  const inDocker = compose.status === 0 && compose.stdout.trim().length > 0
  const opts = { input, maxBuffer: 512 * 1024 * 1024, env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password) } }
  if (inDocker) return spawnSync('docker', ['compose', 'exec', '-T', '-e', `PGPASSWORD=${decodeURIComponent(u.password)}`, 'postgres', tool, ...conn, ...args], { ...opts, cwd: ROOT })
  return spawnSync(tool, [...conn, '-p', u.port || '5432', ...args], opts)
}

beforeAll(async () => {
  for (const db of Object.values(DBS)) await admin.$executeRawUnsafe(`CREATE DATABASE ${db}`)
})
afterAll(async () => {
  await Promise.all(clients.map((c) => c.$disconnect()))
  for (const db of Object.values(DBS)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`)
  await admin.$disconnect()
})

it('has at least two migrations and never rewrites history (names are timestamped and ordered)', () => {
  expect(migrations.length).toBeGreaterThanOrEqual(2)
  expect(new Set(migrations).size).toBe(migrations.length)
})

it('applies every migration to an empty database; status clean; no drift against schema.prisma', async () => {
  const deploy = prisma(DBS.empty, ['migrate', 'deploy'])
  expect(deploy.status).toBe(0)
  const status = prisma(DBS.empty, ['migrate', 'status'])
  expect(status.stdout).toMatch(/Database schema is up to date/)
  const diff = prisma(DBS.empty, ['migrate', 'diff', '--from-schema-datasource', 'prisma/schema.prisma', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'])
  expect(diff.status).toBe(0)
  expect(diff.stdout.trim()).toBe('-- This is an empty migration.')
  const db = client(DBS.empty)
  const applied = await db.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`
  expect(applied.map((r) => r.migration_name)).toEqual(migrations)
  // Partial indexes exist only in SQL (Prisma cannot express them and `migrate diff` does not report them): this list is their guard.
  const partial = await db.$queryRaw<{ n: string }[]>`SELECT indexname AS n FROM pg_indexes WHERE schemaname = 'public' AND indexdef LIKE '% WHERE %' AND tablename NOT LIKE '%\_p%' AND tablename NOT LIKE '%\_default' ORDER BY 1`
  expect(partial.map((r) => r.n)).toEqual([
    'access_grants_active_provider_idx', 'access_grants_active_user_idx', 'access_grants_by_grantee_idx', 'access_requests_pending_idx', 'auth_sessions_revoked_idx', 'care_tasks_open_uq',
    'deletion_requests_one_pending_idx', 'doctors_provider_idx', 'dose_events_open_idx', 'emergency_contacts_linked_idx', 'emergency_events_open_idx', 'family_invitations_pending_idx', 'file_objects_scan_idx', 'health_alerts_open_dedup_idx',
    'health_measurements_group_idx', 'health_measurements_latest_idx', 'health_measurements_list_idx', 'health_records_subject_idx', 'lifestyle_goals_active_uq', 'lifestyle_reminders_due_idx', 'medical_history_items_user_idx',
    'notification_deliveries_status_idx', 'notifications_dedup_idx', 'notifications_unread_idx', 'outbox_events_unpublished_idx', 'program_enrollments_active_uq', 'refresh_tokens_replaced_by_idx',
  ])
})

/** Applies the migrations up to and including `last` to `dbName`, from a temporary copy (the release as it was). */
function deployUpTo(dbName: string, last: string): void {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puso-mig-'))
  try {
    fs.copyFileSync(path.join(ROOT, 'prisma', 'schema.prisma'), path.join(tmp, 'schema.prisma'))
    fs.mkdirSync(path.join(tmp, 'migrations'))
    fs.copyFileSync(path.join(ROOT, 'prisma', 'migrations', 'migration_lock.toml'), path.join(tmp, 'migrations', 'migration_lock.toml'))
    for (const m of migrations.filter((n) => n <= last)) fs.cpSync(path.join(ROOT, 'prisma', 'migrations', m), path.join(tmp, 'migrations', m), { recursive: true })
    expect(prisma(dbName, ['migrate', 'deploy', '--schema', path.join(tmp, 'schema.prisma')]).status).toBe(0)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
const PHASE_19 = '20261204000000_auth'
const PHASE_19_1 = '20261204000100_auth_hardening'
const PHASE_20 = '20261205000000_identity_consent'
const PHASE_21 = '20261206000200_grants_cascade_erasure'
const PHASE_22 = '20261207000000_health_data'
const PHASE_24 = '20261208000000_alerts_notifications_emergency'

it('upgrades a Phase 19 database, with data, through every later migration to the latest', async () => {
  deployUpTo(DBS.upgrade, PHASE_19)
  const db = client(DBS.upgrade)
  // Data shaped like Phase 19 (before 20261204000100_auth_hardening): a `locked` account.
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES
    ('11111111-1111-4111-8111-111111111111', '+84901111111', 'active', now()),
    ('22222222-2222-4222-8222-222222222222', '+84902222222', 'locked', now())`
  await db.$executeRaw`INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', now() + interval '30 days')`
  await db.$executeRaw`INSERT INTO refresh_tokens (session_id, token_hash, expires_at) VALUES ('33333333-3333-4333-8333-333333333333', 'h1', now() + interval '30 days')`
  await db.$executeRaw`INSERT INTO otp_challenges (phone_e164, purpose, code_hash, delivery_status, expires_at) VALUES ('+84901111111', 'login', 'x', 'dev_logged', now())`

  const deploy = prisma(DBS.upgrade, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)

  const statuses = await db.$queryRaw<{ status: string }[]>`SELECT status FROM users ORDER BY id`
  expect(statuses.map((r) => r.status)).toEqual(['active', 'suspended'])
  // New values are accepted, the removed one is not.
  await db.$executeRaw`UPDATE otp_challenges SET delivery_status = 'cancelled'`
  await db.$executeRaw`UPDATE auth_sessions SET revoked_at = now(), revoke_reason = 'account_suspended'`
  await expect(db.$executeRaw`UPDATE users SET status = 'locked' WHERE id = '11111111-1111-4111-8111-111111111111'`).rejects.toThrow()
  const idx = await db.$queryRaw<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN
    ('auth_sessions_user_idx', 'auth_sessions_expires_idx', 'auth_sessions_revoked_idx', 'otp_challenges_created_idx', 'refresh_tokens_replaced_by_idx', 'auth_sessions_user_active_idx')`
  expect(idx.map((r) => r.indexname).sort()).toEqual(['auth_sessions_expires_idx', 'auth_sessions_revoked_idx', 'auth_sessions_user_idx', 'otp_challenges_created_idx', 'refresh_tokens_replaced_by_idx'])
  await db.$executeRaw`INSERT INTO audit_logs (actor_type, action, subject_user_id, outcome) VALUES ('system', 'auth.account.status_changed', '22222222-2222-4222-8222-222222222222', 'allowed')`
  // Phase 20 objects exist on the upgraded database; give the dump below something to carry.
  await db.$executeRaw`INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source) VALUES ('11111111-1111-4111-8111-111111111111', 'device_data', 0, true, 'onboarding')`
  await db.$executeRaw`INSERT INTO health_profiles (user_id, height_cm, blood_type, goals, medical_history_status) VALUES ('11111111-1111-4111-8111-111111111111', 162.5, 'O+', ARRAY['x'], 'none_known')`
  await db.$executeRaw`INSERT INTO medical_history_items (user_id, category, label) VALUES ('11111111-1111-4111-8111-111111111111', 'allergy', 'Bụi')`
  await db.$executeRaw`INSERT INTO deletion_requests (user_id, scheduled_for) VALUES ('22222222-2222-4222-8222-222222222222', now() + interval '30 days')`
  // Phase 21 objects carry data into the backup below.
  await db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label) VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'Con')`
  await db.$executeRaw`INSERT INTO access_grants (grant_set_id, subject_user_id, grantee_type, grantee_user_id, scope, source, granted_by) VALUES (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'user', '22222222-2222-4222-8222-222222222222', 'vitals', 'manual', '11111111-1111-4111-8111-111111111111')`
  await db.$executeRaw`INSERT INTO family_invitations (inviter_user_id, invitee_phone_e164, relation_label, direction, expires_at) VALUES ('11111111-1111-4111-8111-111111111111', '+84909999999', 'x', 'i_care_for_them', now() + interval '7 days')`
})

it('upgrades a Phase 19.1 database (migration 20261204000100 applied) to Phase 20 without touching existing data', async () => {
  deployUpTo(DBS.upgrade191, PHASE_19_1)
  const db = client(DBS.upgrade191)
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at, email) VALUES
    ('11111111-1111-4111-8111-111111111111', '+84901111111', 'active', now(), 'a@example.com'),
    ('22222222-2222-4222-8222-222222222222', '+84902222222', 'suspended', now(), NULL),
    ('44444444-4444-4444-8444-444444444444', '+84904444444', 'deletion_pending', now(), NULL)`
  await db.$executeRaw`INSERT INTO user_profiles (user_id, full_name, sex, usage_role) VALUES ('11111111-1111-4111-8111-111111111111', 'Người Thử', 'female', 'self')`
  await db.$executeRaw`INSERT INTO auth_sessions (id, user_id, expires_at, revoked_at, revoke_reason) VALUES
    ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', now() + interval '30 days', NULL, NULL),
    ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', now() + interval '30 days', now(), 'account_suspended')`
  await db.$executeRaw`INSERT INTO audit_logs (actor_type, action, subject_user_id, outcome) VALUES ('user', 'auth.login.succeeded', '11111111-1111-4111-8111-111111111111', 'allowed'), ('system', 'auth.account.status_changed', '22222222-2222-4222-8222-222222222222', 'allowed')`
  const purposesBefore = await db.$queryRaw`SELECT code, version, published_at FROM consent_purposes ORDER BY code`
  const before = {
    users: await db.$queryRaw`SELECT id, status, email FROM users ORDER BY id`,
    profiles: await db.$queryRaw`SELECT user_id, full_name, sex, usage_role FROM user_profiles`,
    sessions: await db.$queryRaw`SELECT id, revoke_reason FROM auth_sessions ORDER BY id`,
    audit: await db.$queryRaw`SELECT action, subject_user_id FROM audit_logs ORDER BY action`,
  }

  const deploy = prisma(DBS.upgrade191, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade191, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)

  expect({
    users: await db.$queryRaw`SELECT id, status, email FROM users ORDER BY id`,
    profiles: await db.$queryRaw`SELECT user_id, full_name, sex, usage_role FROM user_profiles`,
    sessions: await db.$queryRaw`SELECT id, revoke_reason FROM auth_sessions ORDER BY id`,
    audit: await db.$queryRaw`SELECT action, subject_user_id FROM audit_logs ORDER BY action`,
  }).toEqual(before)
  expect(await db.$queryRaw`SELECT code, version, published_at FROM consent_purposes WHERE code NOT IN ('lifestyle_self_report', 'lifestyle_family_checkin') ORDER BY code`).toEqual(purposesBefore) // Phases 32 and 35 add one purpose each; the Phase 20 upgrade itself must not touch the others
  // Existing profile is "not onboarded" (NULL), not silently completed.
  expect((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM user_profiles WHERE onboarding_completed_at IS NOT NULL`)[0]?.n).toBe(0)
  for (const t of ['health_profiles', 'medical_history_items', 'consent_records', 'deletion_requests']) {
    expect((await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n).toBe(0)
  }

  // Role permissions of the application role on the new tables (least privilege).
  const priv = async (table: string, p: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('puso_app', '${table}', '${p}') AS ok`))[0]?.ok
  expect([await priv('consent_records', 'INSERT'), await priv('consent_records', 'SELECT'), await priv('consent_records', 'UPDATE'), await priv('consent_records', 'DELETE')]).toEqual([true, true, false, false])
  expect([await priv('health_profiles', 'UPDATE'), await priv('health_profiles', 'DELETE'), await priv('deletion_requests', 'DELETE'), await priv('medical_history_items', 'DELETE')]).toEqual([true, false, false, true])
  // The new constraints and the append-only trigger are live.
  await db.$executeRaw`INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source) VALUES ('11111111-1111-4111-8111-111111111111', 'notifications', 0, true, 'settings')`
  await expect(db.$executeRaw`UPDATE consent_records SET granted = false`).rejects.toThrow(/append-only/)
  await expect(db.$executeRaw`DELETE FROM consent_records`).rejects.toThrow(/append-only/)
  await expect(db.$executeRaw`INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source) VALUES ('11111111-1111-4111-8111-111111111111', 'nope', 0, true, 'settings')`).rejects.toThrow()
  await expect(db.$executeRaw`INSERT INTO health_profiles (user_id, height_cm) VALUES ('11111111-1111-4111-8111-111111111111', 10)`).rejects.toThrow()
  await expect(db.$executeRaw`INSERT INTO medical_history_items (user_id, category, label, source) VALUES ('11111111-1111-4111-8111-111111111111', 'other', 'x', 'self_verified')`).rejects.toThrow()
  await db.$executeRaw`INSERT INTO deletion_requests (user_id, scheduled_for) VALUES ('44444444-4444-4444-8444-444444444444', now() + interval '30 days')`
  await expect(db.$executeRaw`INSERT INTO deletion_requests (user_id, scheduled_for) VALUES ('44444444-4444-4444-8444-444444444444', now() + interval '31 days')`).rejects.toThrow() // one pending per user
})

it('upgrades a Phase 20 database to Phase 21: data untouched, new tables empty, constraints/triggers/roles live', async () => {
  deployUpTo(DBS.upgrade20, PHASE_20)
  const db = client(DBS.upgrade20)
  const [A, B, C] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
  // On Phase 20 an email is unique; after Phase 21 it is a non-unique, unverified attribute (BD-37).
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at, email) VALUES
    (${A}::uuid, '+84901111111', 'active', now(), 'a@example.com'), (${B}::uuid, '+84902222222', 'active', now(), NULL), (${C}::uuid, '+84903333333', 'active', now(), NULL)`
  await db.$executeRaw`INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source) VALUES (${A}::uuid, 'family_sharing', 0, true, 'settings')`
  await db.$executeRaw`INSERT INTO health_profiles (user_id, height_cm, blood_type, goals) VALUES (${A}::uuid, 170.5, 'A+', ARRAY['x'])`
  await expect(db.$executeRaw`UPDATE users SET email = 'a@example.com' WHERE id = ${B}::uuid`).rejects.toThrow(/already exists|unique|duplicate/i)
  const before = {
    users: await db.$queryRaw`SELECT id, status, phone_e164 FROM users ORDER BY id`,
    consents: await db.$queryRaw`SELECT user_id, purpose, granted FROM consent_records`,
    health: await db.$queryRaw`SELECT user_id, height_cm, blood_type FROM health_profiles`,
  }

  const deploy = prisma(DBS.upgrade20, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade20, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  expect({
    users: await db.$queryRaw`SELECT id, status, phone_e164 FROM users ORDER BY id`,
    consents: await db.$queryRaw`SELECT user_id, purpose, granted FROM consent_records`,
    health: await db.$queryRaw`SELECT user_id, height_cm, blood_type FROM health_profiles`,
  }).toEqual(before)
  for (const t of ['care_relationships', 'family_invitations', 'access_grants', 'access_requests', 'provider_data_requests', 'provider_data_request_items']) {
    expect((await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n).toBe(0)
  }
  await db.$executeRaw`UPDATE users SET email = 'a@example.com' WHERE id = ${B}::uuid` // no longer unique

  // Least privilege for the application role: no DELETE on any Phase 21 table, no TRUNCATE.
  const priv = async (table: string, p: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('puso_app', '${table}', '${p}') AS ok`))[0]?.ok
  for (const t of ['care_relationships', 'family_invitations', 'access_grants', 'access_requests', 'provider_data_requests', 'provider_data_request_items']) {
    expect([t, await priv(t, 'SELECT'), await priv(t, 'INSERT'), await priv(t, 'UPDATE'), await priv(t, 'DELETE'), await priv(t, 'TRUNCATE')]).toEqual([t, true, true, true, false, false])
  }

  // CHECKs, partial unique indexes and state-machine triggers.
  await expect(db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label) VALUES (${A}::uuid, ${A}::uuid, 'Tôi')`).rejects.toThrow()
  await db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label) VALUES (${B}::uuid, ${A}::uuid, 'Con')`
  await expect(db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label) VALUES (${B}::uuid, ${A}::uuid, 'Con')`).rejects.toThrow() // one active per pair
  await expect(db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label, role) VALUES (${C}::uuid, ${A}::uuid, 'x', 'guardian')`).rejects.toThrow() // no guardianship role
  await db.$executeRaw`UPDATE care_relationships SET status = 'removed', removed_at = now() WHERE viewer_user_id = ${B}::uuid`
  await expect(db.$executeRaw`UPDATE care_relationships SET status = 'active', removed_at = NULL`).rejects.toThrow(/is final|cannot change/)
  const grant = (scope: string, by: string, grantee = B, extra = '') =>
    db.$executeRawUnsafe(`INSERT INTO access_grants (grant_set_id, subject_user_id, grantee_type, grantee_user_id, scope, source, granted_by${extra ? ', ' + extra.split('=')[0] : ''}) VALUES (gen_random_uuid(), '${A}', 'user', '${grantee}', '${scope}', 'manual', '${by}'${extra ? ', ' + extra.split('=')[1] : ''})`)
  await grant('vitals', A)
  await expect(grant('vitals', A)).rejects.toThrow() // one active row per (subject, grantee, scope)
  await expect(grant('everything', A, C)).rejects.toThrow() // unknown scope
  await expect(grant('records', B, C)).rejects.toThrow() // only the subject grants
  await expect(grant('records', A, A)).rejects.toThrow() // no self grant
  await expect(db.$executeRaw`UPDATE access_grants SET scope = 'records'`).rejects.toThrow(/only revocation/)
  await expect(db.$executeRaw`DELETE FROM access_grants`).rejects.toThrow(/never deleted/)
  await db.$executeRaw`UPDATE access_grants SET revoked_at = now(), revoked_by = ${A}::uuid, revoke_reason = 'subject'`
  await expect(db.$executeRaw`UPDATE access_grants SET revoke_reason = 'replaced'`).rejects.toThrow(/revoked grant cannot change/)
  await grant('vitals', A) // a new active row after revocation is allowed
  // Erasing a user removes their grants through the foreign key even though nobody can DELETE a grant directly.
  const D = '44444444-4444-4444-8444-444444444444'
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES (${D}::uuid, '+84904444444', 'active', now())`
  await db.$executeRaw`INSERT INTO care_relationships (viewer_user_id, subject_user_id, relation_label) VALUES (${D}::uuid, ${A}::uuid, 'Con')`
  await db.$executeRaw`INSERT INTO access_grants (grant_set_id, subject_user_id, grantee_type, grantee_user_id, scope, source, granted_by) VALUES (gen_random_uuid(), ${A}::uuid, 'user', ${D}::uuid, 'summary', 'manual', ${A}::uuid)`
  await expect(db.$executeRaw`DELETE FROM access_grants WHERE grantee_user_id = ${D}::uuid`).rejects.toThrow(/never deleted/)
  await db.$executeRaw`DELETE FROM users WHERE id = ${D}::uuid`
  expect((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_grants WHERE grantee_user_id = ${D}::uuid`)[0]?.n).toBe(0)
  await db.$executeRaw`INSERT INTO access_requests (requester_user_id, subject_user_id, scopes, expires_at) VALUES (${B}::uuid, ${A}::uuid, ARRAY['vitals'], now() + interval '1 day')`
  await expect(db.$executeRaw`INSERT INTO access_requests (requester_user_id, subject_user_id, scopes, expires_at) VALUES (${B}::uuid, ${A}::uuid, ARRAY['meds'], now() + interval '1 day')`).rejects.toThrow() // one pending per pair
  await expect(db.$executeRaw`INSERT INTO access_requests (requester_user_id, subject_user_id, scopes, expires_at, status, decided_at) VALUES (${C}::uuid, ${A}::uuid, ARRAY['nope'], now(), 'declined', now())`).rejects.toThrow()
  await db.$executeRaw`UPDATE access_requests SET status = 'declined', decided_at = now()`
  await expect(db.$executeRaw`UPDATE access_requests SET status = 'approved'`).rejects.toThrow(/is final/)
  await db.$executeRaw`INSERT INTO family_invitations (inviter_user_id, invitee_phone_e164, relation_label, direction, expires_at) VALUES (${A}::uuid, '+84909999999', 'x', 'i_care_for_them', now() + interval '7 days')`
  await expect(db.$executeRaw`INSERT INTO family_invitations (inviter_user_id, invitee_phone_e164, relation_label, direction, expires_at) VALUES (${A}::uuid, '+84909999999', 'y', 'they_care_for_me', now() + interval '7 days')`).rejects.toThrow() // one pending per (inviter, phone)
  await expect(db.$executeRaw`INSERT INTO family_invitations (inviter_user_id, invitee_phone_e164, relation_label, direction, expires_at) VALUES (${A}::uuid, 'not-a-phone', 'y', 'they_care_for_me', now())`).rejects.toThrow()
})

it('upgrades a Phase 21 database to Phase 22: data untouched, partitions routed, constraints and role privileges live', async () => {
  deployUpTo(DBS.upgrade21, PHASE_21)
  const db = client(DBS.upgrade21)
  const A = '11111111-1111-4111-8111-111111111111'
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES (${A}::uuid, '+84901111111', 'active', now())`
  await db.$executeRaw`INSERT INTO consent_records (user_id, purpose, purpose_version, granted, source) VALUES (${A}::uuid, 'family_sharing', 0, true, 'settings')`
  const before = { users: await db.$queryRaw`SELECT id, status FROM users`, defs: await db.$queryRaw`SELECT code, unit, value_kind FROM metric_definitions ORDER BY code` }

  const deploy = prisma(DBS.upgrade21, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade21, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  expect({ users: await db.$queryRaw`SELECT id, status FROM users`, defs: await db.$queryRaw`SELECT code, unit, value_kind FROM metric_definitions ORDER BY code` }).toEqual(before)
  for (const t of ['health_measurements', 'measurement_keys', 'measurement_revisions', 'ingestion_batches', 'measurement_rollups_hourly', 'measurement_rollups_daily']) {
    expect([t, (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n]).toEqual([t, 0])
  }

  // Partitioning: RANGE on measured_at, a default partition, and the primary key includes the partition key.
  const parts = await db.$queryRaw<{ relname: string }[]>`SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid WHERE i.inhparent = 'health_measurements'::regclass ORDER BY c.relname`
  expect(parts.map((r) => r.relname)).toContain('health_measurements_default')
  expect(parts.length).toBeGreaterThanOrEqual(7) // default + months −3..+3 around the migration date
  const strategy = await db.$queryRaw<{ s: string }[]>`SELECT partstrat AS s FROM pg_partitioned_table WHERE partrelid = 'health_measurements'::regclass`
  expect(strategy[0]?.s).toBe('r')

  // Routing: a row lands in the partition of its measurement month; an ancient one lands in the default partition and stays visible.
  const ins = (at: string, v = 70, extra = '') => db.$executeRawUnsafe(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, device_id, quality, verification, idempotency_key${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${A}', 'heart_rate', ${v}, 'bpm', '${at}', 'watch', gen_random_uuid(), 'good', 'device_reported', gen_random_uuid()::text${extra ? ', ' + extra.split('=')[1] : ''})`)
  await ins(new Date().toISOString())
  await ins('2003-02-03T00:00:00Z')
  const where = await db.$queryRaw<{ part: string; y: number }[]>`SELECT tableoid::regclass::text AS part, extract(year FROM measured_at)::int AS y FROM health_measurements ORDER BY measured_at`
  expect(where.map((r) => r.part)).toEqual(['health_measurements_default', `health_measurements_p${new Date().toISOString().slice(0, 7).replace('-', '')}`])
  // A future month beyond the pre-created window also falls into the default partition rather than failing (no silent loss).
  await ins('2031-06-01T00:00:00Z')
  expect((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM health_measurements_default`)[0]?.n).toBe(2)

  // Constraints reject what the API would never send.
  const bad = (sql: string) => expect(db.$executeRawUnsafe(sql)).rejects.toThrow()
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, created_by) VALUES ('${A}', 'heart_rate', 'NaN', 'bpm', now(), 'manual', 'fair', 'unverified', '${A}')`)
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, created_by) VALUES ('${A}', 'blood_pressure', 80, 'mmHg', now(), 'manual', 'fair', 'unverified', '${A}')`) // no value2
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, value2, unit, measured_at, source, quality, verification, created_by) VALUES ('${A}', 'blood_pressure', 80, 120, 'mmHg', now(), 'manual', 'fair', 'unverified', '${A}')`) // diastolic above systolic
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, created_by, device_id) VALUES ('${A}', 'heart_rate', 70, 'bpm', now(), 'manual', 'fair', 'unverified', '${A}', gen_random_uuid())`) // manual must not claim a device
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification) VALUES ('${A}', 'heart_rate', 70, 'bpm', now(), 'manual', 'fair', 'provider_verified')`)
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, device_id) VALUES ('${A}', 'heart_rate', 70, 'bpm', now(), 'watch', 'good', 'device_reported', NULL)`) // a device row needs a device
  await bad(`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, device_id) VALUES ('${randomUUID()}', 'heart_rate', 70, 'bpm', now(), 'watch', 'good', 'device_reported', gen_random_uuid())`) // unknown subject
  await db.$executeRaw`INSERT INTO measurement_keys (subject_user_id, source, idempotency_key, payload_sha256, measurement_public_id) VALUES (${A}::uuid, 'watch', 'k', 'h', gen_random_uuid())`
  await bad(`INSERT INTO measurement_keys (subject_user_id, source, idempotency_key, payload_sha256, measurement_public_id) VALUES ('${A}', 'watch', 'k', 'h2', gen_random_uuid())`) // global idempotency across partitions

  // Least privilege for the application role.
  const priv = async (table: string, p: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('puso_app', '${table}', '${p}') AS ok`))[0]?.ok
  expect(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].length).toBe(5)
  expect([await priv('health_measurements', 'SELECT'), await priv('health_measurements', 'INSERT'), await priv('health_measurements', 'UPDATE'), await priv('health_measurements', 'DELETE'), await priv('health_measurements', 'TRUNCATE')]).toEqual([true, true, true, false, false])
  for (const t of ['measurement_keys', 'measurement_revisions', 'ingestion_batches']) expect([t, await priv(t, 'SELECT'), await priv(t, 'INSERT'), await priv(t, 'UPDATE'), await priv(t, 'DELETE')]).toEqual([t, true, true, false, false])
  for (const t of ['measurement_rollups_hourly', 'measurement_rollups_daily']) expect([t, await priv(t, 'SELECT'), await priv(t, 'INSERT'), await priv(t, 'UPDATE'), await priv(t, 'DELETE')]).toEqual([t, true, true, true, true])
  const fn = async (f: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_function_privilege('puso_app', '${f}', 'EXECUTE') AS ok`))[0]?.ok
  expect([await fn('ensure_health_partitions(date, date)'), await fn('health_default_partition_rows()')]).toEqual([true, true])
  // Partition creation moves default-partition rows without losing any, and is bounded.
  await db.$executeRaw`SELECT ensure_health_partitions('2003-02-01'::date, '2003-02-01'::date)`
  expect((await db.$queryRaw<{ part: string }[]>`SELECT tableoid::regclass::text AS part FROM health_measurements WHERE measured_at < '2004-01-01'`)[0]?.part).toBe('health_measurements_p200302')
  expect((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM health_measurements`)[0]?.n).toBe(3)
  await expect(db.$executeRaw`SELECT ensure_health_partitions('1999-01-01'::date, '1999-01-01'::date)`).rejects.toThrow(/out of bounds/)
  await expect(db.$executeRaw`SELECT ensure_health_partitions('2026-01-01'::date, '2040-01-01'::date)`).rejects.toThrow(/out of bounds/)
  // The SQL-managed partial indexes exist (Prisma cannot express them, so this is their only guard).
  const idx = await db.$queryRaw<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE tablename = 'health_measurements' AND indexname IN ('health_measurements_latest_idx', 'health_measurements_list_idx', 'health_measurements_group_idx')`
  expect(idx.map((i) => i.indexname).sort()).toEqual(['health_measurements_group_idx', 'health_measurements_latest_idx', 'health_measurements_list_idx'])
})

it('upgrades a Phase 22 database to Phase 24: data untouched, no rule seeded, partial indexes, append-only history and role privileges live', async () => {
  deployUpTo(DBS.upgrade22, PHASE_22)
  const db = client(DBS.upgrade22)
  const [A, B] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES (${A}::uuid, '+84901111111', 'active', now()), (${B}::uuid, '+84902222222', 'active', now())`
  await db.$executeRaw`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, created_by, idempotency_key) VALUES (${A}::uuid, 'weight', 61.5, 'kg', now(), 'manual', 'fair', 'unverified', ${A}::uuid, 'u22-k')`
  const before = { users: await db.$queryRaw`SELECT id, status FROM users ORDER BY id`, m: await db.$queryRaw`SELECT metric, value::text FROM health_measurements` }

  const deploy = prisma(DBS.upgrade22, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade22, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  expect({ users: await db.$queryRaw`SELECT id, status FROM users ORDER BY id`, m: await db.$queryRaw`SELECT metric, value::text FROM health_measurements` }).toEqual(before)
  // The migration seeds NOTHING: an empty rule registry is the valid state, and no clinical threshold exists anywhere.
  for (const t of ['alert_rules', 'health_alerts', 'alert_recipients', 'alert_events', 'notifications', 'notification_deliveries', 'notification_preferences', 'emergency_events', 'emergency_timeline_entries', 'emergency_recipients', 'emergency_contacts']) {
    expect([t, (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n]).toEqual([t, 0])
  }
  const priv = async (table: string, p: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('puso_app', '${table}', '${p}') AS ok`))[0]?.ok
  const grid = async (t: string) => [t, await priv(t, 'SELECT'), await priv(t, 'INSERT'), await priv(t, 'UPDATE'), await priv(t, 'DELETE'), await priv(t, 'TRUNCATE')]
  expect(await grid('alert_rules')).toEqual(['alert_rules', true, false, false, false, false]) // the application can never write a rule
  expect(await grid('alert_events')).toEqual(['alert_events', true, true, false, false, false])
  expect(await grid('emergency_timeline_entries')).toEqual(['emergency_timeline_entries', true, true, false, false, false])
  expect(await grid('emergency_events')).toEqual(['emergency_events', true, true, true, false, false])
  expect(await grid('notifications')).toEqual(['notifications', true, true, true, true, false])
  expect(await grid('emergency_contacts')).toEqual(['emergency_contacts', true, true, false, true, false])

  // Rule registry: unapproved rules cannot be enabled, approved ones are frozen, clinical ones need an owner and evidence.
  await db.$executeRaw`INSERT INTO alert_rules (code, version, kind, definition, severity) VALUES ('synthetic_a', 1, 'technical', '{"type":"x"}'::jsonb, 'monitor')`
  await expect(db.$executeRaw`UPDATE alert_rules SET enabled = true`).rejects.toThrow()
  await db.$executeRaw`UPDATE alert_rules SET approval_status = 'approved', approved_wording = '{"title":"t","body":"b"}'::jsonb, approved_at = now(), enabled = true`
  await expect(db.$executeRaw`UPDATE alert_rules SET definition = '{"type":"y"}'::jsonb`).rejects.toThrow(/immutable/)
  await expect(db.$executeRaw`DELETE FROM alert_rules`).rejects.toThrow()
  await expect(db.$executeRaw`INSERT INTO alert_rules (code, version, kind, definition, severity, approval_status, approved_wording, approved_at, enabled) VALUES ('synthetic_c', 1, 'clinical', '{}'::jsonb, 'monitor', 'approved', '{"title":"t","body":"b"}'::jsonb, now(), true)`).rejects.toThrow()
  // Alerts: one open alert per condition; facts are frozen; history is append-only for the app role (checked via privileges above).
  const rule = (await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM alert_rules LIMIT 1`)[0]?.id as string
  const alert = (key: string) => db.$executeRawUnsafe(`INSERT INTO health_alerts (subject_user_id, rule_id, severity, dedup_key, data_window, evidence) VALUES ('${A}', '${rule}', 'monitor', '${key}', tstzrange(now(), now(), '[]'), '{}'::jsonb)`)
  await alert('k')
  await expect(alert('k')).rejects.toThrow() // open dedup
  await expect(db.$executeRaw`UPDATE health_alerts SET severity = 'urgent'`).rejects.toThrow(/immutable/)
  await db.$executeRaw`UPDATE health_alerts SET state = 'resolved', resolved_at = now()`
  await alert('k') // a resolved alert no longer blocks the same condition
  // Notifications: creation is idempotent per (recipient, source) and a delivery status can never claim more than the model allows.
  await db.$executeRaw`INSERT INTO notifications (recipient_user_id, category, template_code, source_key) VALUES (${A}::uuid, 'system', 'security.refresh_reuse', 's1')`
  await expect(db.$executeRaw`INSERT INTO notifications (recipient_user_id, category, template_code, source_key) VALUES (${A}::uuid, 'system', 'security.refresh_reuse', 's1')`).rejects.toThrow()
  const nid = (await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM notifications LIMIT 1`)[0]?.id as string
  await expect(db.$executeRawUnsafe(`INSERT INTO notification_deliveries (notification_id, channel, status) VALUES ('${nid}', 'sms', 'delivered')`)).rejects.toThrow() // "delivered" is not a state: nothing confirms handset delivery
  await db.$executeRawUnsafe(`INSERT INTO notification_deliveries (notification_id, channel, status) VALUES ('${nid}', 'sms', 'not_supported')`)
  await expect(db.$executeRawUnsafe(`INSERT INTO notification_deliveries (notification_id, channel, status) VALUES ('${nid}', 'sms', 'sent')`)).rejects.toThrow() // one row per channel
  // Emergency: one open event per person, dispatch is never anything but not_supported, contacts are bounded and validated.
  const ev = (state = 'countdown') => db.$executeRawUnsafe(`INSERT INTO emergency_events (subject_user_id, trigger_source, state, started_at${state === 'cancelled' ? ', cancelled_at' : ''}) VALUES ('${A}', 'app_confirm', '${state}', now()${state === 'cancelled' ? ', now()' : ''})`)
  await ev()
  await expect(ev()).rejects.toThrow() // exactly one open event
  expect((await db.$queryRaw<{ d: string }[]>`SELECT dispatch_status AS d FROM emergency_events`)[0]?.d).toBe('not_supported') // the default; nothing in the application ever writes another value
  await db.$executeRaw`UPDATE emergency_events SET state = 'cancelled', cancelled_at = now()`
  await ev() // a finished event no longer blocks a new one
  await expect(db.$executeRaw`UPDATE emergency_events SET location_lat = 95, location_lng = 0, location_captured_at = now() WHERE state = 'countdown'`).rejects.toThrow()
  await db.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${A}::uuid, 'Một', '+84912345678', 1)`
  await expect(db.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${A}::uuid, 'Hai', '+84912345679', 1)`).rejects.toThrow() // priority unique per user
  await expect(db.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${A}::uuid, 'Ba', 'not a phone', 2)`).rejects.toThrow()
  await expect(db.$executeRaw`INSERT INTO emergency_contacts (user_id, contact_user_id, name, phone_e164, priority) VALUES (${A}::uuid, ${A}::uuid, 'Tôi', '+84912345670', 3)`).rejects.toThrow() // not self
  await expect(db.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${A}::uuid, 'Sáu', '+84912345671', 6)`).rejects.toThrow() // at most 5
  // Erasing a user removes their notifications, events and contacts through the foreign keys.
  await db.$executeRaw`DELETE FROM users WHERE id = ${A}::uuid`
  for (const t of ['notifications', 'emergency_events', 'emergency_contacts', 'health_alerts']) expect([t, (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n]).toEqual([t, 0])
})

it('upgrades a Phase 24 database to Phase 25: data untouched, new tables empty, constraints and role privileges live', async () => {
  deployUpTo(DBS.upgrade24, PHASE_24)
  const db = client(DBS.upgrade24)
  const [A, B] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  await db.$executeRaw`INSERT INTO users (id, phone_e164, status, phone_verified_at) VALUES (${A}::uuid, '+84901111111', 'active', now()), (${B}::uuid, '+84902222222', 'active', now())`
  await db.$executeRaw`INSERT INTO notifications (recipient_user_id, category, template_code, source_key) VALUES (${A}::uuid, 'system', 'security.refresh_reuse', 'p24-1')`
  await db.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${A}::uuid, 'Một', '+84912345678', 1)`
  const snapshot = async () => ({ users: await db.$queryRaw`SELECT id, status FROM users ORDER BY id`, n: await db.$queryRaw`SELECT recipient_user_id, source_key FROM notifications`, c: await db.$queryRaw`SELECT name, priority FROM emergency_contacts` })
  const before = await snapshot()

  const deploy = prisma(DBS.upgrade24, ['migrate', 'deploy'])
  expect({ status: deploy.status, err: deploy.status === 0 ? '' : deploy.stdout + deploy.stderr }).toEqual({ status: 0, err: '' })
  expect(prisma(DBS.upgrade24, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  expect(await snapshot()).toEqual(before)
  for (const t of ['medications', 'medication_schedules', 'dose_events', 'dose_event_revisions', 'medication_revisions', 'file_objects', 'health_records']) {
    expect([t, (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n]).toEqual([t, 0]) // nothing is seeded: no medication, no record, no file
  }
  // The application role: revisions are append-only; files and records are never deleted by the application.
  const priv = async (table: string, p: string) => (await db.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('puso_app', '${table}', '${p}') AS ok`))[0]?.ok
  const grid = async (t: string) => [t, await priv(t, 'SELECT'), await priv(t, 'INSERT'), await priv(t, 'UPDATE'), await priv(t, 'DELETE'), await priv(t, 'TRUNCATE')]
  expect(await grid('dose_event_revisions')).toEqual(['dose_event_revisions', true, true, false, false, false])
  expect(await grid('medication_revisions')).toEqual(['medication_revisions', true, true, false, false, false])
  expect(await grid('file_objects')).toEqual(['file_objects', true, true, true, false, false])
  expect(await grid('health_records')).toEqual(['health_records', true, true, true, false, false])
  expect(await grid('medications')).toEqual(['medications', true, true, true, false, false])
  expect(await grid('dose_events')).toEqual(['dose_events', true, true, true, true, false]) // DELETE only to regenerate future, unrecorded occurrences

  const med = (name = 'Thuốc thử') => db.$queryRaw<{ id: string }[]>`INSERT INTO medications (subject_user_id, name, time_zone, created_by) VALUES (${A}::uuid, ${name}, 'Asia/Ho_Chi_Minh', ${A}::uuid) RETURNING id::text`
  const m = (await med())[0]?.id as string
  await expect(db.$executeRaw`INSERT INTO medications (subject_user_id, name, time_zone, started_on, ended_on, created_by) VALUES (${A}::uuid, 'x', 'UTC', '2026-02-02', '2026-02-01', ${A}::uuid)`).rejects.toThrow(/medications_dates_ck/)
  await expect(db.$executeRaw`UPDATE medications SET active = false WHERE id = ${m}::uuid`).rejects.toThrow(/medications_discontinued_ck/) // discontinuing needs a time
  await expect(db.$executeRaw`INSERT INTO medication_schedules (medication_id, time_of_day, days_of_week, effective_from) VALUES (${m}::uuid, '08:00', ARRAY[1,2]::smallint[], now())`).rejects.toThrow(/medication_schedules_days_ck/) // only daily exists; other patterns are not simulated
  await db.$executeRaw`INSERT INTO medication_schedules (medication_id, time_of_day, effective_from) VALUES (${m}::uuid, '08:00', now())`
  const sid = (await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM medication_schedules LIMIT 1`)[0]?.id as string
  const dose = (at: string, extra = '') => db.$executeRawUnsafe(`INSERT INTO dose_events (medication_id, schedule_id, subject_user_id, scheduled_for, local_date${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${m}', '${sid}', '${A}', '${at}', '2026-12-01'${extra ? ', ' + extra.split('=')[1] : ''})`)
  await dose('2026-12-01T01:00:00Z')
  await expect(dose('2026-12-01T01:00:00Z')).rejects.toThrow(/already exists|unique/) // one occurrence per medication and instant: no duplicates, ever
  await expect(db.$executeRaw`UPDATE dose_events SET status = 'taken'`).rejects.toThrow(/dose_events_recorded_ck/) // "taken" must say who and when
  await expect(db.$executeRaw`UPDATE dose_events SET status = 'taken', recorded_by = ${A}::uuid, recorded_at = now(), taken_at = now()`).resolves.toBeDefined()
  await expect(db.$executeRaw`UPDATE dose_events SET status = 'nope'`).rejects.toThrow()
  await expect(db.$executeRaw`UPDATE dose_events SET status = 'skipped', taken_at = now()`).rejects.toThrow() // a skipped dose has no taken time

  const file = (extra: string) => db.$executeRawUnsafe(`INSERT INTO file_objects (owner_user_id, storage_key, original_name, declared_mime, size_bytes, upload_expires_at, complete_by${extra ? ', ' + extra.split('|')[0] : ''}) VALUES ('${A}', 'quarantine/' || gen_random_uuid(), 'a.pdf', 'application/pdf', 10, now(), now()${extra ? ', ' + extra.split('|')[1] : ''})`)
  await file('')
  await expect(file("scan_status|'clean'")).rejects.toThrow(/file_objects_clean_ck|file_objects_prefix_ck/) // clean needs scan evidence AND a clean/ key
  await expect(file("scan_status|'pending_scan', storage_key|'clean/x'")).rejects.toThrow() // only clean files live under clean/
  await expect(db.$executeRaw`UPDATE file_objects SET scan_status = 'deleted'`).rejects.toThrow(/file_objects_deleted_ck/)
  const fid = (await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM file_objects LIMIT 1`)[0]?.id as string
  await expect(db.$executeRaw`INSERT INTO health_records (subject_user_id, kind, origin, verification, title, recorded_at, file_id, uploaded_by) VALUES (${A}::uuid, 'lab', 'user_upload', 'verified', 't', now(), ${fid}::uuid, ${A}::uuid)`).rejects.toThrow(/health_records_upload_unverified_ck/) // a user upload can never claim to be verified
  await db.$executeRaw`INSERT INTO health_records (subject_user_id, kind, origin, verification, title, recorded_at, file_id, uploaded_by) VALUES (${A}::uuid, 'lab', 'user_upload', 'unverified', 't', now(), ${fid}::uuid, ${A}::uuid)`
  // Erasing a user removes their medications, doses, files and records through the foreign keys.
  await db.$executeRaw`DELETE FROM users WHERE id = ${A}::uuid`
  for (const t of ['medications', 'medication_schedules', 'dose_events', 'file_objects', 'health_records']) expect([t, (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n]).toEqual([t, 0])
  void B
})

it('backs up the upgraded database and restores it into an isolated empty database', async () => {
  // Health data (partitioned) must travel through backup/restore too: rows in a normal partition, the default one, the idempotency registry and a rollup.
  const seedDb = client(DBS.upgrade)
  const uid = (await seedDb.$queryRaw<{ id: string }[]>`SELECT id FROM users ORDER BY id LIMIT 1`)[0]?.id as string
  expect(uid).toBeTruthy()
  await seedDb.$executeRaw`INSERT INTO health_measurements (subject_user_id, metric, value, unit, measured_at, source, quality, verification, created_by, idempotency_key) VALUES (${uid}::uuid, 'weight', 61.5, 'kg', now(), 'manual', 'fair', 'unverified', ${uid}::uuid, 'k1'), (${uid}::uuid, 'weight', 60.5, 'kg', '2002-01-01T00:00:00Z', 'manual', 'fair', 'unverified', ${uid}::uuid, 'k2')`
  await seedDb.$executeRaw`INSERT INTO measurement_keys (subject_user_id, source, idempotency_key, payload_sha256, measurement_public_id) VALUES (${uid}::uuid, 'manual', 'restore-k', 'h', gen_random_uuid())`
  await seedDb.$executeRaw`INSERT INTO measurement_rollups_daily (subject_user_id, metric, variant, bucket_start, local_date, time_zone, sample_count, used_count, sum_value) VALUES (${uid}::uuid, 'weight', '', now(), current_date, 'UTC', 1, 1, 61.5)`
  await seedDb.$executeRaw`INSERT INTO notifications (recipient_user_id, category, template_code, source_key) VALUES (${uid}::uuid, 'system', 'security.refresh_reuse', 'restore-1')`
  await seedDb.$executeRaw`INSERT INTO emergency_events (subject_user_id, trigger_source, state, started_at, cancelled_at) VALUES (${uid}::uuid, 'app_confirm', 'cancelled', now(), now())`
  await seedDb.$executeRaw`INSERT INTO emergency_contacts (user_id, name, phone_e164, priority) VALUES (${uid}::uuid, 'Liên hệ', '+84912345600', 1)`
  await seedDb.$executeRaw`INSERT INTO alert_rules (code, version, kind, definition, severity) VALUES ('synthetic_restore', 1, 'technical', '{"type":"x"}'::jsonb, 'monitor')`
  // Phase 25: medications, doses, a file and a record travel through backup/restore as well (the OBJECT bytes live in object storage: see DEPLOYMENT_ARCHITECTURE).
  const mid = (await seedDb.$queryRaw<{ id: string }[]>`INSERT INTO medications (subject_user_id, name, dose_text, time_zone, created_by) VALUES (${uid}::uuid, 'Thuốc khôi phục', '1 viên', 'Asia/Ho_Chi_Minh', ${uid}::uuid) RETURNING id::text`)[0]?.id as string
  await seedDb.$executeRaw`INSERT INTO medication_schedules (medication_id, time_of_day, effective_from) VALUES (${mid}::uuid, '08:00', now())`
  await seedDb.$executeRaw`INSERT INTO dose_events (medication_id, schedule_id, subject_user_id, scheduled_for, local_date) SELECT ${mid}::uuid, id, ${uid}::uuid, now(), current_date FROM medication_schedules WHERE medication_id = ${mid}::uuid`
  await seedDb.$executeRaw`INSERT INTO medication_revisions (medication_id, revision, actor_user_id, changed_fields) VALUES (${mid}::uuid, 1, ${uid}::uuid, ARRAY['created']::text[])`
  const fileId = (await seedDb.$queryRaw<{ id: string }[]>`INSERT INTO file_objects (owner_user_id, storage_key, original_name, declared_mime, size_bytes, upload_expires_at, complete_by) VALUES (${uid}::uuid, 'quarantine/' || gen_random_uuid(), 'r.pdf', 'application/pdf', 10, now(), now()) RETURNING id::text`)[0]?.id as string
  await seedDb.$executeRaw`INSERT INTO health_records (subject_user_id, kind, origin, verification, title, recorded_at, file_id, uploaded_by) VALUES (${uid}::uuid, 'lab', 'user_upload', 'unverified', 'Hồ sơ khôi phục', now(), ${fileId}::uuid, ${uid}::uuid)`
  const dump = pgTool('pg_dump', ['-Fc', '--no-owner', '-d', DBS.upgrade])
  expect(dump.stderr.toString()).toBe('')
  expect(dump.status).toBe(0)
  expect(dump.stdout.length).toBeGreaterThan(1000)
  const restore = pgTool('pg_restore', ['--exit-on-error', '--no-owner', '-d', DBS.restore], dump.stdout)
  expect(restore.stderr.toString()).toBe('')
  expect(restore.status).toBe(0)

  const src = client(DBS.upgrade)
  const dst = client(DBS.restore)
  const fingerprint = async (c: PrismaClient) => ({
    users: await c.$queryRaw`SELECT id, status FROM users ORDER BY id`,
    sessions: await c.$queryRaw`SELECT id, revoke_reason FROM auth_sessions ORDER BY id`,
    tokens: await c.$queryRaw`SELECT token_hash FROM refresh_tokens ORDER BY token_hash`,
    otp: await c.$queryRaw`SELECT delivery_status FROM otp_challenges`,
    history: await c.$queryRaw`SELECT migration_name, checksum FROM _prisma_migrations ORDER BY migration_name`,
    consents: await c.$queryRaw`SELECT user_id, purpose, granted FROM consent_records ORDER BY id`,
    health: await c.$queryRaw`SELECT user_id, height_cm, blood_type, goals, medical_history_status FROM health_profiles`,
    medicalHistory: await c.$queryRaw`SELECT label FROM medical_history_items`,
    deletions: await c.$queryRaw`SELECT user_id, status FROM deletion_requests`,
    relationships: await c.$queryRaw`SELECT viewer_user_id, subject_user_id, status FROM care_relationships`,
    grants: await c.$queryRaw`SELECT subject_user_id, grantee_user_id, scope, revoke_reason FROM access_grants ORDER BY id`,
    invitations: await c.$queryRaw`SELECT inviter_user_id, invitee_phone_e164, status FROM family_invitations`,
    constraints: await c.$queryRaw`SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY conname`,
    measurements: await c.$queryRaw`SELECT tableoid::regclass::text AS part, metric, value::text, unit, measured_at, source FROM health_measurements ORDER BY measured_at`,
    partitions: await c.$queryRaw`SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid WHERE i.inhparent = 'health_measurements'::regclass ORDER BY c.relname`,
    keys: await c.$queryRaw`SELECT source, idempotency_key FROM measurement_keys`,
    rollups: await c.$queryRaw`SELECT metric, sample_count, sum_value::text FROM measurement_rollups_daily`,
    notifications: await c.$queryRaw`SELECT recipient_user_id, template_code, source_key FROM notifications`,
    emergency: await c.$queryRaw`SELECT subject_user_id, state, dispatch_status FROM emergency_events`,
    contacts: await c.$queryRaw`SELECT name, phone_e164, priority FROM emergency_contacts`,
    rules: await c.$queryRaw`SELECT code, version, approval_status, enabled FROM alert_rules`,
    triggers: await c.$queryRaw`SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text IN ('alert_rules', 'health_alerts', 'emergency_events') ORDER BY tgname`,
    medications: await c.$queryRaw`SELECT name, dose_text, active, time_zone FROM medications`,
    schedules: await c.$queryRaw`SELECT time_of_day::text, days_of_week FROM medication_schedules`,
    doseEvents: await c.$queryRaw`SELECT status, local_date::text FROM dose_events`,
    medRevisions: await c.$queryRaw`SELECT revision, changed_fields FROM medication_revisions`,
    files: await c.$queryRaw`SELECT scan_status, declared_mime, size_bytes::text FROM file_objects`,
    records: await c.$queryRaw`SELECT kind, origin, verification, title FROM health_records`,
    healthIndexes: await c.$queryRaw`SELECT indexname FROM pg_indexes WHERE tablename LIKE 'health_measurements%' ORDER BY indexname`,
  })
  expect(await fingerprint(dst)).toEqual(await fingerprint(src))
  expect(prisma(DBS.restore, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  // Grants survive the restore: the application role can read through the restored schema.
  const grants = await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'users', 'SELECT') AS ok`
  expect(grants[0]?.ok).toBe(true)
  // Append-only triggers survive the restore too.
  await expect(dst.$executeRaw`UPDATE consent_records SET granted = false`).rejects.toThrow(/append-only/)
  await expect(dst.$executeRaw`DELETE FROM access_grants`).rejects.toThrow(/never deleted/)
  await expect(dst.$executeRaw`DELETE FROM audit_logs`).rejects.toThrow(/append-only/)
  await expect(dst.$executeRaw`UPDATE alert_rules SET code = 'x'`).resolves.toBeDefined() // a draft rule may still change; the guard trigger came along with the restore:
  expect((await dst.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'alert_rules_guard_trg'`)[0]?.n).toBe(1)
  expect((await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'alert_rules', 'INSERT') AS ok`)[0]?.ok).toBe(false)
  // The restored partitioned table still routes and still refuses the app role DELETE.
  expect((await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'health_measurements', 'DELETE') AS ok`)[0]?.ok).toBe(false)
  expect((await dst.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM health_measurements_default`)[0]?.n).toBe(1)
  // Phase 25 guards survive the restore too.
  await expect(dst.$executeRaw`UPDATE file_objects SET scan_status = 'clean'`).rejects.toThrow(/violates check/)
  expect((await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'health_records', 'DELETE') AS ok`)[0]?.ok).toBe(false)
  expect((await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'dose_event_revisions', 'UPDATE') AS ok`)[0]?.ok).toBe(false)
})
