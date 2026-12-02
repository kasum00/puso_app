import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

/** Dùng Chrome hệ thống nếu có (môi trường không tải được Chromium của Playwright); nếu không, dùng trình duyệt do `npx playwright install chromium` cung cấp. */
const chrome = process.env.PW_CHROME ?? [
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p))
const port = Number(process.env.PW_PORT ?? 4173)
const outDir = process.env.PW_OUT_DIR ?? 'dist'
export default defineConfig({
  testDir: 'e2e', timeout: 30_000, retries: 0, reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 390, height: 844 }, launchOptions: { executablePath: chrome, args: ['--no-sandbox'] } },
  webServer: { command: `npx tsc -p tsconfig.json && npx vite build --outDir ${outDir} && npx vite preview --outDir ${outDir} --port ${port} --strictPort --host 127.0.0.1${process.env.PW_BYPASS_LOCK ? ' --bypass-lock' : ''}`, url: `http://127.0.0.1:${port}`, reuseExistingServer: true, timeout: 120_000 },
})
