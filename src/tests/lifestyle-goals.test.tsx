import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { services } from '@/services'
import { GOAL_MEASURES } from '@/features/lifestyle/shared'
import LifestyleReminders from '@/features/lifestyle/pages/LifestyleReminders'
import PillarDetail from '@/features/lifestyle/pages/PillarDetail'

const wrap = (ui: ReactNode, path: string, pattern = '*') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={ui} /></Routes></MemoryRouter>
  </QueryClientProvider>)
beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never) })

describe('Mục tiêu và nhắc nhở lối sống (Phase 36)', () => {
  it('danh mục mục tiêu: đủ 6 trụ cột; chỉ đại lượng giới hạn mới có "nhiều nhất"; không mức đề xuất', () => {
    expect(Object.keys(GOAL_MEASURES).sort()).toEqual(['activity', 'nutrition', 'sleep', 'social', 'stress', 'substances'])
    expect(Object.values(GOAL_MEASURES).flat().filter((m) => m.limit).map((m) => m.id).sort()).toEqual(['substance_alcohol', 'substance_passive_smoke', 'substance_tobacco', 'substance_vaping', 'sugary_drink_times'])
  })

  it('chi tiết trụ cột: chưa có mục tiêu; đặt được mục tiêu và tiến độ "chưa ghi" không phải 0', async () => {
    const user = userEvent.setup()
    wrap(<PillarDetail />, '/lifestyle/activity', '/lifestyle/:pillar')
    expect(await screen.findByText('Bạn chưa đặt mục tiêu nào cho trụ cột này.')).toBeInTheDocument()
    expect(screen.getByText(/PUSO không đề xuất con số/)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Mức bạn chọn/), '5000')
    await user.click(screen.getByRole('button', { name: 'Đặt mục tiêu' }))
    const row = await screen.findByTestId('lifestyle-goal')
    expect(row).toHaveTextContent('Tổng số bước — ít nhất 5.000 bước mỗi ngày')
    expect(within(row).getByTestId('goal-progress')).toHaveTextContent('chưa ghi nhận gì')
    expect(row.textContent).not.toMatch(/0\/5\.000|chưa đạt|thất bại|điểm|nguy cơ/i)
    await user.click(within(row).getByRole('button', { name: 'Tôi đánh dấu đã đạt' }))
    await waitFor(() => expect(screen.getByTestId('goal-progress')).toHaveTextContent('Bạn đã đánh dấu đã đạt'))
  })

  it('nhập mức không hợp lệ không gửi; giới hạn "nhiều nhất" chỉ hiện cho đại lượng giới hạn', async () => {
    const user = userEvent.setup()
    wrap(<PillarDetail />, '/lifestyle/substances', '/lifestyle/:pillar')
    await user.click(await screen.findByRole('button', { name: 'Đặt mục tiêu' }))
    expect(await screen.findByText('Nhập một số lớn hơn 0')).toBeInTheDocument()
    expect(screen.getByLabelText('Kiểu mục tiêu')).toBeInTheDocument()
    expect(await services.lifestyle.listGoals('self', 'substances')).toHaveLength(0)
  })

  it('L6 nhắc nhở: nói rõ chỉ trong ứng dụng; thêm, tắt, xóa; không có số điện thoại/SMS', async () => {
    const user = userEvent.setup()
    wrap(<LifestyleReminders />, '/lifestyle/reminders')
    expect(await screen.findByText('Chỉ là lời nhắc trong ứng dụng')).toBeInTheDocument()
    expect(screen.getByText(/không gửi SMS hay thông báo đẩy/)).toBeInTheDocument()
    expect(await screen.findByText('Chưa có nhắc nhở')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Đặt nhắc nhở' }))
    const row = await screen.findByTestId('lifestyle-reminder')
    expect(row).toHaveTextContent('Dinh dưỡng • 08:00'); expect(row).toHaveTextContent('Mỗi ngày')
    await user.click(within(row).getByRole('button', { name: /^Tắt nhắc/ }))
    await waitFor(() => expect(screen.getByTestId('lifestyle-reminder')).toHaveTextContent('Đang tắt'))
    await user.click(screen.getByRole('button', { name: /^Xóa nhắc/ }))
    await waitFor(() => expect(screen.queryByTestId('lifestyle-reminder')).toBeNull())
  })

  it('không chọn ngày nào thì không thể đặt nhắc nhở', async () => {
    const user = userEvent.setup()
    wrap(<LifestyleReminders />, '/lifestyle/reminders')
    await screen.findByTestId('reminder-form')
    for (const d of ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']) await user.click(screen.getByRole('checkbox', { name: d }))
    expect(screen.getByRole('button', { name: 'Đặt nhắc nhở' })).toBeDisabled()
    expect(await services.lifestyle.listReminders()).toHaveLength(0)
  })
})
