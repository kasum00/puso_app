import { expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

/** Isolated Redis db 14 only: the per-IP limiter is unchanged, but a whole suite from one address would exhaust its 60/min window — every test starts with a clean window. */
export async function resetRateLimits() {
  const Redis = createRequire(path.join(process.cwd(), 'backend', 'package.json'))('ioredis') as typeof import('ioredis').default
  const r = new Redis(`${(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379').replace(/\/\d+$/, '')}/14`)
  try { const keys = await r.keys('rl:*'); if (keys.length) await r.del(...keys) } finally { r.disconnect() }
}
/** Wait until the page's rotating refresh has completed: a reload that aborts an in-flight refresh loses the rotated cookie and the next refresh is (correctly) treated as token reuse — see PHASE_29_REPORT. */
export const settled = (page: Page) => page.waitForLoadState('networkidle')
export const WORKER_LOG = path.join(process.cwd(), '.scratch_e2e', 'worker.log')
export const PASSWORD = 'Puso-E2E-pass-1'
export const H = { 'X-Requested-With': 'puso' }
export const otps = () => (existsSync(WORKER_LOG) ? [...readFileSync(WORKER_LOG, 'utf8').matchAll(/OTP \(\w+\) = (\d{6})/g)].map((m) => m[1] as string) : [])
export async function nextOtp(before: number): Promise<string> {
  await expect.poll(() => otps().length, { timeout: 20_000, message: 'OTP never reached the worker log' }).toBeGreaterThan(before)
  return otps().at(-1) as string
}
export const newPhone = () => `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
export const e164 = (p: string) => `+84${p.slice(1)}`

/** Registers through the real UI (screens 02a, 02b). */
export async function registerViaUi(page: Page, name = 'Nguyễn Thử Nghiệm'): Promise<{ phone: string }> {
  const phone = newPhone(); const before = otps().length
  await page.goto('/register')
  await page.getByLabel('Họ và tên').fill(name); await page.getByLabel('Số điện thoại').fill(phone); await page.getByLabel('Mật khẩu').fill(PASSWORD)
  await page.getByRole('button', { name: 'Nhận mã xác thực OTP' }).click()
  await expect(page).toHaveURL(/\/register\/otp$/)
  const code = await nextOtp(before)
  for (let i = 0; i < 6; i++) await page.getByLabel(`Chữ số ${i + 1}`).fill(code[i] as string)
  await page.getByRole('button', { name: 'Xác nhận và tiếp tục' }).click()
  await expect(page).toHaveURL(/\/onboarding\/role$/)
  return { phone }
}
/** Creates a second user through the API only (the relative / the other tab). */
export async function registerViaApi(request: APIRequestContext, name: string): Promise<{ phone: string; token: string; userId: string }> {
  const phone = newPhone(); const before = otps().length
  const c = await (await request.post('/api/v1/auth/register', { headers: H, data: { fullName: name, phone: e164(phone), password: PASSWORD } })).json() as { challengeId: string }
  const code = await nextOtp(before)
  const t = await (await request.post('/api/v1/auth/otp/verify', { headers: H, data: { challengeId: c.challengeId, code } })).json() as { accessToken: string; user: { id: string } }
  return { phone, token: t.accessToken, userId: t.user.id }
}
export const auth = (token: string) => ({ ...H, Authorization: `Bearer ${token}` })
/** The page's own access token lives in memory only: obtain one the way the app does, from the refresh cookie. */
export async function pageToken(page: Page): Promise<string> {
  return page.evaluate(async () => ((await (await fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'puso' }, credentials: 'include' })).json()) as { accessToken: string }).accessToken)
}
export async function grantConsentApi(request: APIRequestContext, token: string, purpose: string): Promise<void> {
  const list = await (await request.get('/api/v1/me/consents', { headers: auth(token) })).json() as { items: { purpose: string; textVersion: string }[] }
  const r = await request.put(`/api/v1/me/consents/${purpose}`, { headers: auth(token), data: { granted: true, textVersion: list.items.find((c) => c.purpose === purpose)?.textVersion ?? '0' } })
  expect(r.status()).toBe(200)
}
export async function grantConsent(page: Page, purpose: string): Promise<void> {
  const token = await pageToken(page)
  const list = await page.evaluate(async (t) => (await (await fetch('/api/v1/me/consents', { headers: { Authorization: `Bearer ${t}` } })).json()) as { items: { purpose: string; textVersion: string }[] }, token)
  const v = list.items.find((c) => c.purpose === purpose)?.textVersion ?? '0'
  await page.evaluate(async ([t, p, tv]) => { await fetch(`/api/v1/me/consents/${p}`, { method: 'PUT', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', 'X-Requested-With': 'puso' }, body: JSON.stringify({ granted: true, textVersion: tv }) }) }, [token, purpose, v])
}


/** Inserts one synthetic, PUSO-entered provider + doctor straight into the isolated test database (no catalogue exists otherwise — the app never invents one). */
export async function seedDoctor(): Promise<{ providerId: string; doctorId: string }> {
  const { PrismaClient } = createRequire(path.join(process.cwd(), 'backend', 'package.json'))('@prisma/client') as typeof import('@prisma/client')
  const url = (process.env.MIGRATION_DATABASE_URL ?? '').replace(/\/puso(\?|$)/, '/puso_test$1')
  if (!url.includes('/puso_test')) throw new Error('Refusing to seed outside puso_test')
  const db = new PrismaClient({ datasourceUrl: url })
  try {
    const p = await db.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO healthcare_providers (name, provider_type, departments, accepts_online_booking, source, verified_by, verified_at) VALUES ($1, 'clinic', '{Nội}', true, 'puso_entered', 'e2e', now()) RETURNING id::text`, `Phòng khám E2E ${Math.floor(Math.random() * 1e6)}`)
    const d = await db.$queryRawUnsafe<{ id: string }[]>(`INSERT INTO doctors (provider_id, full_name, specialty, source, verified_by, verified_at) VALUES ($1::uuid, 'BS Thử Nghiệm E2E', 'Nội tổng quát', 'puso_entered', 'e2e', now()) RETURNING id::text`, p[0]!.id)
    return { providerId: p[0]!.id, doctorId: d[0]!.id }
  } finally { await db.$disconnect() }
}

/** Makes THIS user's lifestyle reminders due a minute ago, so the REAL worker (60 s scheduler) fires them — synthetic user, isolated `puso_test` only. */
export async function makeRemindersDue(userId: string): Promise<void> {
  const { PrismaClient } = createRequire(path.join(process.cwd(), 'backend', 'package.json'))('@prisma/client') as typeof import('@prisma/client')
  const url = (process.env.MIGRATION_DATABASE_URL ?? '').replace(/\/puso(\?|$)/, '/puso_test$1')
  if (!url.includes('/puso_test')) throw new Error('Refusing to touch the database outside puso_test')
  const db = new PrismaClient({ datasourceUrl: url })
  try { await db.$executeRawUnsafe(`UPDATE lifestyle_reminders SET next_due_at = now() - interval '1 minute' WHERE subject_user_id = $1::uuid AND enabled`, userId) } finally { await db.$disconnect() }
}
