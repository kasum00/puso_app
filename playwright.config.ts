import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

/** Dùng Chrome hệ thống nếu có (môi trường không tải được Chromium của Playwright); nếu không, dùng trình duyệt do `npx playwright install chromium` cung cấp. */
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p))
export default defineConfig({
  testDir: 'e2e', timeout: 30_000, retries: 0, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 390, height: 844 }, launchOptions: { executablePath: chrome, args: ['--no-sandbox'] } },
  webServer: { command: 'npm run build && npx vite preview --port 4173 --host 127.0.0.1', url: 'http://127.0.0.1:4173', reuseExistingServer: true, timeout: 120_000 },
})
