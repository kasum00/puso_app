/**
 * Local backup + restore verification for the Docker Compose stack (Phase 31). Synthetic/dev data only; nothing leaves the machine.
 *
 *   npm run ops:backup -- [outDir]        PostgreSQL (pg_dump -Fc) + object-storage volume (tar) + manifest with SHA-256 sums
 *   npm run ops:verify -- <backupDir>     checks the sums, restores the dump into a SCRATCH database and the objects into a SCRATCH
 *                                         MinIO, compares row counts and the SHA-256 of every clean file, then removes the scratch
 *   npm run ops:restore -- <backupDir> <newDbName>   restores the dump into a NEW database (refuses an existing name; never overwrites)
 *
 * Consistency: the object copy is a file-level copy of the MinIO volume, so it is crash-consistent only. For a consistent pair,
 * stop `api` and `worker` first (docs/backend/runbooks/backup-restore.md). The manifest holds counts, keys and hashes — no health data.
 */
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { PrismaClient } from '@prisma/client'
import { S3Client } from '../src/infra/storage/s3'

const ROOT = path.join(__dirname, '..')
const COMPOSE_PROJECT = process.env.COMPOSE_PROJECT_NAME ?? 'puso'
const PG = `${COMPOSE_PROJECT}-postgres-1`
const MINIO_VOLUME = `${COMPOSE_PROJECT}_miniodata`
const NODE_IMAGE = 'node:22.21-bookworm-slim' // already built into the backend image; used only for tar
const COUNT_TABLES = ['users', 'auth_sessions', 'consent_records', 'file_objects', 'health_records', 'health_measurements', 'medications', 'dose_events', 'audit_logs', 'lifestyle_entries', 'lifestyle_goals', 'lifestyle_reminders', 'care_tasks', 'care_nudges']

function loadDotEnv(): void {
  const f = path.join(ROOT, '.env')
  if (!fs.existsSync(f)) return
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l); if (m && process.env[m[1] as string] === undefined) process.env[m[1] as string] = m[2] as string }
}
const sha256File = (f: string): string => { const h = createHash('sha256'); const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(1 << 20); for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) h.update(b.subarray(0, n)); fs.closeSync(fd); return h.digest('hex') }
function run(cmd: string, args: string[], o: { stdoutFile?: string; stdinFile?: string; check?: boolean; env?: NodeJS.ProcessEnv } = {}): string {
  const stdio: ('ignore' | 'pipe' | number)[] = [o.stdinFile ? fs.openSync(o.stdinFile, 'r') : 'ignore', o.stdoutFile ? fs.openSync(o.stdoutFile, 'w') : 'pipe', 'pipe']
  const r = spawnSync(cmd, args, { stdio: stdio as never, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, MSYS_NO_PATHCONV: '1', ...o.env } })
  for (const s of stdio) if (typeof s === 'number') fs.closeSync(s)
  if (o.check !== false && r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} failed (${r.status}): ${String(r.stderr).slice(0, 300)}`)
  return String(r.stdout ?? '')
}
const dbUrl = () => new URL(process.env.MIGRATION_DATABASE_URL as string)
const pgArgs = (u: URL) => ['exec', '-i', '-e', `PGPASSWORD=${decodeURIComponent(u.password)}`, PG]
const withDb = (u: URL, db: string): string => { const c = new URL(u.toString()); c.pathname = `/${db}`; return c.toString() }

async function counts(url: string): Promise<Record<string, number>> {
  const c = new PrismaClient({ datasourceUrl: url }); const out: Record<string, number> = {}
  try { for (const t of COUNT_TABLES) out[t] = Number((await c.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${t}`))[0]?.n) } finally { await c.$disconnect() }
  return out
}
async function cleanFiles(url: string): Promise<{ key: string; sha256: string; size: number }[]> {
  const c = new PrismaClient({ datasourceUrl: url })
  try { return (await c.$queryRaw<{ key: string; sha256: string; size: bigint }[]>`SELECT 'clean/' || id::text AS key, sha256, size_bytes AS size FROM file_objects WHERE scan_status = 'clean' AND deleted_at IS NULL AND sha256 IS NOT NULL`).map((r) => ({ key: r.key, sha256: r.sha256, size: Number(r.size) })) } finally { await c.$disconnect() }
}

