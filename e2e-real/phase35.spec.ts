import { expect, test } from '@playwright/test'
import { auth, e164, grantConsent, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 35 — real frontend → real backend: social connection (self-report) and the authorized family care-request / nudge flow. Synthetic users only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Kết nối xã hội: đồng thuận → ghi → tổng hợp đếm (thiếu ≠ 0) → sửa → tải lại → xác nhận qua API (riêng tư, tự khai) → xóa', async ({ page, request }) => {
  await registerViaUi(page)
  await page.goto('/lifestyle'); await settled(page)
  await expect(page.getByTestId('pillar-social')).toContainText('Chưa có ghi nhận trong 7 ngày') // released, nothing logged: never "0"
  await expect(page.getByTestId('pillar-social')).toContainText('Riêng tư')

  await page.goto('/lifestyle/social/log'); await settled(page)
  await expect(page.getByTestId('lifestyle-consent')).toBeVisible()
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await expect(page.getByTestId('sensitive-note')).toContainText('Lối sống nhạy cảm')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page.getByText('Chọn hình thức.')).toBeVisible()
  await page.getByRole('radio', { name: 'Gọi điện' }).click(); await page.getByRole('radio', { name: 'Gia đình' }).click()
  await page.getByLabel(/Số phút/).fill('20')
  await page.getByRole('radiogroup', { name: 'Cảm nhận được hỗ trợ' }).getByRole('radio', { name: '4' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/social$/)
  const sum = page.getByTestId('lifestyle-summary')
  await expect(sum).toContainText('Số lần liên lạc đã ghi1'); await expect(sum).toContainText('Tổng phút đã khai20 phút')
  await expect(sum).toContainText('Cảm nhận được hỗ trợ (TB, thang 1–5)4 (1 lần khai)')

  // a second entry with no minutes and no support level: they stay "not reported"
  await page.goto('/lifestyle/social/log'); await settled(page)
  await page.getByRole('radio', { name: 'Nhắn tin' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/social$/)
  await expect(sum).toContainText('Số lần liên lạc đã ghi2'); await expect(sum).toContainText('Tổng phút đã khai20 phút')
  await expect(sum).toContainText('(1 lần khai)')

  // edit: clear the support level
  await page.getByRole('link', { name: 'Sửa ghi nhận này' }).last().click(); await settled(page)
  await page.getByRole('radiogroup', { name: 'Cảm nhận được hỗ trợ' }).getByRole('radio', { name: '4' }).click()
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/social$/)
  await page.reload(); await settled(page)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('Cảm nhận được hỗ trợ (TB, thang 1–5)chưa khai')
  await expect(page.getByTestId('lifestyle-summary')).not.toContainText(/cô đơn|nguy cơ|\d+\/100/i)

  const token = await pageToken(page)
  const all = await (await request.get('/api/v1/members/me/lifestyle/entries?pillar=social', { headers: auth(token) })).json() as { items: { pillar: string; kind: string; source: string; socialType: string | null; supportLevel: number | null }[] }
  expect(all.items).toHaveLength(2)
  expect(all.items.every((e) => e.source === 'self_report' && e.pillar === 'social' && e.kind === 'social_contact')).toBe(true)
  expect(all.items.every((e) => e.supportLevel === null)).toBe(true)
  const m = await (await request.get('/api/v1/members/me/measurements?metric=steps', { headers: auth(token) })).json() as { items?: unknown[] }
  expect(m.items ?? []).toHaveLength(0)

  const n = await page.getByTestId('lifestyle-entry').count()
  for (let left = n - 1; left >= 0; left--) { await page.getByRole('button', { name: 'Xóa ghi nhận này' }).first().click(); await expect(page.getByTestId('lifestyle-entry')).toHaveCount(left) }
  await page.reload(); await settled(page)
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
})

