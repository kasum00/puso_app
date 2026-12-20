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
import LifestyleReport from '@/features/lifestyle/pages/LifestyleReport'
import LifestyleDashboard from '@/features/lifestyle/pages/LifestyleDashboard'
import { figureLines } from '@/features/lifestyle/shared'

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

  it('Phase 37 — báo cáo lối sống của mình: đủ 6 trụ cột, "chưa có ghi nhận" (không 0), không điểm/khuyến nghị; có chia sẻ liên kết với lời nói rõ trụ cột riêng tư không có trong liên kết', async () => {
    wrap(<LifestyleReport />, '/lifestyle/report', '/lifestyle/report')
    for (const p of ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social']) expect(await screen.findByTestId(`report-pillar-${p}`)).toHaveTextContent('Chưa có ghi nhận trong kỳ này.')
    expect(screen.getByText(/ngày chưa ghi không được tính là 0/)).toBeInTheDocument()
    expect(screen.getByTestId('report-period').textContent).toMatch(/→/)
    expect(document.body.textContent).not.toMatch(/điểm số cao|nguy cơ cao|khuyến nghị bạn/)
    expect(screen.getByText(/không bao giờ có trong liên kết/)).toBeInTheDocument()
  })

  it('Phase 37 — báo cáo lối sống của người thân chưa chia sẻ: nói "Chưa được chia sẻ", không có số liệu và không có nút tạo liên kết', async () => {
    wrap(<LifestyleReport />, '/lifestyle/report?member=father', '/lifestyle/report')
    expect(await screen.findByText('Chưa được chia sẻ')).toBeInTheDocument()
    expect(screen.queryByTestId('report-pillar-stress')).toBeNull()
    expect(screen.queryByRole('button', { name: /Tạo liên kết/ })).toBeNull()
  })

  it('Phase 37 — dashboard: có lối vào báo cáo; mục tiêu chỉ hiện số đếm, "đã đạt" do người dùng tự đánh dấu và tách riêng khỏi tiến độ tính toán', async () => {
    await services.lifestyle.grantConsent()
    const g = await services.lifestyle.addGoal({ pillar: 'activity', measure: 'steps_total', direction: 'at_least', target: 100, period: 'day' })
    await services.lifestyle.updateGoal(g.id, { status: 'achieved' })
    wrap(<LifestyleDashboard />, '/lifestyle')
    expect(await screen.findByRole('link', { name: 'Báo cáo lối sống' })).toBeInTheDocument()
    const box = await screen.findByTestId('goal-summary')
    expect(box).toHaveTextContent(/mục tiêu bạn đã tự đánh dấu đã đạt/)
    expect(box.textContent).not.toMatch(/điểm|%|tổng thể/)
  })

  it('Phase 37 — figureLines chỉ in số người dùng đã khai; giá trị thiếu không thành 0', () => {
    expect(figureLines('activity', { activity: { totalSteps: 4200, totalActiveMinutes: null, workouts: 1 } })).toEqual(['Tổng số bước: 4.200', 'Số lần tập đã ghi: 1'])
    expect(figureLines('substances', { substances: { entries: 1, bySubstance: { tobacco: { daysReported: 1, total: 0, daysNone: 1 } } } })).toContain('Thuốc lá (số bạn tự nhập): 0 trong 1 ngày có khai')
    expect(figureLines('sleep', undefined)).toEqual([])
  })
})
