import { expect, test } from '@playwright/test'
import { auth, makeRemindersDue, pageToken, registerViaUi, resetRateLimits, settled } from './helpers'

/** Phase 36 — real frontend → real backend → real worker: lifestyle goals (progress derived from entries) and in-app lifestyle reminders. Synthetic user only. */
test.beforeEach(async () => { await resetRateLimits() })

test('Mục tiêu lối sống: đặt mục tiêu → chưa ghi ≠ 0 → ghi nhận → tiến độ → xóa ghi nhận → quay về "chưa ghi" → đánh dấu đã đạt; không số đo trùng', async ({ page, request }) => {
  test.setTimeout(120_000)
  await registerViaUi(page)
  await page.goto('/lifestyle/activity/log'); await settled(page)
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await expect(page.getByLabel('Số bước')).toBeVisible() // the consent is recorded before we leave
  await page.goto('/lifestyle/activity'); await settled(page)
  await expect(page.getByText('Bạn chưa đặt mục tiêu nào cho trụ cột này.')).toBeVisible()
  await expect(page.getByText(/PUSO không đề xuất con số/)).toBeVisible()
  await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
  await expect(page.getByText('Nhập một số lớn hơn 0')).toBeVisible() // nothing is sent for an invalid level
  await page.getByLabel(/Mức bạn chọn/).fill('5000')
  await page.getByRole('button', { name: 'Đặt mục tiêu' }).click()
  const goal = page.getByTestId('lifestyle-goal')
  await expect(goal).toContainText('Tổng số bước — ít nhất 5.000 bước mỗi ngày')
  await expect(goal.getByTestId('goal-progress')).toContainText('chưa ghi nhận gì') // missing is not "0/5.000" and not "unmet"
  await expect(goal).not.toContainText(/0\/5\.000|chưa đạt|điểm|nguy cơ/i)

  // log steps: the progress comes from the entry, not from a second write
  await page.goto('/lifestyle/activity/log'); await settled(page)
  await page.getByLabel('Số bước').fill('4200'); await page.getByLabel('Số phút vận động').fill('30'); await page.getByRole('radio', { name: 'Đi bộ' }).click()
  await page.getByRole('button', { name: 'Lưu ghi nhận' }).click()
  await expect(page).toHaveURL(/\/lifestyle\/activity$/)
  await expect(page.getByTestId('goal-progress')).toContainText('Đang theo dõi: 4.200/5.000 bước')
  const token = await pageToken(page)
  const g = await (await request.get('/api/v1/members/me/lifestyle/goals?pillar=activity', { headers: auth(token) })).json() as { items: { progress: { value: number | null; state: string }; status: string }[] }
  expect(g.items[0]?.progress).toMatchObject({ value: 4200, state: 'in_progress' })
  const m = await (await request.get('/api/v1/members/me/measurements?metric=steps', { headers: auth(token) })).json() as { items: unknown[] }
  expect(m.items).toHaveLength(1) // the goal added no measurement

  // deleting the entry changes the progress at once
  await page.getByRole('button', { name: 'Xóa ghi nhận này' }).first().click()
  await expect(page.getByTestId('lifestyle-entry')).toHaveCount(0)
  await expect(page.getByTestId('goal-progress')).toContainText('chưa ghi nhận gì')
  await page.reload(); await settled(page)
  await expect(page.getByTestId('goal-progress')).toContainText('chưa ghi nhận gì')

  // achieved is the person's own mark, never inferred
  await page.getByRole('button', { name: 'Tôi đánh dấu đã đạt' }).click()
  await expect(page.getByTestId('goal-progress')).toContainText('Bạn đã đánh dấu đã đạt')
  await page.getByRole('button', { name: 'Lưu trữ' }).first().click()
  await expect(page.getByTestId('lifestyle-goal')).toHaveCount(0)
})

test('Nhắc nhở lối sống: đặt → hiện trong danh sách → worker thật phát ĐÚNG MỘT thông báo trong ứng dụng (trụ cột riêng tư không bị gọi tên) → tắt → xóa', async ({ page, request }) => {
  test.setTimeout(240_000)
  await registerViaUi(page)
  await page.goto('/lifestyle/activity/log'); await settled(page)
  await page.getByRole('button', { name: 'Đồng ý và tiếp tục' }).click()
  await expect(page.getByLabel('Số bước')).toBeVisible() // the consent is recorded before we leave
  const token = await pageToken(page)
  const userId = (await (await request.get('/api/v1/me', { headers: auth(token) })).json() as { id: string }).id

  await page.goto('/lifestyle/reminders'); await settled(page)
  await expect(page.getByText('Chỉ là lời nhắc trong ứng dụng')).toBeVisible()
  await expect(page.getByText('Chưa có nhắc nhở')).toBeVisible()
  await page.getByLabel('Trụ cột').selectOption({ label: 'Quản lý căng thẳng' })
  await page.getByLabel('Giờ nhắc').fill('21:30')
  await page.getByRole('button', { name: 'Đặt nhắc nhở' }).click()
  const row = page.getByTestId('lifestyle-reminder')
  await expect(row).toContainText('Quản lý căng thẳng • 21:30'); await expect(row).toContainText('Mỗi ngày'); await expect(row).toContainText('Riêng tư')
  const list = await (await request.get('/api/v1/lifestyle/reminders', { headers: auth(token) })).json() as { items: { enabled: boolean; nextDueAt: string }[] }
  expect(list.items).toHaveLength(1); expect(new Date(list.items[0]!.nextDueAt).getTime()).toBeGreaterThan(Date.now())

  // the real worker fires it (the schedule is made due; the worker's 60 s scheduler picks it up)
  await makeRemindersDue(userId)
  type N = { type: string; title: string; body: string; linkPath?: string }
  await expect.poll(async () => ((await (await request.get('/api/v1/notifications', { headers: auth(token) })).json()) as { items: N[] }).items.filter((n) => n.type === 'lifestyle.reminder').length, { timeout: 150_000, intervals: [3000] }).toBe(1)
  const items = ((await (await request.get('/api/v1/notifications', { headers: auth(token) })).json()) as { items: N[] }).items.filter((n) => n.type === 'lifestyle.reminder')
  expect(JSON.stringify(items)).not.toMatch(/căng thẳng|stress|tâm trạng/i) // a sensitive pillar is never named
  expect(items[0]?.body).toContain('chỉ là lời nhắc trong ứng dụng')
  await page.goto('/notifications'); await settled(page)
  await expect(page.getByText('Nhắc ghi nhận lối sống').first()).toBeVisible()
  // the schedule advanced: the reminder is not due again and nothing else fires
  const after = await (await request.get('/api/v1/lifestyle/reminders', { headers: auth(token) })).json() as { items: { nextDueAt: string }[] }
  expect(new Date(after.items[0]!.nextDueAt).getTime()).toBeGreaterThan(Date.now())

  await page.goto('/lifestyle/reminders'); await settled(page)
  await page.getByRole('button', { name: /^Tắt nhắc/ }).click()
  await expect(page.getByTestId('lifestyle-reminder')).toContainText('Đang tắt')
  await page.getByRole('button', { name: /^Xóa nhắc/ }).click()
  await expect(page.getByTestId('lifestyle-reminder')).toHaveCount(0)
  const gone = await (await request.get('/api/v1/lifestyle/reminders', { headers: auth(token) })).json() as { items: unknown[] }
  expect(gone.items).toHaveLength(0)
})
