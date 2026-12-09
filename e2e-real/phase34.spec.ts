import { expect, test } from '@playwright/test'
import { auth, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 34 — real frontend → real backend: self-reported stress/mood, relaxation and substances (sensitive). Synthetic user only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Căng thẳng và chất có hại: đồng thuận → ghi → tổng hợp đếm → sửa → tải lại → xác nhận qua API (riêng tư, không số đo) → xóa', async ({ page, request }) => {
  await registerViaUi(page)
  await page.goto('/lifestyle'); await settled(page)
  await expect(page.getByTestId('pillar-stress')).toContainText('Chưa có ghi nhận trong 7 ngày') // missing, never "0"
  await expect(page.getByTestId('pillar-substances')).toContainText('Chưa có ghi nhận trong 7 ngày')

  await page.goto('/lifestyle/stress/log'); await settled(page)
  await expect(page.getByTestId('lifestyle-consent')).toBeVisible() // nothing is written before consent
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await expect(page.getByTestId('sensitive-note')).toContainText('Lối sống nhạy cảm')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page.getByText(/Chọn mức căng thẳng, tâm trạng/)).toBeVisible()
  await page.getByRole('radiogroup', { name: 'Mức căng thẳng' }).getByRole('radio', { name: '4' }).click()
  await page.getByRole('checkbox', { name: 'Công việc' }).click()
  await page.getByLabel(/Ghi chú/).fill('ghi chú thử nghiệm')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/stress$/)
  const sum = page.getByTestId('lifestyle-summary')
  await expect(sum).toContainText('Mức căng thẳng (TB, thang 1–5)4 (1 lần khai)')
  await expect(sum).toContainText('Tâm trạng (TB, thang 1–5)chưa khai')

  // relaxation
  await page.goto('/lifestyle/stress/log?mode=relax'); await settled(page)
  await page.getByRole('radio', { name: 'Thở sâu' }).click(); await page.getByLabel(/Số phút/).fill('10')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/stress$/)
  await expect(sum).toContainText('Tổng phút thư giãn đã khai10 phút')

  // substances: an explicit 0 is "none"; the others stay "not reported"
  await page.goto('/lifestyle/substances/log'); await settled(page)
  await page.getByRole('radio', { name: 'Rượu bia' }).click(); await page.getByLabel(/Số lần \/ số đơn vị/).fill('0')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/substances$/)
  const sub = page.getByTestId('substance-summary')
  await expect(sub).toContainText('Rượu bia: 0 (bạn tự nhập) trong 1 ngày có khai, 1 ngày khai 0')
  await expect(sub).toContainText('Thuốc lá: chưa khai')

  // edit a stress entry (level 4 → 2)
  await page.goto('/lifestyle/stress'); await settled(page)
  await page.getByRole('link', { name: 'Sửa ghi nhận này' }).last().click(); await settled(page)
  await page.getByRole('radiogroup', { name: 'Mức căng thẳng' }).getByRole('radio', { name: '2' }).click()
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/stress$/)

  // persisted by the server: self_report only, no measurement, no derived field
  await page.reload(); await settled(page)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('2 (1 lần khai)')
  await expect(page.locator('main')).not.toContainText(/nguy cơ|\d+\/100/i)
  const token = await pageToken(page)
  const all = await (await request.get('/api/v1/members/me/lifestyle/entries', { headers: auth(token) })).json() as { items: { pillar: string; kind: string; source: string; stressLevel: number | null; substanceCount: number | null }[] }
  expect(all.items.every((e) => e.source === 'self_report')).toBe(true)
  expect(all.items.find((e) => e.kind === 'stress_checkin')).toMatchObject({ pillar: 'stress', stressLevel: 2 })
  expect(all.items.find((e) => e.kind === 'substance_log')).toMatchObject({ pillar: 'substances', substanceCount: 0 })
  for (const metric of ['steps', 'active_minutes', 'sleep_duration', 'stress_index']) {
    const m = await (await request.get(`/api/v1/members/me/measurements?metric=${metric}`, { headers: auth(token) })).json() as { items?: unknown[] }
    expect(m.items ?? []).toHaveLength(0)
  }

  // delete everything
  for (const path of ['/lifestyle/stress', '/lifestyle/substances']) {
    await page.goto(path); await settled(page)
    const n = await page.getByTestId('lifestyle-entry').count()
    for (let left = n - 1; left >= 0; left--) { await page.getByRole('button', { name: 'Xóa ghi nhận này' }).first().click(); await expect(page.getByTestId('lifestyle-entry')).toHaveCount(left) }
    await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
  }
})
