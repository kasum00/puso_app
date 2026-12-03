import fs from 'node:fs'
import path from 'node:path'
import { authEnv } from '../support/auth-secrets'

/**
 * Integration tests run against the local docker compose Postgres/Redis, but in a separate
 * database (`puso_test`) and Redis DB 15 so they never touch development data.
 */
export function applyTestEnv(): void {
  const envFile = path.join(__dirname, '..', '..', '.env')
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile)
  const toTestDb = (url: string | undefined) => url?.replace(/\/puso(\?|$)/, '/puso_test$1')
  if (!process.env.PUSO_TEST_ENV_APPLIED) {
    process.env.DATABASE_URL = toTestDb(process.env.DATABASE_URL)
    process.env.MIGRATION_DATABASE_URL = toTestDb(process.env.MIGRATION_DATABASE_URL)
    process.env.REDIS_URL = `${(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379').replace(/\/\d+$/, '')}/15`
    process.env.PUSO_TEST_ENV_APPLIED = '1'
  }
  // CI has no .env: generate throw-away auth secrets once (child processes inherit them).
  if (!process.env.JWT_SIGNING_KEYS || !process.env.OTP_PEPPER || !process.env.LOG_HASH_PEPPER) Object.assign(process.env, authEnv())
  process.env.SMS_PROVIDER = 'log'
  process.env.NODE_ENV = 'test'
  process.env.LOG_LEVEL = 'silent'
  process.env.OUTBOX_POLL_MS = '200'
  process.env.WORKER_HEALTH_PORT = '3901'
  if (!process.env.DATABASE_URL?.includes('/puso_test')) throw new Error('Refusing to run integration tests outside puso_test')
}
