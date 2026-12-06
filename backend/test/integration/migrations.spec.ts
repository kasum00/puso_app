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
const DBS = { empty: `puso_mig_empty_${suffix}`, upgrade: `puso_mig_upgrade_${suffix}`, restore: `puso_mig_restore_${suffix}` }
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
})

it('upgrades a database at the previous release, with data, to the latest migration', async () => {
  // Previous release = every migration except the newest, applied from a temporary copy.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puso-mig-'))
  try {
    fs.copyFileSync(path.join(ROOT, 'prisma', 'schema.prisma'), path.join(tmp, 'schema.prisma'))
    fs.mkdirSync(path.join(tmp, 'migrations'))
    fs.copyFileSync(path.join(ROOT, 'prisma', 'migrations', 'migration_lock.toml'), path.join(tmp, 'migrations', 'migration_lock.toml'))
    for (const m of migrations.slice(0, -1)) fs.cpSync(path.join(ROOT, 'prisma', 'migrations', m), path.join(tmp, 'migrations', m), { recursive: true })
    expect(prisma(DBS.upgrade, ['migrate', 'deploy', '--schema', path.join(tmp, 'schema.prisma')]).status).toBe(0)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }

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
    ('auth_sessions_user_idx', 'auth_sessions_expires_idx', 'auth_sessions_revoked_idx', 'otp_challenges_user_idx', 'otp_challenges_created_idx', 'refresh_tokens_replaced_by_idx', 'auth_sessions_user_active_idx')`
  expect(idx.map((r) => r.indexname).sort()).toEqual(['auth_sessions_expires_idx', 'auth_sessions_revoked_idx', 'auth_sessions_user_idx', 'otp_challenges_created_idx', 'otp_challenges_user_idx', 'refresh_tokens_replaced_by_idx'])
})

it('backs up the upgraded database and restores it into an isolated empty database', async () => {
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
    constraints: await c.$queryRaw`SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY conname`,
  })
  expect(await fingerprint(dst)).toEqual(await fingerprint(src))
  expect(prisma(DBS.restore, ['migrate', 'status']).stdout).toMatch(/Database schema is up to date/)
  // Grants survive the restore: the application role can read through the restored schema.
  const grants = await dst.$queryRaw<{ ok: boolean }[]>`SELECT has_table_privilege('puso_app', 'users', 'SELECT') AS ok`
  expect(grants[0]?.ok).toBe(true)
})
