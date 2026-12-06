import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { applyTestEnv } from './test-env'

/** Creates `puso_test` (if missing) and applies all migrations as puso_migrator. */
export default async function globalSetup(): Promise<void> {
  applyTestEnv()
  // Shared by all test workers (env is inherited): exchanges validated against openapi.yaml.
  process.env.CONTRACT_COVERAGE_FILE = path.join(os.tmpdir(), `puso-contract-${randomUUID()}.log`)
  const testUrl = process.env.MIGRATION_DATABASE_URL as string
  const adminUrl = testUrl.replace('/puso_test', '/puso')
  const admin = new PrismaClient({ datasourceUrl: adminUrl })
  try {
    const exists = await admin.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM pg_database WHERE datname = 'puso_test'`
    if (exists.length === 0) await admin.$executeRawUnsafe('CREATE DATABASE puso_test')
  } finally {
    await admin.$disconnect()
  }
  const root = path.join(__dirname, '..', '..')
  const res = spawnSync(process.execPath, [path.join(root, 'scripts', 'prisma-as-migrator.js'), 'migrate', 'deploy'], { cwd: root, encoding: 'utf8', env: process.env })
  if (res.status !== 0) throw new Error(`migrate deploy failed:\n${res.stdout}\n${res.stderr}`)
}
