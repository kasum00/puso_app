import { defineConfig } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Phase 29: REAL frontend → backend end-to-end. The frontend is built in `VITE_API_MODE=http` and served by `vite preview`, which proxies `/api` to a
 * real backend API + worker started here against the isolated TEST database (`puso_test`, Redis db 14, own queue prefix) — never the dev data.
 * SMS_PROVIDER=log: the OTP is read from the worker's log (dev-only adapter; nothing is delivered). Every test creates its own synthetic users.
 *   npm run test:e2e:real
 */
const root = process.cwd()
const backend = path.join(root, 'backend')
const out = path.join(root, '.scratch_e2e')
mkdirSync(out, { recursive: true })
const chrome = process.env.PW_CHROME ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p))

// backend/.env holds the local dev secrets (gitignored); load it WITHOUT echoing anything, then point at the test database.
const envFile = path.join(backend, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)
const toTest = (u?: string) => u?.replace(/\/puso(\?|$)/, '/puso_test$1')
const API_PORT = 3110
const apiEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  DATABASE_URL: toTest(process.env.DATABASE_URL) ?? '', MIGRATION_DATABASE_URL: toTest(process.env.MIGRATION_DATABASE_URL) ?? '',
  REDIS_URL: `${(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379').replace(/\/\d+$/, '')}/14`, QUEUE_PREFIX: 'bull-e2e-real',
  NODE_ENV: 'development', PORT: String(API_PORT), WORKER_HEALTH_PORT: '3912', SMS_PROVIDER: 'log', LLM_PROVIDER: 'none', RISK_ENGINE_PROVIDER: 'none',
  APP_ORIGIN: `http://localhost:${Number(process.env.PW_REAL_PORT ?? 4174)}`, CATALOG_FIXTURE_MODE: 'false', OUTBOX_POLL_MS: '200', LOG_LEVEL: 'warn',
}
if (!apiEnv.DATABASE_URL.includes('/puso_test')) throw new Error('Refusing to run real E2E outside puso_test')
const web = Number(process.env.PW_REAL_PORT ?? 4174)
const workerLog = path.join(out, 'worker.log')

export default defineConfig({
  testDir: 'e2e-real', timeout: 60_000, retries: 0, workers: 1, reporter: 'list',
  use: { baseURL: `http://localhost:${web}`, viewport: { width: 390, height: 844 }, launchOptions: { executablePath: chrome, args: ['--no-sandbox'] } },
  metadata: { workerLog, apiBase: `http://127.0.0.1:${API_PORT}/api/v1` },
  webServer: [
    { command: 'node dist/main.js', cwd: backend, env: apiEnv, url: `http://127.0.0.1:${API_PORT}/healthz`, reuseExistingServer: false, timeout: 60_000 },
    // Not a web server: the worker delivers the (logged) OTPs and relays outbox events. `url` points at its own liveness probe.
    { command: `node dist/worker.js > "${workerLog}" 2>&1`, cwd: backend, env: apiEnv, url: 'http://127.0.0.1:3912/healthz', reuseExistingServer: false, timeout: 60_000 },
    {
      command: `npx tsc -p tsconfig.json && npx vite build --outDir dist-real && npx vite preview --outDir dist-real --port ${web} --strictPort --host localhost`,
      env: { ...process.env, VITE_API_MODE: 'http', VITE_ALLOW_MOCK_GROUPS: 'true', VITE_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` } as Record<string, string>,
      url: `http://localhost:${web}`, reuseExistingServer: false, timeout: 180_000,
    },
  ],
})
