import { expect, test } from '@playwright/test'
import { auth, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 32 — real frontend → real backend: self-reported activity and sleep. Synthetic user only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Lối sống: đồng thuận → ghi nhận vận động và giấc ngủ → tổng hợp tất định → còn sau khi tải lại → xóa', async ({ page, request }) => {
  await registerViaUi(page)
  await page.goto('/lifestyle'); await settled(page)
  await expect(page.getByTestId('pillar-activity')).toContainText('Chưa có ghi nhận trong 7 ngày')
  await expect(page.getByTestId('pillar-social')).toContainText('Chưa có ghi nhận') // released (Phase 35): nothing logged, no numbers, no score

  // activity: the consent gate comes first and nothing is written before it
  await page.goto('/lifestyle/activity/log'); await settled(page)
  await expect(page.getByTestId('lifestyle-consent')).toBeVisible()
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await page.getByLabel('Số bước').fill('5000'); await page.getByLabel('Số phút vận động').fill('30')
  await page.getByRole('radio', { name: 'Đi bộ' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/activity$/)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('5.000')
  await expect(page.getByTestId('lifestyle-summary')).toContainText('30 phút')
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(1)

  // sleep: duration is the difference of the two times the user typed
  await page.goto('/lifestyle/sleep/log'); await settled(page)
  const at = (hoursAgo: number) => { const d = new Date(Date.now() - hoursAgo * 3_600_000); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }
  await page.getByLabel('Giờ đi ngủ').fill(at(10)); await page.getByLabel('Giờ thức dậy').fill(at(2.5))
  await expect(page.getByText('Thời gian ngủ theo giờ bạn nhập: 7 giờ 30 phút')).toBeVisible()
  await page.getByLabel(/Số lần thức giấc/).fill('2')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/sleep$/)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('7 giờ 30 phút')

  // the dashboard shows both as self-reported; the data came from the server
  await page.reload(); await settled(page)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('7 giờ 30 phút')
  await page.goto('/lifestyle'); await settled(page)
  await expect(page.getByTestId('pillar-activity')).toContainText('1/7 ngày có ghi nhận'); await expect(page.getByTestId('pillar-sleep')).toContainText('Tự khai')

  // numbers are ordinary MANUAL measurements (one source of truth), never device values
  const token = await pageToken(page)
  const m = await (await request.get('/api/v1/members/me/measurements?metric=steps', { headers: auth(token) })).json() as { items: { value: number; source: string; deviceId: string | null }[] }
  expect(m.items).toHaveLength(1); expect(m.items[0]).toMatchObject({ value: 5000, source: 'manual', deviceId: null })

  // delete removes the entry and its measurement together
  await page.goto('/lifestyle/activity'); await settled(page)
  await page.getByRole('button', { name: 'Xóa ghi nhận này' }).click()
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
  const after = await (await request.get('/api/v1/members/me/measurements?metric=steps', { headers: auth(token) })).json() as { items: unknown[] }
  expect(after.items).toHaveLength(0)
})
