import { expect, test } from '@playwright/test'
import { auth, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 33 — real frontend → real backend: self-reported nutrition (meals + daily habit). Synthetic user only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Dinh dưỡng: đồng thuận → ghi bữa ăn và thói quen → tổng hợp đếm → sửa → còn sau tải lại → xóa; không tạo số đo', async ({ page, request }) => {
  await registerViaUi(page)
  await page.goto('/lifestyle'); await settled(page)
  await expect(page.getByTestId('pillar-nutrition')).toContainText('Chưa có ghi nhận trong 7 ngày') // missing, not "0"

  await page.goto('/lifestyle/nutrition/log'); await settled(page)
  await expect(page.getByTestId('lifestyle-consent')).toBeVisible() // nothing is written before consent
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page.getByText('Chọn loại bữa.')).toBeVisible() // validation before any request
  await page.getByRole('radio', { name: 'Bữa trưa' }).click()
  await page.getByLabel(/Mô tả/).fill('Cơm gà rau luộc')
  await page.getByRole('checkbox', { name: 'Rau' }).click()
  await page.getByRole('radio', { name: 'Như thường lệ' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/nutrition$/)
  await expect(page.getByTestId('lifestyle-summary')).toContainText('Số bữa đã ghi')
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(1)

  // daily habit: blank stays "not reported", 0 is an explicit "none"
  await page.goto('/lifestyle/nutrition/log?mode=habit'); await settled(page)
  await page.getByLabel('Số lần ăn rau').fill('3'); await page.getByLabel('Số lần ăn trái cây').fill('0')
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/nutrition$/)
  const habit = page.getByTestId('habit-summary')
  await expect(habit).toContainText('Số lần ăn rau: 3 lần trong 1 ngày có khai')
  await expect(habit).toContainText('Số lần ăn trái cây: 0 lần trong 1 ngày có khai (1 ngày khai 0)')
  await expect(habit).toContainText('Số lần uống đồ có đường: chưa khai')

  // edit a meal
  await page.getByRole('link', { name: 'Sửa ghi nhận này' }).last().click(); await settled(page)
  await page.getByLabel(/Mô tả/).fill('Cơm gà')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/nutrition$/)
  await expect(page.getByTestId('lifestyle-entry').filter({ hasText: 'Cơm gà' })).toHaveCount(1)

  // persisted by the server, no calories anywhere, and no health measurement was created
  await page.reload(); await settled(page)
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(2)
  await expect(page.locator('main')).not.toContainText(/kcal|calo/i)
  const token = await pageToken(page)
  const entries = await (await request.get('/api/v1/members/me/lifestyle/entries?pillar=nutrition', { headers: auth(token) })).json() as { items: { kind: string; source: string; description: string | null; vegetableTimes: number | null; fruitTimes: number | null; sugaryDrinkTimes: number | null }[] }
  expect(entries.items.every((e) => e.source === 'self_report')).toBe(true)
  const h = entries.items.find((e) => e.kind === 'diet_habit')
  expect(h).toMatchObject({ vegetableTimes: 3, fruitTimes: 0, sugaryDrinkTimes: null })
  for (const metric of ['steps', 'active_minutes', 'sleep_duration']) {
    const m = await (await request.get(`/api/v1/members/me/measurements?metric=${metric}`, { headers: auth(token) })).json() as { items: unknown[] }
    expect(m.items).toHaveLength(0)
  }

  // delete both
  for (const left of [1, 0]) { await page.getByRole('button', { name: 'Xóa ghi nhận này' }).first().click(); await expect(page.getByTestId('lifestyle-entry')).toHaveCount(left) }
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
})
