import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { BottomNavigation, activeTabFor } from '@/components/navigation/BottomNavigation'
import { showsNav } from '@/components/layout/AppLayout'
import { SCREENS, EXTRA_SCREENS } from '@/app/router/screens'
import Login from '@/features/auth/pages/Login'
import MedicationCenter from '@/features/medication/pages/MedicationCenter'
import FamilyDashboard from '@/features/family/pages/FamilyDashboard'
import AppointmentManagement from '@/features/appointments/pages/AppointmentManagement'
import ProgramEnrollment from '@/features/prevention/pages/ProgramEnrollment'
import AccessibilitySettings from '@/features/settings/pages/AccessibilitySettings'

const wrap = (ui: ReactNode, path = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter>
  </QueryClientProvider>)

beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default', textScale: 'normal', simpleMode: false, voiceGuidance: false, highContrast: false }) })

describe('điều hướng', () => {
  it('thanh điều hướng có đúng 5 tab theo thiết kế', () => {
    wrap(<BottomNavigation />, '/home')
    expect(screen.getAllByRole('link')).toHaveLength(5)
    for (const n of ['Trang chủ', 'Sức khỏe', 'Gia đình', 'Chăm sóc', 'Cá nhân']) expect(screen.getByRole('link', { name: n })).toBeInTheDocument()
  })
  it('luồng toàn màn hình (SOS, đặt lịch, onboarding) ẩn thanh điều hướng; màn tab thì hiện', () => {
    expect(showsNav('/emergency/countdown')).toBe(false); expect(showsNav('/appointments/new/doc-nam')).toBe(false); expect(showsNav('/onboarding/role')).toBe(false)
    expect(showsNav('/home')).toBe(true); expect(showsNav('/medications')).toBe(true)
  })
  it('tab sáng đúng với registry cho mọi màn có tab (kể cả màn mở rộng và báo cáo)', () => {
    for (const x of [...SCREENS, ...EXTRA_SCREENS].filter((y) => y.tab)) {
      const concrete = x.path.replace(/:[^/]+/g, 'x1')
      expect(activeTabFor(concrete), x.path).toBe(x.tab)
    }
    expect(activeTabFor('/reports/personal')).toBe('profile'); expect(activeTabFor('/kitchen')).toBe('health'); expect(activeTabFor('/brain')).toBe('care')
  })
  it('registry có 75 màn hình, id không trùng, path không trùng', () => {
    expect(SCREENS.length).toBe(75); expect(new Set(SCREENS.map((s) => s.id)).size).toBe(75); expect(new Set(SCREENS.map((s) => s.path)).size).toBe(75)
  })
})

describe('đăng nhập', () => {
  it('hiện lỗi tiếng Việt khi mật khẩu quá ngắn', async () => {
    wrap(<Login />, '/login'); const u = userEvent.setup()
    await u.type(screen.getAllByRole('textbox')[0], '0903842119'); await u.type(document.querySelector('input[type=password]') as HTMLInputElement, '123')
    await u.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(await screen.findByText(/ít nhất 6|chưa đúng/i)).toBeInTheDocument()
  })
})

describe('thuốc', () => {
  it('chuyển sang Bố, đánh dấu uống liều tối và cập nhật số liều trong ngày', async () => {
    useUi.setState({ activeMemberId: 'father' }); wrap(<MedicationCenter />, '/medications'); const u = userEvent.setup()
    expect(await screen.findByText(/Đã uống 1 \/ 2 liều/)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Đánh dấu' }))
    expect(await screen.findByText(/Đã uống 2 \/ 2 liều/)).toBeInTheDocument()
  })
})

describe('gia đình & quyền', () => {
  it('thu hồi quyền vitals của Bố khiến dashboard ẩn số đo của Bố nhưng vẫn giữ Mẹ', async () => {
    const { unmount } = wrap(<FamilyDashboard />, '/family')
    expect((await screen.findAllByText(/mmHg/)).length).toBeGreaterThan(1)
    unmount()
    useMockDb.setState((s) => ({ permissions: s.permissions.map((p) => (p.memberId === 'father' ? { ...p, scopes: p.scopes.map((x) => (x.id === 'vitals' ? { ...x, granted: false } : x)) } : p)) }))
    wrap(<FamilyDashboard />, '/family')
    await waitFor(() => expect(screen.queryByText(/142\/88/)).not.toBeInTheDocument())
    expect(await screen.findAllByText(/mmHg/)).not.toHaveLength(0)
  })
})

describe('lịch khám', () => {
  it('hủy lịch cần xác nhận rồi chuyển lịch khỏi danh sách sắp tới', async () => {
    wrap(<AppointmentManagement />, '/appointments'); const u = userEvent.setup()
    expect(await screen.findByText(/Sắp tới \(2\)/)).toBeInTheDocument()
    await u.click(screen.getAllByRole('button', { name: 'Hủy lịch' })[0])
    const dlg = await screen.findByRole('dialog'); expect(dlg).toHaveTextContent('Hủy lịch khám?')
    await u.click(within(dlg).getByRole('button', { name: 'Hủy lịch' }))
    await waitFor(() => expect(screen.getByText(/Sắp tới \(1\)/)).toBeInTheDocument())
  })
})

describe('đồng thuận chương trình', () => {
  it('không đăng ký được nếu chưa đồng ý chia sẻ dữ liệu', async () => {
    wrap(<ProgramEnrollment />, '/prevention/enroll'); const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }))
    expect(await screen.findByText(/Cần đồng ý chia sẻ dữ liệu/)).toBeInTheDocument()
    expect(useMockDb.getState().program.enrolled).toBe(false)
  })
})

describe('trợ năng', () => {
  it('chọn cỡ chữ Lớn và bật tương phản cập nhật store', async () => {
    wrap(<AccessibilitySettings />, '/settings/accessibility'); const u = userEvent.setup()
    await u.click(screen.getByRole('radio', { name: 'Lớn' })); await u.click(screen.getByRole('switch', { name: 'Tăng độ tương phản' }))
    expect(useUi.getState().textScale).toBe('large'); expect(useUi.getState().highContrast).toBe(true)
  })
})
