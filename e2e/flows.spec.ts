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

test('nhập tay: lỗi khi sai, lưu đúng → xuất hiện trong lịch sử với nguồn "Người dùng nhập", sửa và xóa', async ({ page }) => {
  await login(page); await page.goto('/health/manual?type=weight')
  await page.getByLabel('Cân nặng (kg)').fill('500'); await page.getByRole('button', { name: 'Lưu số đo' }).click()
  await expect(page.getByText(/Cân nặng cần trong khoảng/)).toBeVisible()
  await page.getByLabel('Cân nặng (kg)').fill('53,2'); await page.getByRole('button', { name: 'Lưu số đo' }).click()
  const row = page.getByRole('listitem').filter({ hasText: '53,2' }); await expect(row).toContainText('Người dùng nhập')
  await row.getByRole('button', { name: /Sửa số đo/ }).click(); await page.getByLabel('Cân nặng (kg)').fill('53,0'); await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: '53 ' }).first()).toContainText('đã sửa')
  await page.getByRole('listitem').filter({ hasText: 'đã sửa' }).getByRole('button', { name: /Xóa số đo/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Xóa' }).click()
  await expect(page.getByText('đã sửa')).toHaveCount(0)
  await page.goto('/health'); await expect(page.getByText('52,4 kg')).toBeVisible() // số đo seed vẫn còn
})

test('thu hồi quyền khi đang xem: chỉ số Bố biến mất, URL trực tiếp bị chặn, cấp lại thì hiện lại', async ({ page }) => {
  await login(page); await page.goto('/family/father')
  await expect(page.getByText('Chỉ số được chia sẻ')).toBeVisible(); await expect(page.getByText('Huyết áp').first()).toBeVisible()
  await page.goto('/family/father/permissions')
  await page.getByRole('switch', { name: 'Chỉ số sinh tồn hàng ngày' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Tắt quyền' }).click()
  await expect(page.getByRole('switch', { name: 'Chỉ số sinh tồn hàng ngày' })).toHaveAttribute('aria-checked', 'false')
  await page.goBack(); await expect(page.getByTestId('permission-denied').first()).toBeVisible()
  // mở trực tiếp màn chỉ số khi đang chọn Bố
  await page.goto('/medications'); await page.getByRole('tab', { name: 'Bố' }).click()
  await page.goto('/health/vitals/bloodPressure'); await expect(page.getByTestId('permission-denied')).toBeVisible()
  await expect(page.getByText(/mmHg/)).toHaveCount(0)
  await page.reload(); await expect(page.getByTestId('permission-denied')).toBeVisible() // tải lại vẫn bị chặn
  await page.goto('/family/father/permissions'); await page.getByRole('switch', { name: 'Chỉ số sinh tồn hàng ngày' }).click()
  await page.goto('/family/father'); await expect(page.getByText('Huyết áp').first()).toBeVisible()
})

test('cỡ chữ "Rất lớn" áp dụng toàn ứng dụng, giữ sau khi tải lại, không tràn ngang', async ({ page }) => {
  await login(page); await page.goto('/settings/accessibility')
  const before = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
  await page.getByRole('radio', { name: 'Rất lớn' }).click()
  await expect.poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(before * 1.25)
  await page.reload(); await expect(page.getByRole('radio', { name: 'Rất lớn' })).toHaveAttribute('aria-checked', 'true')
  for (const r of ['/home', '/health', '/family/father', '/health/manual']) {
    await page.goto(r); await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), r).toBe(true)
  }
})

test('tải lại và back/forward giữ phiên và đúng màn hình', async ({ page }) => {
  await login(page); await page.goto('/health'); await page.goto('/alerts'); await page.goto('/alerts/al-bp-father')
  await page.reload(); await expect(page.getByText('Huyết áp có xu hướng tăng').first()).toBeVisible()
  await page.goBack(); await expect(page).toHaveURL(/\/alerts$/); await page.goBack(); await expect(page).toHaveURL(/\/health$/)
  await page.goForward(); await expect(page).toHaveURL(/\/alerts$/)
})

test('đăng xuất xóa dữ liệu đã tải: vào lại URL cũ bị chuyển về màn chào', async ({ page }) => {
  await login(page); await page.goto('/family/father'); await expect(page.getByText('Huyết áp').first()).toBeVisible()
  await page.goto('/profile'); await page.getByRole('button', { name: 'Đăng xuất' }).click(); await expect(page).toHaveURL(/\/welcome$/)
  await page.goto('/family/father'); await expect(page).toHaveURL(/\/welcome$/)
})
