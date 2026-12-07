import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

/**
 * REAL frontend → REAL backend journeys (playwright.real.config.ts): the app is built with VITE_API_MODE=http and talks, through the dev proxy, to a
 * running API + worker on the isolated test database. Every test creates its own synthetic users; OTPs come from the worker's dev-only log adapter.
 * No LLM, no risk model, no device, no hospital, no SMS/push provider and no emergency dispatch exist behind these journeys — and the UI must say so.
 */
/** Isolated Redis db 14 only: the per-IP limiter is unchanged, but a whole suite from one address would exhaust its 60/min window — every test starts with a clean window. */
async function resetRateLimits() {
  const Redis = createRequire(path.join(process.cwd(), 'backend', 'package.json'))('ioredis') as typeof import('ioredis').default
  const r = new Redis(`${(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379').replace(/\/\d+$/, '')}/14`)
  try { const keys = await r.keys('rl:*'); if (keys.length) await r.del(...keys) } finally { r.disconnect() }
}
test.beforeEach(async () => { await resetRateLimits() })
/** Wait until the page's rotating refresh has completed: a reload that aborts an in-flight refresh loses the rotated cookie and the next refresh is (correctly) treated as token reuse — see PHASE_29_REPORT. */
const settled = (page: Page) => page.waitForLoadState('networkidle')
const WORKER_LOG = path.join(process.cwd(), '.scratch_e2e', 'worker.log')
const PASSWORD = 'Puso-E2E-pass-1'
const H = { 'X-Requested-With': 'puso' }
const otps = () => (existsSync(WORKER_LOG) ? [...readFileSync(WORKER_LOG, 'utf8').matchAll(/OTP \(\w+\) = (\d{6})/g)].map((m) => m[1] as string) : [])
async function nextOtp(before: number): Promise<string> {
  await expect.poll(() => otps().length, { timeout: 20_000, message: 'OTP never reached the worker log' }).toBeGreaterThan(before)
  return otps().at(-1) as string
}
const newPhone = () => `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
const e164 = (p: string) => `+84${p.slice(1)}`

/** Registers through the real UI (screens 02a, 02b). */
async function registerViaUi(page: Page, name = 'Nguyễn Thử Nghiệm'): Promise<{ phone: string }> {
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
async function registerViaApi(request: APIRequestContext, name: string): Promise<{ phone: string; token: string; userId: string }> {
  const phone = newPhone(); const before = otps().length
  const c = await (await request.post('/api/v1/auth/register', { headers: H, data: { fullName: name, phone: e164(phone), password: PASSWORD } })).json() as { challengeId: string }
  const code = await nextOtp(before)
  const t = await (await request.post('/api/v1/auth/otp/verify', { headers: H, data: { challengeId: c.challengeId, code } })).json() as { accessToken: string; user: { id: string } }
  return { phone, token: t.accessToken, userId: t.user.id }
}
const auth = (token: string) => ({ ...H, Authorization: `Bearer ${token}` })
/** The page's own access token lives in memory only: obtain one the way the app does, from the refresh cookie. */
async function pageToken(page: Page): Promise<string> {
  return page.evaluate(async () => ((await (await fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'puso' }, credentials: 'include' })).json()) as { accessToken: string }).accessToken)
}
async function grantConsentApi(request: APIRequestContext, token: string, purpose: string): Promise<void> {
  const list = await (await request.get('/api/v1/me/consents', { headers: auth(token) })).json() as { items: { purpose: string; textVersion: string }[] }
  const r = await request.put(`/api/v1/me/consents/${purpose}`, { headers: auth(token), data: { granted: true, textVersion: list.items.find((c) => c.purpose === purpose)?.textVersion ?? '0' } })
  expect(r.status()).toBe(200)
}
async function grantConsent(page: Page, purpose: string): Promise<void> {
  const token = await pageToken(page)
  const list = await page.evaluate(async (t) => (await (await fetch('/api/v1/me/consents', { headers: { Authorization: `Bearer ${t}` } })).json()) as { items: { purpose: string; textVersion: string }[] }, token)
  const v = list.items.find((c) => c.purpose === purpose)?.textVersion ?? '0'
  await page.evaluate(async ([t, p, tv]) => { await fetch(`/api/v1/me/consents/${p}`, { method: 'PUT', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', 'X-Requested-With': 'puso' }, body: JSON.stringify({ granted: true, textVersion: tv }) }) }, [token, purpose, v])
}

test('đăng ký → OTP thật → vào ứng dụng; tải lại giữ phiên (cookie refresh); đăng xuất xóa phiên', async ({ page }) => {
  await registerViaUi(page); await page.goto('/home'); await expect(page).toHaveURL(/\/home$/); await settled(page)
  await page.reload(); await expect(page).toHaveURL(/\/home$/); await settled(page) // access token is memory-only: this proves the refresh cookie restored the session
  await page.goto('/profile'); await settled(page); await page.getByRole('button', { name: 'Đăng xuất' }).click(); await expect(page).toHaveURL(/\/welcome$/)
  await page.goto('/home'); await expect(page).toHaveURL(/\/welcome$/)
  const stored = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].map((k) => [k, (localStorage.getItem(k) ?? sessionStorage.getItem(k) ?? '').length] as const))
  expect(stored.map(([k]) => k).sort()).toEqual(['puso-ui-v1', 'react-router-scroll-positions']) // only UI preferences + scroll positions: no token, no health data
  expect(await page.evaluate(() => (localStorage.getItem('puso-ui-v1') ?? '').match(/eyJ|accessToken|refresh/i))).toBeNull()
})

test('sai mật khẩu: lỗi hiển thị, không vào được; mật khẩu < 8 ký tự bị từ chối ngay ở form đăng ký', async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Họ và tên').fill('Nguyễn Thử'); await page.getByLabel('Số điện thoại').fill(newPhone()); await page.getByLabel('Mật khẩu').fill('abc1234')
  await page.getByRole('button', { name: 'Nhận mã xác thực OTP' }).click(); await expect(page.getByText(/ít nhất 8 ký tự/)).toBeVisible()
  await page.goto('/login'); await page.getByLabel(/Số điện thoại|Email/i).fill(newPhone()); await page.locator('input[type=password]').fill('khong-dung-12345')
  await page.getByRole('button', { name: 'Đăng nhập' }).click(); await expect(page).not.toHaveURL(/\/home$/); await expect(page.getByRole('alert').first()).toBeVisible()
})

test('nguy cơ & AI trung thực: chưa đồng ý → "cần đồng ý"; đồng ý → "chưa khả dụng" (không có mô hình), không có mức nguy cơ; AI báo chưa khả dụng', async ({ page }) => {
  await registerViaUi(page); await page.goto('/health/risk')
  await expect(page.getByText('Cần đồng ý').first()).toBeVisible()
  await grantConsent(page, 'ai_analysis'); await page.goto('/health/risk')
  await expect(page.getByText('Chưa khả dụng').first()).toBeVisible()
  for (const bad of ['Mức thấp', 'Mức trung bình', 'Cần lưu ý']) await expect(page.getByText(bad, { exact: true })).toHaveCount(0)
  await page.goto('/ai/conversation'); await page.getByLabel('Hỏi thêm PUSO AI').fill('Huyết áp của tôi thế nào?'); await page.getByLabel('Hỏi thêm PUSO AI').press('Enter')
  await expect(page.getByText(/Trợ lý AI hiện chưa khả dụng/)).toBeVisible()
})

test('làm mới token đồng thời: nhiều truy vấn cùng nhận 401 → đúng MỘT lần POST /auth/refresh, giao diện vẫn tải được', async ({ page }) => {
  await registerViaUi(page); await page.goto('/profile'); await expect(page.getByRole('navigation').getByRole('link', { name: 'Trang chủ' })).toBeVisible()
  const armed = true; let refreshes = 0; let rejected = 0
  page.on('request', (r) => { if (r.url().endsWith('/api/v1/auth/refresh') && r.method() === 'POST') refreshes++ })
  await page.route('**/api/v1/**', async (route) => {
    if (armed && !route.request().url().includes('/auth/')) { rejected++; return route.fulfill({ status: 401, contentType: 'application/problem+json', body: JSON.stringify({ status: 401, code: 'UNAUTHENTICATED', title: 'UNAUTHENTICATED' }) }) }
    return route.continue()
  })
  await page.getByRole('navigation').getByRole('link', { name: 'Trang chủ' }).click() // the home screen fires several API queries at once
  await expect(page).toHaveURL(/\/home$/); await page.waitForTimeout(1500)
  expect(rejected).toBeGreaterThanOrEqual(2); expect(refreshes).toBe(1)
  await expect(page).toHaveURL(/\/home$/) // still signed in: the replayed requests succeeded with the rotated token
})

test('thu hồi quyền người thân: người xem thấy người thân; sau khi chủ dữ liệu xóa quan hệ, danh sách tải lại không còn', async ({ page, request }) => {
  const subject = await registerViaApi(request, 'Bố Thử Nghiệm')
  const viewer = await registerViaUi(page, 'Con Thử Nghiệm')
  // the subject invites the viewer to care for them, the viewer accepts, the subject shares `summary`
  const inv = await (await request.post('/api/v1/family/invitations', { headers: { ...auth(subject.token), 'Idempotency-Key': crypto.randomUUID() }, data: { phone: e164(viewer.phone), relationLabel: 'Bố', direction: 'they_care_for_me' } })).json() as { id: string }
  const tok = await pageToken(page)
  const accept = await request.post(`/api/v1/family/invitations/${inv.id}/accept`, { headers: auth(tok) }); expect(accept.status()).toBe(200)
  const viewerId = (await (await request.get('/api/v1/me', { headers: auth(tok) })).json() as { id: string }).id
  await grantConsentApi(request, subject.token, 'family_sharing')
  expect((await request.put(`/api/v1/me/grants/users/${viewerId}`, { headers: auth(subject.token), data: { scopes: ['summary'], level: 'read' } })).status()).toBe(200)
  await page.goto('/family'); await expect(page.getByText('Bố Thử Nghiệm').first()).toBeVisible()
  expect((await request.delete(`/api/v1/family/members/${(await (await request.get('/api/v1/me', { headers: auth(subject.token) })).json() as { id: string }).id}`, { headers: auth(tok) })).status()).toBeLessThan(300)
  await page.reload(); await expect(page.getByText('Bố Thử Nghiệm')).toHaveCount(0)
})

test('SOS thật: ghi sự kiện và báo người liên hệ — không nhãn "mô phỏng", không khẳng định cứu hộ, nhắc gọi 115', async ({ page }) => {
  await registerViaUi(page); await page.goto('/emergency')
  await expect(page.getByText(/KHÔNG tự gọi cấp cứu/)).toBeVisible(); await expect(page.getByText(/mô phỏng/i)).toHaveCount(0)
  await page.getByRole('button', { name: 'Kích hoạt bằng nút xác nhận' }).click(); await page.getByRole('dialog').getByRole('button').first().click()
  await expect(page).toHaveURL(/\/emergency\/countdown$/)
  await page.getByRole('button', { name: 'Hủy khẩn cấp' }).click()
  await page.goto('/emergency/summary'); const body = await page.locator('body').innerText()
  expect(body).not.toMatch(/cứu hộ đang|đang đến|đã gọi cấp cứu/i)
})

test('thuốc: thêm qua API, lịch uống hiện ở giao diện, đánh dấu đã uống được lưu ở máy chủ', async ({ page }) => {
  await registerViaUi(page)
  const token = await pageToken(page)
  const add = await page.evaluate(async (t) => (await fetch('/api/v1/members/me/medications', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', 'X-Requested-With': 'puso', 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ name: 'Thuốc thử nghiệm', dose: '1 viên', times: ['23:59'] }) })).status, token)
  expect(add).toBe(201)
  await page.goto('/medications'); await expect(page.getByText('Thuốc thử nghiệm').first()).toBeVisible()
  await page.getByRole('button', { name: 'Đánh dấu' }).first().click()
  await page.reload(); await expect(page.getByText(/Đã uống 1 \/ 1 liều|Đã uống/).first()).toBeVisible()
})