async function backup(outRoot: string): Promise<string> {
  const u = dbUrl(); const db = u.pathname.slice(1)
  const dir = path.resolve(outRoot, `puso-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  fs.mkdirSync(dir, { recursive: true })
  run('docker', [...pgArgs(u), 'pg_dump', '-Fc', '--no-owner', '-U', decodeURIComponent(u.username), '-d', db], { stdoutFile: path.join(dir, 'db.dump') })
  run('docker', ['run', '--rm', '-v', `${MINIO_VOLUME}:/data:ro`, '-v', `${dir}:/out`, NODE_IMAGE, 'tar', 'czf', '/out/objects.tgz', '-C', '/data', '.'])
  // DB ↔ bucket drift is itself an operational finding: rows marked clean whose object the live store does not hold are listed, not verified.
  const live = new S3Client({ endpoint: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000', region: process.env.S3_REGION ?? 'us-east-1', bucket: process.env.S3_BUCKET_RECORDS ?? 'puso-records', accessKeyId: process.env.S3_ACCESS_KEY_ID as string, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY as string, timeoutMs: 5000 })
  const present: { key: string; sha256: string; size: number }[] = []; let dangling = 0
  for (const f of await cleanFiles(u.toString())) { if (await live.head(f.key).catch(() => null)) present.push(f); else dangling++ }
  const manifest = { createdAt: new Date().toISOString(), database: db, dumpSha256: sha256File(path.join(dir, 'db.dump')), objectsSha256: sha256File(path.join(dir, 'objects.tgz')), counts: await counts(u.toString()), cleanFiles: present, cleanRowsWithoutObject: dangling }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  process.stdout.write(`backup written: ${dir}\n  db.dump ${fs.statSync(path.join(dir, 'db.dump')).size} bytes, objects.tgz ${fs.statSync(path.join(dir, 'objects.tgz')).size} bytes, ${manifest.cleanFiles.length} clean file(s)\n`)
  return dir
}

async function restoreInto(dir: string, newDb: string): Promise<void> {
  const u = dbUrl(); const admin = new PrismaClient({ datasourceUrl: u.toString() })
  try {
    if ((await admin.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM pg_database WHERE datname = '${newDb.replace(/'/g, '')}'`)).length) throw new Error(`database ${newDb} already exists — refusing to overwrite`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${newDb.replace(/"/g, '')}"`)
  } finally { await admin.$disconnect() }
  run('docker', [...pgArgs(u), 'pg_restore', '--exit-on-error', '--no-owner', '-U', decodeURIComponent(u.username), '-d', newDb], { stdinFile: path.join(dir, 'db.dump') })
}

async function verify(dir: string): Promise<void> {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { dumpSha256: string; objectsSha256: string; counts: Record<string, number>; cleanFiles: { key: string; sha256: string }[] }
  const fail: string[] = []
  if (sha256File(path.join(dir, 'db.dump')) !== m.dumpSha256) fail.push('db.dump checksum differs from the manifest')
  if (sha256File(path.join(dir, 'objects.tgz')) !== m.objectsSha256) fail.push('objects.tgz checksum differs from the manifest')
  if (fail.length) throw new Error(fail.join('; '))
  const u = dbUrl(); const scratch = `puso_verify_${randomBytes(4).toString('hex')}`
  const vol = `${COMPOSE_PROJECT}_verify_${randomBytes(4).toString('hex')}`; const ctr = `${vol}_minio`
  try {
    await restoreInto(dir, scratch)
    const restored = await counts(withDb(u, scratch))
    for (const [t, n] of Object.entries(m.counts)) if (restored[t] !== n) fail.push(`table ${t}: backup ${n} rows, restored ${restored[t]}`)
    run('docker', ['run', '--rm', '-v', `${vol}:/data`, '-v', `${path.resolve(dir)}:/in:ro`, NODE_IMAGE, 'tar', 'xzf', '/in/objects.tgz', '-C', '/data'])
    const image = run('docker', ['inspect', `${COMPOSE_PROJECT}-minio-1`, '--format', '{{.Config.Image}}']).trim()
    run('docker', ['run', '-d', '--name', ctr, '--user', 'root', '-p', '127.0.0.1:19000:9000', '-v', `${vol}:/data`, '-e', `MINIO_ROOT_USER=${process.env.MINIO_ROOT_USER}`, '-e', `MINIO_ROOT_PASSWORD=${process.env.MINIO_ROOT_PASSWORD}`, image, 'server', '/data'])
    const store = new S3Client({ endpoint: 'http://127.0.0.1:19000', region: process.env.S3_REGION ?? 'us-east-1', bucket: process.env.S3_BUCKET_RECORDS ?? 'puso-records', accessKeyId: process.env.MINIO_ROOT_USER as string, secretAccessKey: process.env.MINIO_ROOT_PASSWORD as string, timeoutMs: 5000 })
    let ready = false
    for (let i = 0; i < 40 && !ready; i++) { try { await store.head('clean/00000000-0000-0000-0000-000000000000'); ready = true } catch { await new Promise((r) => setTimeout(r, 500)) } }
    if (!ready) fail.push('scratch MinIO did not become ready')
    else for (const f of m.cleanFiles) {
      const body = await store.get(f.key, 20 * 1024 * 1024).catch(() => null)
      if (!body) fail.push(`object ${f.key} missing in the restored store`)
      else if (createHash('sha256').update(body).digest('hex') !== f.sha256) fail.push(`object ${f.key} has a different SHA-256 after restore`)
    }
    process.stdout.write(`verify: ${Object.keys(m.counts).length} tables compared, ${m.cleanFiles.length} object(s) re-read and hashed\n`)
  } finally {
    run('docker', ['rm', '-f', ctr], { check: false }); run('docker', ['volume', 'rm', '-f', vol], { check: false })
    const admin = new PrismaClient({ datasourceUrl: u.toString() })
    try { await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`) } finally { await admin.$disconnect() }
  }
  if (fail.length) throw new Error(`restore verification FAILED:\n - ${fail.join('\n - ')}`)
  process.stdout.write('restore verification PASSED (scratch database, volume and container removed)\n')
}

async function main(): Promise<void> {
  loadDotEnv()
  const [cmd, a, b] = process.argv.slice(2)
  if (cmd === 'backup') await backup(a ?? path.join(ROOT, '..', 'backups'))
  else if (cmd === 'verify' && a) await verify(a)
  else if (cmd === 'restore' && a && b) { await restoreInto(path.resolve(a), b); process.stdout.write(`restored into new database ${b}\n`) }
  else throw new Error('usage: ops-backup.ts backup [outDir] | verify <dir> | restore <dir> <newDbName>')
}
main().catch((e: Error) => { process.stderr.write(`${e.message}\n`); process.exit(1) })
