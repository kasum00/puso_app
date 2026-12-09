import { expect, test } from '@playwright/test'
import { auth, e164, grantConsent, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 37 — real frontend → real backend, TWO users and permission changes: lifestyle report + family view + link sharing. Synthetic users only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Báo cáo lối sống: chủ xem đủ 6 trụ cột → người thân theo từng phạm vi → thu hồi có hiệu lực ngay → liên kết không có trụ cột riêng tư → rút đồng ý thì liên kết trống', async ({ page, browser, request }) => {
  test.setTimeout(240_000)
  const ctx2 = await browser.newContext(); const viewerPage = await ctx2.newPage()
  try {
    await registerViaUi(viewerPage, 'Con Người Xem')
    const vToken = await pageToken(viewerPage)
    const owner = await registerViaUi(page, 'Bố Chủ Báo Cáo')
    const oToken = await pageToken(page)
    const oId = (await (await request.get('/api/v1/me', { headers: auth(oToken) })).json() as { id: string }).id
    await grantConsent(page, 'family_sharing'); await grantConsent(page, 'lifestyle_self_report')

    // the owner logs steps through the real screen, and private entries through the API (same endpoints the screens use)
    await page.goto('/lifestyle/activity/log'); await settled(page)
    await page.getByLabel('Số bước').fill('3000'); await page.getByLabel('Số phút vận động').fill('25'); await page.getByRole('radio', { name: 'Đi bộ' }).click()
    await page.getByRole('button', { name: 'Lưu ghi nhận' }).click(); await expect(page).toHaveURL(/\/lifestyle\/activity$/)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
    const post = (body: Record<string, unknown>) => request.post('/api/v1/members/me/lifestyle/entries', { headers: { ...auth(oToken), 'Idempotency-Key': crypto.randomUUID() }, data: body })
    expect((await post({ pillar: 'substances', kind: 'substance_log', date: today, substance: 'tobacco', substanceCount: 2 })).status()).toBe(201)
    expect((await post({ pillar: 'stress', kind: 'stress_checkin', occurredAt: new Date(Date.now() - 60_000).toISOString(), stressLevel: 4, mood: 2, triggers: ['work'] })).status()).toBe(201)

    // own report: all six pillars, source labels, missing ≠ 0; sleep/nutrition/social have nothing reported
    await page.goto('/lifestyle'); await settled(page)
    await page.getByRole('link', { name: 'Báo cáo lối sống' }).click(); await settled(page)
    await expect(page.getByTestId('report-pillar-activity')).toContainText('Tổng số bước: 3.000')
    await expect(page.getByTestId('report-pillar-activity')).toContainText('Tự khai')
    await expect(page.getByTestId('report-pillar-sleep')).toContainText('Chưa có ghi nhận trong kỳ này.')
    await expect(page.getByTestId('report-pillar-substances')).toContainText('Thuốc lá (số bạn tự nhập): 2')
    await expect(page.getByTestId('report-pillar-social')).toContainText('Chưa có ghi nhận')
    await expect(page.getByTestId('report-pillar-stress')).toBeVisible()

    // relationship (viewer cares for owner; owner accepts), but NO grant yet
    const inv = await request.post('/api/v1/family/invitations', { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { phone: e164(owner.phone), relationLabel: 'Con', direction: 'i_care_for_them' } })
    expect(inv.status()).toBeLessThan(300)
    await request.post(`/api/v1/family/invitations/${((await inv.json()) as { id: string }).id}/accept`, { headers: auth(oToken) })
    const grant = (scopes: string[]) => request.put(`/api/v1/me/grants/users/${(viewerIdOf)}`, { headers: auth(oToken), data: { scopes } })
    const viewerIdOf = (await (await request.get('/api/v1/me', { headers: auth(vToken) })).json() as { id: string }).id
    const api = (u: string) => request.get(`/api/v1${u}`, { headers: auth(vToken) })
    expect((await api(`/members/${oId}/lifestyle/overview`)).status()).toBe(403) // a relationship alone opens nothing

    // `lifestyle` only: steps yes; the private pillars are absent and nothing says what they hold
    expect((await grant(['lifestyle'])).status()).toBeLessThan(300)
    await viewerPage.goto(`/lifestyle/report?member=${oId}`); await settled(viewerPage)
    await expect(viewerPage.getByTestId('report-pillar-activity')).toContainText('Tổng số bước: 3.000')
    await expect(viewerPage.getByTestId('report-pillar-sleep')).toContainText('Chưa có ghi nhận trong kỳ này.') // not 0
    await expect(viewerPage.getByTestId('report-pillar-stress')).toHaveCount(0)
    await expect(viewerPage.getByRole('button', { name: /Tạo liên kết/ })).toHaveCount(0)
    expect(await viewerPage.locator('main').innerText()).not.toMatch(/Thuốc lá|căng thẳng|xã hội/i)
    const raw = await (await api(`/reports/family?${new URLSearchParams({ sections: 'lifestyle,lifestyle_sensitive', memberIds: oId })}`)).text()
    expect(raw).not.toMatch(/tobacco|stress|substances|"social"/i)

    // both scopes: private pillars appear
    expect((await grant(['lifestyle', 'lifestyle_sensitive'])).status()).toBeLessThan(300)
    await viewerPage.reload(); await settled(viewerPage)
    await expect(viewerPage.getByTestId('report-pillar-substances')).toContainText('Thuốc lá (số bạn tự nhập): 2')

    // revoked: effective at once, on the very next read — and a report frozen earlier does not bypass it
    const frozen = await (await request.post('/api/v1/reports', { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { kind: 'family', memberIds: [oId], from: today, to: today, sections: ['lifestyle', 'lifestyle_sensitive'] } })).json() as { id: string; sections: unknown[] }
    expect(frozen.sections).toHaveLength(2)
    expect((await grant(['lifestyle'])).status()).toBeLessThan(300)
    expect(((await (await api(`/reports/${frozen.id}`)).json()) as { sections: { code: string }[] }).sections.map((s) => s.code)).toEqual(['lifestyle'])
    const grants = await (await request.get('/api/v1/me/grants', { headers: auth(oToken) })).json() as { items: { id: string }[] }
    for (const g of grants.items) await request.delete(`/api/v1/me/grants/${g.id}`, { headers: auth(oToken) })
    expect(((await (await api(`/reports/${frozen.id}`)).json()) as { sections: unknown[] }).sections).toEqual([])
    await viewerPage.reload(); await settled(viewerPage)
    await expect(viewerPage.getByText('Chưa được chia sẻ')).toBeVisible()
    await expect(viewerPage.getByTestId('report-pillar-activity')).toHaveCount(0)

    // goals in the report: calculated progress ≠ the person's own "achieved"
    await page.goto('/lifestyle/activity'); await settled(page)
    await page.getByLabel(/Mức bạn chọn/).fill('2000'); await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
    await expect(page.getByTestId('lifestyle-goal')).toContainText('Đã bằng hoặc vượt mức bạn đặt: 3.000/2.000')
    await page.goto('/lifestyle/report'); await settled(page)
    await expect(page.getByTestId('report-goal')).toContainText('Tiến độ tính từ ghi nhận: Đã bằng hoặc vượt mức bạn đặt')
    await expect(page.getByTestId('report-goal')).not.toContainText('tự đánh dấu đã đạt')
    await page.goto('/lifestyle/activity'); await settled(page)
    await page.getByRole('button', { name: 'Tôi đánh dấu đã đạt' }).click(); await expect(page.getByTestId('goal-progress')).toContainText('Bạn đã đánh dấu đã đạt')
    await page.goto('/lifestyle/report'); await settled(page)
    await expect(page.getByTestId('report-goal')).toContainText('tự đánh dấu đã đạt')

    // link: only the non-private pillars; the same link goes empty when the owner withdraws lifestyle consent
    await page.getByRole('button', { name: 'Tạo liên kết 7 ngày' }).click()
    const url = (await page.getByTestId('report-link').innerText()).trim()
    const pub = await request.get(url.startsWith('http') ? new URL(url).pathname : url)
    expect(pub.status()).toBe(200)
    const body = await pub.text()
    expect((JSON.parse(body) as { sections: { code: string }[] }).sections.map((s) => s.code)).toEqual(['lifestyle'])
    expect(body).not.toMatch(/tobacco|stress|substances|"social"|lifestyle_sensitive/i)
    expect(body).toContain('3000')
    await request.put('/api/v1/me/consents/lifestyle_self_report', { headers: auth(oToken), data: { granted: false, textVersion: '0' } })
    expect(((await (await request.get(url.startsWith('http') ? new URL(url).pathname : url)).json()) as { sections: unknown[] }).sections).toEqual([])
  } finally { await ctx2.close() }
})
