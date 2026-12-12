import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { applyTestEnv } from './test-env'

/** Creates `puso_test` (if missing) and applies all migrations as puso_migrator. */
export default async function globalSetup(): Promise<void> {
  applyTestEnv()
  // A fresh DB restarts outbox IDs. Retained BullMQ jobs with the same outbox-<id>
  // would otherwise deduplicate new events, so reset ONLY the isolated test Redis DB.
  if (process.env.TEST_DB_FRESH === '1') {
    const redisUrl = process.env.REDIS_URL as string
    if (new URL(redisUrl).pathname !== '/15') throw new Error('Refusing to reset Redis outside test DB 15')
    const redis = new Redis(redisUrl)
    try { await redis.flushdb() } finally { await redis.quit() }
  }
  // Shared by all test workers (env is inherited): exchanges validated against openapi.yaml.
  process.env.CONTRACT_COVERAGE_FILE = path.join(os.tmpdir(), `puso-contract-${randomUUID()}.log`)
  const testUrl = process.env.MIGRATION_DATABASE_URL as string
  const adminUrl = testUrl.replace('/puso_test', '/puso')
  const admin = new PrismaClient({ datasourceUrl: adminUrl })
  try {
    // Isolation/cleanup (Phase 31): databases a killed run left behind (migration specs, restore drills) are dropped; TEST_DB_FRESH=1 also
    // recreates puso_test, so a run starts from an empty schema instead of the accumulated data of earlier runs (`npm run test:int:fresh`).
    const stale = await admin.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE 'puso\_mig\_%' OR datname LIKE 'puso\_verify\_%'`
    for (const d of stale) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${d.datname}" WITH (FORCE)`)
    if (process.env.TEST_DB_FRESH === '1') await admin.$executeRawUnsafe('DROP DATABASE IF EXISTS puso_test WITH (FORCE)')
    const exists = await admin.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM pg_database WHERE datname = 'puso_test'`
    if (exists.length === 0) await admin.$executeRawUnsafe('CREATE DATABASE puso_test')
  } finally {
    await admin.$disconnect()
  }
  const root = path.join(__dirname, '..', '..')
  const res = spawnSync(process.execPath, [path.join(root, 'scripts', 'prisma-as-migrator.js'), 'migrate', 'deploy'], { cwd: root, encoding: 'utf8', env: process.env })
  if (res.status !== 0) throw new Error(`migrate deploy failed:\n${res.stdout}\n${res.stderr}`)
}