test('Việc nhờ người thân và lời nhắc: cấp quyền riêng → đồng thuận → nhờ → trả lời → nhắc (giới hạn) → thu hồi có hiệu lực ngay', async ({ page, browser, request }) => {
  const ctx2 = await browser.newContext(); const viewerPage = await ctx2.newPage()
  try {
    await registerViaUi(viewerPage, 'Con Người Nhờ')
    const viewerToken = await pageToken(viewerPage)
    const subject = await registerViaUi(page, 'Bố Chủ Dữ Liệu')
    const subjectToken = await pageToken(page); const subjectId = (await (await request.get('/api/v1/me', { headers: auth(subjectToken) })).json() as { id: string }).id
    await grantConsent(page, 'family_sharing')

    // relationship + the explicit, separate grant: the viewer asks for `care_requests`, the owner allows it in the sharing screen
    const inv = await request.post('/api/v1/family/invitations', { headers: { ...auth(viewerToken), 'Idempotency-Key': crypto.randomUUID() }, data: { phone: e164(subject.phone), relationLabel: 'Con', direction: 'i_care_for_them' } })
    expect(inv.status()).toBeLessThan(300)
    await page.goto('/family/invite'); await settled(page)
    await page.getByRole('button', { name: 'Chấp nhận' }).click(); await expect(page.getByText('Đã chấp nhận kết nối')).toBeVisible()

    const ask = (kind = 'measure_bp') => request.post('/api/v1/care-tasks', { headers: { ...auth(viewerToken), 'Idempotency-Key': crypto.randomUUID() }, data: { memberId: subjectId, kind } })
    expect((await ask()).status()).toBe(403) // a relationship — even with read grants — is not the right to ask
    const ar = await request.post(`/api/v1/members/${subjectId}/access-requests`, { headers: { ...auth(viewerToken), 'Idempotency-Key': crypto.randomUUID() }, data: { scopes: ['care_requests'] } })
    expect(ar.status(), await ar.text()).toBeLessThan(300)
    await page.goto('/settings/privacy/sharing'); await settled(page)
    await expect(page.getByText('Gửi yêu cầu & nhắc').first()).toBeVisible()
    await page.getByRole('button', { name: 'Cho phép' }).first().click(); await expect(page.getByText('Đã cấp quyền')).toBeVisible()
    expect((await ask()).status()).toBe(403) // granted, but the owner has not turned request-receiving on yet

    // the owner turns it on in the care screen; nothing is sent before they do
    await page.goto('/family/tasks'); await settled(page)
    await expect(page.getByText('Bạn chưa bật nhận yêu cầu')).toBeVisible()
    await page.getByRole('button', { name: 'Bật nhận yêu cầu từ người thân' }).click()
    await expect(page.getByText('Đã bật nhận yêu cầu từ người thân')).toBeVisible()

    const perm = await (await request.get(`/api/v1/family/members/${subjectId}/permissions`, { headers: auth(viewerToken) })).json() as { scopes: Record<string, boolean> }
    expect(perm.scopes.care_requests).toBe(true)
    // the relative asks through the UI: a fixed choice, no free text
    await viewerPage.goto('/family/tasks'); await settled(viewerPage)
    const opt = viewerPage.getByRole('option', { name: /Bố Chủ Dữ Liệu/ }); await expect(opt).toHaveCount(1)
    await viewerPage.getByLabel('Cho ai').selectOption(await opt.getAttribute('value') as string)
    await viewerPage.getByLabel('Việc cần nhờ').selectOption('measure_bp')
    await viewerPage.getByRole('button', { name: 'Gửi yêu cầu' }).click()
    await expect(viewerPage.getByText('Đã gửi yêu cầu')).toBeVisible()
    await expect(viewerPage.getByTestId('care-request').filter({ hasText: 'Đo huyết áp' })).toContainText('Đang chờ trả lời')
    expect((await ask('measure_bp')).status()).toBe(409) // already waiting

    // the owner sees it (in the screen and in the in-app notifications), and answers with a fixed choice
    await page.reload(); await settled(page)
    const row = page.getByTestId('care-request').filter({ hasText: 'Đo huyết áp' })
    await expect(row).toContainText('Con Người Nhờ'); await expect(row).toContainText('Đang chờ trả lời')
    const notes = await (await request.get('/api/v1/notifications', { headers: auth(subjectToken) })).json() as { items: { type: string; title: string; body: string }[] }
    expect(notes.items.find((n) => n.type === 'care.task_requested')).toMatchObject({ title: expect.stringContaining('Con Người Nhờ') })
    expect(JSON.stringify(notes.items)).not.toMatch(/mmHg|\d+\/\d+/)
    await row.getByRole('button', { name: /Đã làm/ }).click()
    await expect(row).toContainText('Đã làm')
    await viewerPage.reload(); await settled(viewerPage)
    await expect(viewerPage.getByTestId('care-request').filter({ hasText: 'Đo huyết áp' })).toContainText('Đã làm')
    const told = await (await request.get('/api/v1/notifications', { headers: auth(viewerToken) })).json() as { items: { type: string }[] }
    expect(told.items.some((n) => n.type === 'care.task_answered')).toBe(true)
    const dose = await (await request.get('/api/v1/members/me/measurements?metric=blood_pressure', { headers: auth(subjectToken) })).json() as { items?: unknown[] }
    expect(dose.items ?? []).toHaveLength(0) // answering recorded nothing about health

    // a nudge from the family screen (in-app only), limited to 3 a day per pair
    await viewerPage.goto('/family'); await settled(viewerPage)
    await viewerPage.getByRole('button', { name: /Nhắc .*trong ứng dụng/ }).click()
    await expect(viewerPage.getByText(/Đã gửi lời nhắc trong ứng dụng/)).toBeVisible()
    const nudge = () => request.post(`/api/v1/members/${subjectId}/nudges`, { headers: { ...auth(viewerToken), 'Idempotency-Key': crypto.randomUUID() }, data: { kind: 'general' } })
    expect((await nudge()).status()).toBe(202); expect((await nudge()).status()).toBe(202)
    expect((await nudge()).status()).toBe(429)
    await page.goto('/notifications'); await settled(page)
    await expect(page.getByText(/nhắc bạn/).first()).toBeVisible()

    // revocation is immediate: the owner revokes; asking and nudging stop, the request disappears for both sides
    await ask('call_back').then((r) => expect(r.status()).toBe(201))
    await page.goto('/settings/privacy/sharing'); await settled(page)
    await page.getByRole('button', { name: 'Thu hồi toàn bộ quyền' }).first().click(); await expect(page.getByText(/Đã thu hồi quyền/)).toBeVisible()
    expect((await ask('check_in')).status()).toBe(403); expect((await nudge()).status()).toBe(403)
    const mine = await (await request.get('/api/v1/care-tasks', { headers: auth(subjectToken) })).json() as { items: unknown[] }
    expect(mine.items).toHaveLength(0)
    await page.goto('/family/tasks'); await settled(page)
    await expect(page.getByTestId('care-request')).toHaveCount(0)
    await viewerPage.goto('/family'); await settled(viewerPage)
    await expect(viewerPage.getByRole('button', { name: /Nhắc .*trong ứng dụng/ })).toHaveCount(0)
  } finally { await ctx2.close() }
})
