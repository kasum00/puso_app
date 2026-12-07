import { expect, test } from '@playwright/test'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { PASSWORD, auth, e164, grantConsent, pageToken, registerViaApi, registerViaUi, resetRateLimits, seedDoctor, settled } from './helpers'

/** Phase 29.1 — real frontend → real backend journeys for the screens connected in this phase. Synthetic users only. */
test.beforeEach(async () => { await resetRateLimits() })

// BD-80 is NOT resolved (BD-82): even with `keepalive`, reloading at ~40–340 ms intervals still ends in SESSION_REVOKED in some runs (observed: 1 pass, 5 fails of 6).
// Fixing it needs a server-side grace window for the previous refresh token, which weakens reuse detection and so needs explicit approval. Kept as fixme so the evidence stays in the suite.
test.fixme('tải lại NGAY khi đang làm mới phiên (không chờ network idle): phiên không bị mất (BD-80)', async ({ page }) => {
  await registerViaUi(page)
  for (let i = 0; i < 6; i++) {
    await page.goto('/home', { waitUntil: 'commit' })
    await page.waitForTimeout(40 + i * 60) // lands anywhere inside the refresh round trip
    await page.reload({ waitUntil: 'commit' })
  }
  await page.goto('/home'); await expect(page).toHaveURL(/\/home$/); await settled(page)
  await expect(page).toHaveURL(/\/home$/) // still signed in: no SESSION_REVOKED
})

test('số đo thủ công: lưu ở máy chủ, còn sau khi tải lại; đổi mật khẩu thật từ màn Cá nhân', async ({ page, request }) => {
  const { phone } = await registerViaUi(page)
  await page.goto('/health/manual?type=bloodPressure'); await settled(page)
  await page.getByLabel('Tâm thu (mmHg)').fill('128'); await page.getByLabel('Tâm trương (mmHg)').fill('82')
  await page.getByRole('button', { name: 'Lưu số đo' }).click()
  await expect(page.getByRole('button', { name: /Sửa số đo 128\/82/ })).toBeVisible()
  await page.reload(); await settled(page)
  await expect(page.getByRole('button', { name: /Sửa số đo 128\/82/ })).toBeVisible() // came from the server, not memory
  const token = await pageToken(page)
  const list = await (await request.get('/api/v1/members/me/measurements', { headers: auth(token), params: { metric: 'blood_pressure' } })).json() as { items: unknown[] }
  expect(list.items.length).toBe(1)

  await page.goto('/profile'); await settled(page)
  await page.getByLabel('Mật khẩu hiện tại').first().fill(PASSWORD); await page.getByLabel('Mật khẩu mới').fill('Puso-E2E-new-2')
  await page.getByRole('button', { name: 'Đổi mật khẩu' }).click()
  await expect(page.getByText('Đã đổi mật khẩu')).toBeVisible()
  const bad = await request.post('/api/v1/auth/login', { headers: { 'X-Requested-With': 'puso' }, data: { login: e164(phone), password: PASSWORD } })
  expect(bad.status()).toBe(401)
  const ok = await request.post('/api/v1/auth/login', { headers: { 'X-Requested-With': 'puso' }, data: { login: e164(phone), password: 'Puso-E2E-new-2' } })
  expect(ok.status()).toBe(200)
})

test('lời mời gia đình → chấp nhận trên giao diện → yêu cầu quyền → cho phép → thu hồi có hiệu lực ngay', async ({ page, request }) => {
  const viewer = await registerViaApi(request, 'Con Người Xem')
  const subject = await registerViaUi(page, 'Bố Chủ Dữ Liệu')
  const subjectToken = await pageToken(page); const subjectId = (await (await request.get('/api/v1/me', { headers: auth(subjectToken) })).json() as { id: string }).id
  await grantConsent(page, 'family_sharing')
  // the viewer invites the data owner; the owner accepts in the UI
  const inv = await request.post('/api/v1/family/invitations', { headers: { ...auth(viewer.token), 'Idempotency-Key': crypto.randomUUID() }, data: { phone: e164(subject.phone), relationLabel: 'Con', direction: 'i_care_for_them' } })
  expect(inv.status()).toBeLessThan(300)
  await page.goto('/family/invite'); await settled(page)
  await page.getByRole('button', { name: 'Chấp nhận' }).click()
  await expect(page.getByText('Đã chấp nhận kết nối')).toBeVisible()
  // the viewer asks for `summary`; the owner approves it in the sharing screen
  const ar = await request.post(`/api/v1/members/${subjectId}/access-requests`, { headers: { ...auth(viewer.token), 'Idempotency-Key': crypto.randomUUID() }, data: { scopes: ['summary'] } })
  expect(ar.status(), await ar.text()).toBeLessThan(300)
  await page.goto('/settings/privacy/sharing'); await settled(page)
  await page.getByRole('button', { name: 'Cho phép' }).first().click()
  await expect(page.getByText('Đã cấp quyền')).toBeVisible()
  const view = async () => (await request.get(`/api/v1/family/members/${subjectId}/permissions`, { headers: auth(viewer.token) })).json() as Promise<{ scopes: Record<string, boolean> }>
  expect((await view()).scopes.summary).toBe(true)
  await page.getByRole('button', { name: 'Thu hồi toàn bộ quyền' }).first().click()
  await expect(page.getByText(/Đã thu hồi quyền/)).toBeVisible()
  expect((await view()).scopes.summary).toBe(false)
})

