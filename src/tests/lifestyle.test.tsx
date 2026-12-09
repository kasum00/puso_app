import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { PRESETS, SCOPES } from '@/services/access/policy'
import { EXTRA_SCREENS, SCREENS } from '@/app/router/screens'
import LifestyleDashboard from '@/features/lifestyle/pages/LifestyleDashboard'
import LifestyleLog from '@/features/lifestyle/pages/LifestyleLog'
import PillarDetail from '@/features/lifestyle/pages/PillarDetail'

const wrap = (ui: ReactNode, path: string, pattern = '*') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={ui} /></Routes></MemoryRouter>
  </QueryClientProvider>)
beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never) })

describe('Lối sống (Phase 32) — tự khai, không điểm', () => {
  it('scope `lifestyle` và `lifestyle_sensitive` tồn tại nhưng KHÔNG nằm trong mức nào, kể cả "Toàn bộ"', () => {
    expect(SCOPES.some((s) => s.id === 'lifestyle')).toBe(true); expect(SCOPES.some((s) => s.id === 'lifestyle_sensitive')).toBe(true)
    for (const p of PRESETS) { expect(p.scopes).not.toContain('lifestyle'); expect(p.scopes).not.toContain('lifestyle_sensitive') }
  })

  it('màn bổ sung không làm đổi registry 75 màn', () => {
    expect(SCREENS).toHaveLength(75)
    expect(EXTRA_SCREENS.map((s) => s.id)).toEqual(['L1', 'L2', 'L3'])
    expect(EXTRA_SCREENS.every((s) => !SCREENS.some((x) => x.path === s.path))).toBe(true)
  })

  it('dashboard: 6 trụ cột, 1 trụ cột chưa phát hành nói "Chưa khả dụng", không điểm/nhận định', async () => {
    wrap(<LifestyleDashboard />, '/lifestyle')
    for (const n of ['Dinh dưỡng', 'Vận động', 'Giấc ngủ', 'Quản lý căng thẳng', 'Tránh chất có hại', 'Kết nối xã hội']) expect(await screen.findByText(n)).toBeInTheDocument()
    expect(screen.getAllByText(/Chưa khả dụng/)).toHaveLength(1)
    expect(screen.getAllByText(/Chưa có ghi nhận trong 7 ngày/)).toHaveLength(5) // 5 trụ cột đã phát hành, chưa ghi: không có số 0 bịa
    for (const id of ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social']) expect(screen.getByTestId(`pillar-${id}`).textContent).not.toMatch(/điểm|nguy cơ|\bTốt\b|\bỔn định\b|\d+\/100/i)
    expect(screen.getByText(/Dữ liệu do bạn tự ghi/)).toBeInTheDocument()
  })

  it('trụ cột chưa phát hành: chi tiết và form ghi nhận đều nói chưa khả dụng, không form', async () => {
    wrap(<PillarDetail />, '/lifestyle/social', '/lifestyle/:pillar')
    expect(await screen.findByText('Chưa khả dụng')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ghi nhận/ })).toBeNull()
  })

  it('ghi nhận vận động: kiểm tra đầu vào, lưu, rồi chi tiết hiện tổng hợp từ đúng những gì đã ghi', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/activity/log', '/lifestyle/:pillar/log')
    await u.click(await screen.findByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText('Nhập số bước hoặc số phút vận động.')).toBeInTheDocument()
    await u.type(screen.getByLabelText('Số bước'), '3000'); await u.type(screen.getByLabelText('Số phút vận động'), '25')
    await u.click(screen.getByRole('radio', { name: 'Đi bộ' }))
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    wrap(<PillarDetail />, '/lifestyle/activity', '/lifestyle/:pillar')
    expect(await screen.findByTestId('lifestyle-summary')).toHaveTextContent('3.000')
    expect(screen.getByTestId('lifestyle-summary')).toHaveTextContent('25 phút')
    expect(screen.getAllByTestId('lifestyle-entry')).toHaveLength(1)
    expect(screen.getByText(/Tự khai/)).toBeInTheDocument()
  })

  it('giấc ngủ: giờ dậy phải sau giờ ngủ; thời gian ngủ chỉ là phép trừ hai giờ người dùng nhập', async () => {
    const u = userEvent.setup()
    wrap(<LifestyleLog />, '/lifestyle/sleep/log', '/lifestyle/:pillar/log')
    const bed = await screen.findByLabelText('Giờ đi ngủ'); const wake = screen.getByLabelText('Giờ thức dậy')
    await u.type(bed, '2026-12-07T23:00'); await u.type(wake, '2026-12-07T22:00')
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText(/Giờ dậy phải sau giờ ngủ/)).toBeInTheDocument()
    await u.clear(wake); await u.type(wake, '2026-12-08T06:30')
    expect(await screen.findByText(/Thời gian ngủ theo giờ bạn nhập: 7 giờ 30 phút/)).toBeInTheDocument()
  })

  it('dinh dưỡng: bữa ăn cần loại bữa và nhóm/mô tả; lưu rồi chi tiết đếm đúng, không calo', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/nutrition/log', '/lifestyle/:pillar/log')
    await u.click(await screen.findByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText('Chọn loại bữa.')).toBeInTheDocument()
    expect(screen.getByText('Chọn nhóm thực phẩm hoặc mô tả bữa ăn.')).toBeInTheDocument()
    await u.click(screen.getByRole('radio', { name: 'Bữa trưa' }))
    await u.click(screen.getByRole('checkbox', { name: 'Rau' }))
    await u.click(screen.getByRole('radio', { name: 'Như thường lệ' }))
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    wrap(<PillarDetail />, '/lifestyle/nutrition', '/lifestyle/:pillar')
    const sum = await screen.findByTestId('lifestyle-summary')
    expect(sum).toHaveTextContent('Số bữa đã ghi'); expect(sum).toHaveTextContent('Bữa có: Rau')
    expect(sum.textContent).not.toMatch(/calo|kcal|\d+\/100/i)
    expect(await screen.findAllByTestId('lifestyle-entry')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Sửa ghi nhận này' })).toBeInTheDocument()
  })

  it('thói quen: để trống ≠ 0 — mục chưa khai hiện "chưa khai", mục nhập 0 hiện là khai 0', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/nutrition/log?mode=habit', '/lifestyle/:pillar/log')
    await u.click(await screen.findByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText('Nhập ít nhất một mục.')).toBeInTheDocument()
    await u.type(screen.getByLabelText('Số lần ăn rau'), '3'); await u.type(screen.getByLabelText('Số lần ăn trái cây'), '0')
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    wrap(<PillarDetail />, '/lifestyle/nutrition', '/lifestyle/:pillar')
    const h = await screen.findByTestId('habit-summary')
    expect(h).toHaveTextContent('Số lần ăn rau: 3 lần trong 1 ngày có khai')
    expect(h).toHaveTextContent('Số lần ăn trái cây: 0 lần trong 1 ngày có khai (1 ngày khai 0)')
    expect(h).toHaveTextContent('Số lần uống đồ có đường: chưa khai')
  })

  it('sửa bữa ăn qua ?edit= điền sẵn dữ liệu và lưu thay đổi', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/nutrition/log', '/lifestyle/:pillar/log')
    await u.click(await screen.findByRole('radio', { name: 'Bữa sáng' })); await u.type(screen.getByLabelText(/Mô tả/), 'Phở')
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' })); await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    const id = (await (await import('@/services')).services.lifestyle.listEntries('self', 'nutrition'))[0]?.id as string
    wrap(<LifestyleLog />, `/lifestyle/nutrition/log?edit=${id}`, '/lifestyle/:pillar/log')
    const d = await screen.findByLabelText(/Mô tả/)
    expect(d).toHaveValue('Phở')
    await u.clear(d); await u.type(d, 'Bún bò')
    await u.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await waitFor(async () => expect((await (await import('@/services')).services.lifestyle.listEntries('self', 'nutrition'))[0]?.description).toBe('Bún bò'))
  })

  it('căng thẳng: cần ít nhất một mục; thang 1–5 do bạn chọn; tóm tắt là trung bình và đếm, "chưa khai" khi chưa có, không nhận định', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/stress/log', '/lifestyle/:pillar/log')
    expect(await screen.findByTestId('sensitive-note')).toHaveTextContent('Lối sống nhạy cảm')
    await u.click(await screen.findByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText(/Chọn mức căng thẳng, tâm trạng/)).toBeInTheDocument()
    await u.click(within(screen.getByRole('radiogroup', { name: 'Mức căng thẳng' })).getByRole('radio', { name: '4' }))
    await u.click(screen.getByRole('checkbox', { name: 'Công việc' }))
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    wrap(<PillarDetail />, '/lifestyle/stress', '/lifestyle/:pillar')
    const sum = await screen.findByTestId('lifestyle-summary')
    expect(sum).toHaveTextContent('Mức căng thẳng (TB, thang 1–5)4 (1 lần khai)'); expect(sum).toHaveTextContent('Tâm trạng (TB, thang 1–5)chưa khai')
    expect(sum.textContent).not.toMatch(/nguy cơ|cao|thấp|nặng|nhẹ|\d+\/100/i)
    expect(screen.getByText(/Riêng tư — do bạn tự ghi/)).toBeInTheDocument()
  })

  it('chất có hại: 0 là "khai không có", chất chưa khai hiện "chưa khai"; số do bạn tự nhập, không quy đổi', async () => {
    const u = userEvent.setup()
    const form = wrap(<LifestyleLog />, '/lifestyle/substances/log', '/lifestyle/:pillar/log')
    await u.click(await screen.findByRole('button', { name: 'Lưu ghi nhận' }))
    expect(await screen.findByText('Chọn loại.')).toBeInTheDocument()
    await u.click(screen.getByRole('radio', { name: 'Rượu bia' })); await u.type(screen.getByLabelText(/Số lần \/ số đơn vị/), '0')
    await u.click(screen.getByRole('button', { name: 'Lưu ghi nhận' }))
    await waitFor(() => expect(useUi.getState().toast).toBeTruthy())
    form.unmount()
    wrap(<PillarDetail />, '/lifestyle/substances', '/lifestyle/:pillar')
    const h = await screen.findByTestId('substance-summary')
    expect(h).toHaveTextContent('Rượu bia: 0 (bạn tự nhập) trong 1 ngày có khai, 1 ngày khai 0'); expect(h).toHaveTextContent('Thuốc lá: chưa khai')
    expect(h.textContent).not.toMatch(/ly|chai|ml|gram|nguy cơ/i)
  })

  it('sửa ghi nhận căng thẳng qua ?edit= điền sẵn dữ liệu', async () => {
    const u = userEvent.setup(); const { services } = await import('@/services')
    const e = await services.lifestyle.addStress({ occurredAt: new Date().toISOString(), stressLevel: 3, triggers: ['family'] })
    wrap(<LifestyleLog />, `/lifestyle/stress/log?edit=${e.id}`, '/lifestyle/:pillar/log')
    const lvl = await screen.findByRole('radiogroup', { name: 'Mức căng thẳng' })
    expect(within(lvl).getByRole('radio', { name: '3', checked: true })).toBeInTheDocument()
    await u.click(within(lvl).getByRole('radio', { name: '5' })); await u.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await waitFor(async () => expect((await services.lifestyle.listEntries('self', 'stress'))[0]?.stressLevel).toBe(5))
  })
})
