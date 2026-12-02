/**
 * Smoke test cho TẤT CẢ route trong registry + các trường hợp URL sai/không có quyền.
 * Mỗi route: render trong router thật (createMemoryRouter + bảng route của ứng dụng), chờ nội dung tải xong,
 * kiểm tra không có lỗi runtime/console.error, không rơi vào màn "đang triển khai", có tiêu đề.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { routes } from '@/app/router'
import { SCREENS } from '@/app/router/screens'

const PARAMS: Record<string, string> = { alertId: 'al-bp-father', memberId: 'father', providerId: 'hosp-ydp', doctorId: 'doc-nam', appointmentId: 'apt-father-cardio', recordId: 'rec-lab-1018' }
const fill = (p: string) => p.replace(/:(\w+)/g, (_, k: string) => PARAMS[k])

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}
const settled = () => waitFor(() => {
  expect(document.querySelector('.skeleton')).toBeNull()
  expect(document.querySelector('#main')).not.toBeNull()
}, { timeout: 8000 })

let errors: string[] = []
beforeEach(() => {
  latencyMs.value = 0; useMockDb.getState().reset(); useMockDb.setState({ sessionUserId: 'u-minh-anh' })
  useUi.setState({ activeMemberId: 'self', demoState: 'default', textScale: 'normal', simpleMode: false, voiceGuidance: false })
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(a.map(String).join(' ').slice(0, 300)) })
  window.scrollTo = vi.fn() as never
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('mọi route trong registry render được', () => {
  it.each(SCREENS.map((s) => [s.id, s.name, s.path] as const))('%s %s (%s)', async (_id, _name, path) => {
    const router = mount(fill(path))
    await settled()
    expect(screen.queryByText('Màn hình đang được triển khai')).not.toBeInTheDocument()
    expect(screen.queryByText('Không tìm thấy trang')).not.toBeInTheDocument()
    expect(document.querySelector('h1, h2')).not.toBeNull()
    expect(router.state.errors).toBeNull()
    expect(errors.filter((e) => !/act\(|not wrapped in act/.test(e))).toEqual([])
  }, 15000)
})

describe('URL sai, tham số không hợp lệ, chưa đăng nhập', () => {
  it('route không tồn tại → trang "Không tìm thấy trang" có lối về trang chủ', async () => {
    mount('/khong-ton-tai'); expect((await screen.findAllByText('Không tìm thấy trang')).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/home')
  })
  it.each([
    ['/alerts/khong-co', /Không tìm thấy|không tồn tại/i],
    ['/records/khong-co', /Không tìm thấy|không tồn tại/i],
    ['/family/khong-co', /Không tìm thấy|không tồn tại|thành viên/i],
    ['/care/doctors/khong-co', /Không tìm thấy|không tồn tại/i],
    ['/appointments/khong-co/confirmation', /Không tìm thấy|không tồn tại/i],
    ['/health/manual?type=khong-hop-le', /Huyết áp/],
  ])('%s → thông báo rõ ràng, không lỗi runtime', async (url, text) => {
    const router = mount(url); await settled()
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0)
    expect(router.state.errors).toBeNull()
  })
  it('chưa đăng nhập: mở thẳng /family/father bị chuyển về /welcome', async () => {
    useMockDb.setState({ sessionUserId: null })
    const router = mount('/family/father')
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'))
  })
  it('URL trực tiếp tới hồ sơ người thân không được chia sẻ → màn không có quyền, không lộ nội dung', async () => {
    mount('/records/rec-rx-father'); expect(await screen.findByTestId('permission-denied')).toBeInTheDocument()
    expect(screen.queryByText(/Amlodipine 5mg, Atorvastatin/)).not.toBeInTheDocument()
  })
})