test('yêu cầu đặt lịch khám: luôn ở trạng thái chờ xác nhận, không khẳng định đã đặt', async ({ page, request }) => {
  const { doctorId } = await seedDoctor()
  await registerViaUi(page)
  await page.goto(`/appointments/new/${doctorId}`); await settled(page)
  await page.getByLabel('Giờ mong muốn').fill('09:30')
  await page.getByRole('button', { name: 'Tiếp tục' }).click()
  await page.getByRole('button', { name: 'Gửi yêu cầu đặt lịch' }).click()
  await expect(page).toHaveURL(/\/appointments$/)
  await expect(page.getByText(/chờ/i).first()).toBeVisible()
  const token = await pageToken(page)
  const list = await (await request.get('/api/v1/appointments', { headers: auth(token) })).json() as { items: { id: string; status: string }[] }
  expect(list.items).toHaveLength(1); expect(list.items[0]?.status).toBe('pending')
})

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
async function uploadViaUi(page: Page, title: string, body: string) {
  await page.goto('/records/upload'); await settled(page)
  await page.getByTestId('record-file').setInputFiles({ name: `${title}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(body === EICAR ? body : `%PDF-1.4
${body}
%%EOF
`) })
  await page.getByLabel('Tên tài liệu').fill(title)
  await page.getByRole('button', { name: 'Lưu vào hồ sơ y tế' }).click()
  await expect(page).toHaveURL(/\/records$/)
  await page.getByRole('link', { name: new RegExp(title) }).click()
}

test('tệp hồ sơ: tải lên an toàn → quét → sạch thì tải xuống được; tệp nhiễm bị cách ly và không tải được', async ({ page, request }) => {
  await registerViaUi(page)
  await uploadViaUi(page, 'Xét nghiệm sạch', 'hello clean')
  await expect(async () => { await page.reload(); await expect(page.getByTestId('scan-status')).toHaveText('Đã quét: an toàn', { timeout: 2000 }) }).toPass({ timeout: 45_000 })
  await page.getByRole('button', { name: 'Tải xuống' }).click()
  await expect(page.getByText(/Liên kết có hiệu lực/)).toBeVisible()

  await uploadViaUi(page, 'Tệp nhiễm', EICAR)
  await expect(async () => { await page.reload(); await expect(page.getByTestId('scan-status')).toHaveText(/bị chặn/, { timeout: 2000 }) }).toPass({ timeout: 45_000 })
  await expect(page.getByRole('button', { name: 'Tải xuống' })).toBeDisabled()
  const token = await pageToken(page)
  const recs = await (await request.get('/api/v1/members/me/records', { headers: auth(token) })).json() as { items: { id: string; title: string }[] }
  const bad = recs.items.find((r) => r.title === 'Tệp nhiễm'); expect(bad).toBeTruthy()
  expect((await request.get(`/api/v1/records/${bad?.id}/file`, { headers: auth(token) })).status()).toBe(410) // FILE_BLOCKED — the server refuses, not just the button
})

test('báo cáo cá nhân: tạo bản chụp + liên kết (hiện đúng một lần), thu hồi có hiệu lực', async ({ page, request }) => {
  await registerViaUi(page)
  await page.goto('/reports/share'); await settled(page)
  await page.getByRole('button', { name: 'Tạo liên kết chia sẻ' }).click()
  const url = await page.getByTestId('share-url').inputValue(); expect(url).toMatch(/^https?:\/\//)
  await expect(page.getByTestId('share-row')).toHaveCount(1); await expect(page.getByTestId('share-row')).toContainText('đang hiệu lực')
  await page.reload(); await settled(page)
  await expect(page.getByTestId('share-url')).toHaveCount(0) // the URL is never shown again
  await page.getByRole('button', { name: 'Thu hồi' }).click()
  await expect(page.getByTestId('share-row')).toContainText('đã thu hồi')
  const token = await pageToken(page)
  const shares = await (await request.get('/api/v1/reports/shares', { headers: auth(token) })).json() as { items: { status: string }[] }
  expect(shares.items.map((s) => s.status)).toEqual(['revoked'])
})

const LIVE_ROUTES = ['/home', '/health', '/health/manual', '/family', '/family/invite', '/plan', '/plan/goals', '/plan/weekly', '/prevention', '/records', '/records/upload', '/reports/personal', '/reports/share', '/profile', '/settings/subscription', '/settings/privacy/sharing', '/appointments']
test('đáp ứng & thị giác: các màn nối thật không tràn ngang ở 320/390/768/1440; lưu ảnh tham chiếu', async ({ page }) => {
  test.setTimeout(240_000)
  await registerViaUi(page)
  const out = path.join(process.cwd(), 'docs', 'visual', 'phase29_1'); mkdirSync(out, { recursive: true })
  const overflow: string[] = []
  for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [1440, 900]] as const) {
    await page.setViewportSize({ width: w, height: h })
    for (const r of LIVE_ROUTES) {
      await resetRateLimits() // every navigation re-runs the memory-only token refresh; 4×17 loads from one address would hit the per-IP window
      await page.goto(r, { waitUntil: 'domcontentloaded' }); await settled(page)
      await expect(page).toHaveURL(new RegExp(`${r}$`)) // never bounced to /welcome
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (over > 1) overflow.push(`${r}@${w}: +${over}px`)
      if (w === 390 || w === 1440) await page.screenshot({ path: path.join(out, `${r.replace(/\W+/g, '_').replace(/^_/, '')}_${w}.jpg`), type: 'jpeg', quality: 55 })
    }
  }
  expect(overflow, 'horizontal overflow').toEqual([])
})
