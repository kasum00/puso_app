import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel(/Số điện thoại|Email/i).fill('0903842119'); await page.locator('input[type=password]').fill('abcdef')
  await page.getByRole('button', { name: 'Đăng nhập' }).click(); await expect(page).toHaveURL(/\/home$/)
}

test('chưa đăng nhập bị chuyển về màn chào', async ({ page }) => { await page.goto('/home'); await expect(page).toHaveURL(/\/welcome$/) })

test('đăng nhập và thấy 5 tab điều hướng', async ({ page }) => {
  await login(page)
  for (const n of ['Trang chủ', 'Sức khỏe', 'Gia đình', 'Chăm sóc', 'Cá nhân']) await expect(page.getByRole('navigation').getByRole('link', { name: n })).toBeVisible()
})

test('đặt lịch khám: bác sĩ → ngày giờ → xác nhận → xuất hiện trong quản lý lịch', async ({ page }) => {
  await login(page); await page.goto('/care/doctors/doc-nam')
  await page.getByRole('button', { name: 'Chọn ngày và giờ khám' }).click()
  await page.getByRole('option', { name: /08\/12/ }).click(); await page.getByRole('option', { name: '10:00' }).click()
  await page.getByRole('button', { name: 'Tiếp tục xác nhận' }).click()
  await expect(page.getByText('Xác nhận lịch khám').first()).toBeVisible()
  await page.getByRole('button', { name: 'Xác nhận đặt lịch' }).click()
  await expect(page).toHaveURL(/\/appointments$/); await expect(page.getByText(/Sắp tới \(3\)/)).toBeVisible()
})

test('SOS: xác nhận → đếm ngược → hủy, không kích hoạt', async ({ page }) => {
  await login(page); await page.goto('/emergency')
  await expect(page.getByText(/mô phỏng/i).first()).toBeVisible()
  await page.getByRole('button', { name: 'Kích hoạt bằng nút xác nhận' }).click()
  await page.getByRole('dialog').getByRole('button').first().click()
  await expect(page).toHaveURL(/\/emergency\/countdown$/)
  await page.getByRole('button', { name: 'Hủy khẩn cấp' }).click()
  await expect(page).not.toHaveURL(/tracking/)
})

test('thuốc của Bố: đánh dấu liều tối', async ({ page }) => {
  await login(page); await page.goto('/medications'); await page.getByRole('tab', { name: 'Bố' }).click()
  await expect(page.getByText(/Đã uống 1 \/ 2 liều/)).toBeVisible()
  await page.getByRole('button', { name: 'Đánh dấu' }).click(); await expect(page.getByText(/Đã uống 2 \/ 2 liều/)).toBeVisible()
})

test('không tràn ngang trên các màn chính ở 390px', async ({ page }) => {
  await login(page)
  for (const r of ['/home', '/health', '/family', '/care', '/profile', '/medications', '/appointments', '/records', '/settings/privacy']) {
    await page.goto(r); await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), r).toBe(true)
  }
})
