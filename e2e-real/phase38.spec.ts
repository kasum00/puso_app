import { expect, test } from '@playwright/test'
import { auth, e164, grantConsent, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/**
 * Phase 38 — one integrated journey, real frontend → real backend, two users: all six pillars (explicit 0 vs missing), entry deletion, goals
 * (calculated progress vs the person's own "achieved"), a reminder, the report, family read access by scope, a care request and a nudge, revocation, and a share link.
 * Synthetic users only.
 */
test.beforeEach(async () => { await resetRateLimits() })

const local = (hoursAgo: number) => { const d = new Date(Date.now() - hoursAgo * 3_600_000); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }

test('Hành trình tích hợp: 6 trụ cột → mục tiêu → nhắc → báo cáo → người thân theo quyền → việc nhờ + nhắc → thu hồi → liên kết', async ({ page, browser, request }) => {
  test.setTimeout(420_000)
  const ctx2 = await browser.newContext(); const viewerPage = await ctx2.newPage()
  try {
    await registerViaUi(viewerPage, 'Con Người Xem')
    const vToken = await pageToken(viewerPage)
    const viewerId = (await (await request.get('/api/v1/me', { headers: auth(vToken) })).json() as { id: string }).id
    const owner = await registerViaUi(page, 'Bố Chủ Hành Trình')
    const oToken = await pageToken(page)
    const oId = (await (await request.get('/api/v1/me', { headers: auth(oToken) })).json() as { id: string }).id
    const save = async (to: RegExp) => { await page.getByRole('button', { name: 'Lưu ghi nhận' }).click(); await expect(page).toHaveURL(to) }

    // ── six pillars through the real forms; consent first, nothing written before it
    await page.goto('/lifestyle/nutrition/log'); await settled(page)
    await expect(page.getByTestId('lifestyle-consent')).toBeVisible()
    await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
    await page.getByRole('radio', { name: 'Bữa trưa' }).click(); await page.getByRole('checkbox', { name: 'Rau' }).click(); await page.getByRole('radio', { name: 'Như thường lệ' }).click()
    await save(/\/lifestyle\/nutrition$/)
    await page.goto('/lifestyle/activity/log'); await settled(page)
    await page.getByLabel('Số bước').fill('4000'); await page.getByLabel('Số phút vận động').fill('30'); await page.getByRole('radio', { name: 'Đi bộ' }).click()
    await save(/\/lifestyle\/activity$/)
    await page.goto('/lifestyle/sleep/log'); await settled(page)
    await page.getByLabel('Giờ đi ngủ').fill(local(10)); await page.getByLabel('Giờ thức dậy').fill(local(2.5)); await save(/\/lifestyle\/sleep$/)
    await page.goto('/lifestyle/stress/log'); await settled(page)
    await page.getByRole('radiogroup', { name: 'Mức căng thẳng' }).getByRole('radio', { name: '4' }).click(); await page.getByRole('checkbox', { name: 'Công việc' }).click(); await save(/\/lifestyle\/stress$/)
    await page.goto('/lifestyle/substances/log'); await settled(page)
    await page.getByRole('radio', { name: 'Rượu bia' }).click(); await page.getByLabel(/Số lần \/ số đơn vị/).fill('0'); await save(/\/lifestyle\/substances$/) // an explicit zero
    await page.goto('/lifestyle/social/log'); await settled(page)
    await page.getByRole('radio', { name: 'Gọi điện' }).click(); await page.getByRole('radio', { name: 'Gia đình' }).click(); await page.getByLabel(/Số phút/).fill('20'); await save(/\/lifestyle\/social$/)
    await page.goto('/lifestyle'); await settled(page)
    for (const p of ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social']) await expect(page.getByTestId(`pillar-${p}`)).toContainText('1/7 ngày có ghi nhận')

    // ── deleting an entry: that pillar goes back to "not reported" (never 0)
    await page.goto('/lifestyle/nutrition'); await settled(page)
    await page.getByRole('button', { name: 'Xóa ghi nhận này' }).first().click(); await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
    await page.goto('/lifestyle'); await settled(page)
    await expect(page.getByTestId('pillar-nutrition')).toContainText('Chưa có ghi nhận trong 7 ngày')

    // ── goals: calculated progress; a limit with an explicit 0 is "within", never "unmet"; achieved is the person's own mark
    await page.goto('/lifestyle/activity'); await settled(page)
    await page.getByLabel(/Mức bạn chọn/).fill('3000'); await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
    await expect(page.getByTestId('goal-progress')).toContainText('Đã bằng hoặc vượt mức bạn đặt: 4.000/3.000')
    await page.goto('/lifestyle/substances'); await settled(page)
    await page.getByLabel('Bạn muốn theo dõi').selectOption({ label: 'Rượu bia (số bạn tự nhập)' })
    await page.getByLabel('Kiểu mục tiêu').selectOption('at_most'); await page.getByLabel(/Mức bạn chọn/).fill('3'); await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
    await expect(page.getByTestId('goal-progress')).toContainText('Đang trong giới hạn bạn đặt: 0/3')
    await page.goto('/lifestyle/sleep'); await settled(page)
    await page.getByLabel(/Mức bạn chọn/).fill('5'); await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
    await expect(page.getByTestId('goal-progress')).toContainText(/chưa ghi nhận gì|Đang theo dõi: 1\/5/) // depends on whether the night falls on today's local date — either way it is never "0" or "unmet"
    await page.goto('/lifestyle'); await settled(page)
    await expect(page.getByTestId('goal-summary')).toContainText('đang đạt mức bạn đặt'); await expect(page.getByTestId('goal-summary')).not.toContainText('đã tự đánh dấu')

    // ── a reminder
    await page.goto('/lifestyle/reminders'); await settled(page)
    await page.getByLabel('Trụ cột').selectOption({ label: 'Giấc ngủ' }); await page.getByRole('button', { name: 'Đặt nhắc nhở' }).click()
    await expect(page.getByTestId('lifestyle-reminder')).toContainText('Giấc ngủ • 08:00')

    // ── the report: 6 pillars, source labels, missing vs zero, calculated vs confirmed
    await page.goto('/lifestyle/report'); await settled(page)
    await expect(page.getByTestId('report-pillar-activity')).toContainText('Tổng số bước: 4.000'); await expect(page.getByTestId('report-pillar-activity')).toContainText('Tự khai')
    await expect(page.getByTestId('report-pillar-sleep')).toContainText('Giấc ngủ trung bình: 7 giờ 30 phút')
    await expect(page.getByTestId('report-pillar-nutrition')).toContainText('Chưa có ghi nhận trong kỳ này.') // deleted ⇒ missing
    await expect(page.getByTestId('report-pillar-substances')).toContainText('Rượu bia (số bạn tự nhập): 0 trong 1 ngày có khai') // explicit zero
    await expect(page.getByTestId('report-pillar-social')).toContainText('Tổng phút liên lạc đã khai: 20'); await expect(page.getByTestId('report-pillar-stress')).toContainText('Số lần ghi căng thẳng/tâm trạng: 1')
    await expect(page.getByTestId('report-goal').first()).not.toContainText('tự đánh dấu đã đạt')
    await page.goto('/lifestyle/activity'); await settled(page)
    await page.getByRole('button', { name: 'Tôi đánh dấu đã đạt' }).click(); await expect(page.getByTestId('goal-progress')).toContainText('Bạn đã đánh dấu đã đạt')
    await page.goto('/lifestyle/report'); await settled(page)
    await expect(page.getByTestId('report-goal').filter({ hasText: 'Tổng số bước' })).toContainText('tự đánh dấu đã đạt')

    // ── family: relationship, then scopes one at a time
    await grantConsent(page, 'family_sharing') // request-receiving (lifestyle_family_checkin) is switched on later, in the care screen
    const inv = await request.post('/api/v1/family/invitations', { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { phone: e164(owner.phone), relationLabel: 'Con', direction: 'i_care_for_them' } })
    expect(inv.status()).toBeLessThan(300)
    await request.post(`/api/v1/family/invitations/${((await inv.json()) as { id: string }).id}/accept`, { headers: auth(oToken) })
    const grant = (scopes: string[]) => request.put(`/api/v1/me/grants/users/${viewerId}`, { headers: auth(oToken), data: { scopes } })
    const asViewer = (u: string) => request.get(`/api/v1${u}`, { headers: auth(vToken) })
    expect((await asViewer(`/members/${oId}/lifestyle/overview`)).status()).toBe(403)
    expect((await grant(['lifestyle', 'care_requests'])).status()).toBeLessThan(300)
    await viewerPage.goto(`/lifestyle/report?member=${oId}`); await settled(viewerPage)
    await expect(viewerPage.getByTestId('report-pillar-activity')).toContainText('Tổng số bước: 4.000'); await expect(viewerPage.getByTestId('report-pillar-stress')).toHaveCount(0)
    await expect(viewerPage.getByTestId('report-pillar-sleep')).toContainText('7 giờ 30 phút')
    expect(await viewerPage.locator('main').innerText()).not.toMatch(/Rượu bia|căng thẳng|xã hội|Thuốc lá/i)
    const lifeText = await (await asViewer(`/members/${oId}/lifestyle/entries`)).text()
    expect(lifeText).not.toMatch(/"pillar":"(stress|substances|social)"/); expect((await asViewer(`/members/${oId}/lifestyle/entries?pillar=social`)).status()).toBe(403)
    expect((await asViewer(`/members/${oId}/lifestyle/goals?pillar=substances`)).status()).toBe(403)

    // ── care request (the owner turns request-receiving on) and an in-app nudge; neither records anything about health
    await page.goto('/family/tasks'); await settled(page)
    await page.getByRole('button', { name: 'Bật nhận yêu cầu từ người thân' }).click(); await expect(page.getByText('Đã bật nhận yêu cầu từ người thân')).toBeVisible()
    const ask = await request.post('/api/v1/care-tasks', { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { memberId: oId, kind: 'measure_bp' } })
    expect(ask.status()).toBe(201)
    await page.reload(); await settled(page)
    const row = page.getByTestId('care-request').filter({ hasText: 'Đo huyết áp' }); await expect(row).toContainText('Đang chờ trả lời')
    await row.getByRole('button', { name: /Đã làm/ }).click(); await expect(row).toContainText('Đã làm')
    const nudge = () => request.post(`/api/v1/members/${oId}/nudges`, { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { kind: 'general' } })
    expect((await nudge()).status()).toBe(202)
    const notes = await (await request.get('/api/v1/notifications', { headers: auth(oToken) })).json() as { items: { type: string }[] }
    expect(JSON.stringify(notes)).not.toMatch(/stress|căng thẳng|Rượu|tobacco|substance/i)
    expect(notes.items.some((n) => n.type === 'care.nudge')).toBe(true)
    expect(((await (await request.get('/api/v1/members/me/measurements?metric=blood_pressure', { headers: auth(oToken) })).json()) as { items?: unknown[] }).items ?? []).toHaveLength(0)

    // ── both lifestyle scopes: the private pillars appear; revoking closes everything on the very next read
    expect((await grant(['lifestyle', 'lifestyle_sensitive', 'care_requests'])).status()).toBeLessThan(300)
    await viewerPage.reload(); await settled(viewerPage)
    await expect(viewerPage.getByTestId('report-pillar-substances')).toContainText('Rượu bia (số bạn tự nhập): 0 trong 1 ngày có khai')
    const frozen = await (await request.post('/api/v1/reports', { headers: { ...auth(vToken), 'Idempotency-Key': crypto.randomUUID() }, data: { kind: 'family', memberIds: [oId], from: new Date().toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10), sections: ['lifestyle', 'lifestyle_sensitive'] } })).json() as { id: string }
    const grants = await (await request.get('/api/v1/me/grants', { headers: auth(oToken) })).json() as { items: { id: string }[] }
    for (const g of grants.items) await request.delete(`/api/v1/me/grants/${g.id}`, { headers: auth(oToken) })
    expect((await asViewer(`/members/${oId}/lifestyle/overview`)).status()).toBe(403)
    expect(((await (await asViewer(`/reports/${frozen.id}`)).json()) as { sections: unknown[] }).sections).toEqual([]) // the frozen report does not bypass revocation
    expect((await nudge()).status()).toBe(403)
    await viewerPage.reload(); await settled(viewerPage)
    await expect(viewerPage.getByText('Chưa được chia sẻ')).toBeVisible()

    // ── a link: only the non-private pillars, and nothing once the person withdraws lifestyle consent
    await page.goto('/lifestyle/report'); await settled(page)
    await page.getByRole('button', { name: 'Tạo liên kết 7 ngày' }).click()
    const url = new URL((await page.getByTestId('report-link').innerText()).trim(), 'http://x').pathname
    const pub = await request.get(url); expect(pub.status()).toBe(200)
    const body = await pub.text(); expect(body).not.toMatch(/stress|substance|"social"|lifestyle_sensitive|Rượu/i); expect(body).toContain('4000')
    await request.put('/api/v1/me/consents/lifestyle_self_report', { headers: auth(oToken), data: { granted: false, textVersion: '0' } })
    expect(((await (await request.get(url)).json()) as { sections: unknown[] }).sections).toEqual([])
  } finally { await ctx2.close() }
})
