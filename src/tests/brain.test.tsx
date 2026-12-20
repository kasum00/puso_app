/** Phase 43 — PUSO Brain: người dùng chỉ thấy trạng thái và kết quả bác sĩ ký; gợi ý AI chỉ ở màn bác sĩ đọc, luôn kèm cảnh báo. Chế độ mock. */
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { resetImagingMock } from '@/services/mocks/imaging'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { EXTRA_SCREENS, SCREENS } from '@/app/router/screens'
import { findLoader } from '@/app/router'
import BrainStudy from '@/features/brain/pages/BrainStudy'
import ReaderWorklist from '@/features/brain/pages/ReaderWorklist'
import ReaderStudy from '@/features/brain/pages/ReaderStudy'

const wrap = (ui: ReactNode, path: string, pattern: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={ui} /></Routes></MemoryRouter>
  </QueryClientProvider>)
beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); resetImagingMock(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never) })

describe('Đăng ký màn hình', () => {
  it('4 màn B1–B4 ngoài 75 màn Stitch, đều có trang', () => {
    expect(SCREENS).toHaveLength(75)
    const b = EXTRA_SCREENS.filter((s) => s.module === 'brain')
    expect(b.map((s) => s.id)).toEqual(['B1', 'B2', 'B3', 'B4'])
    for (const s of b) expect(findLoader(s.module, s.file)).toBeTypeOf('function')
  })
})

describe('Luồng người dùng → bác sĩ', () => {
  it('cần chia sẻ trước khi xin gợi ý AI; người dùng không thấy điểm AI', async () => {
    const s = await services.imaging.create('rec-mri-demo')
    await expect(services.imaging.requestAnalysis(s.id)).rejects.toThrow()
    await services.imaging.grantConsent('provider_sharing'); await services.imaging.grantConsent('imaging_ai')
    await services.imaging.share(s.id, 'prov-mock-1')
    await services.imaging.requestAnalysis(s.id)
    wrap(<BrainStudy />, `/brain/${s.id}`, '/brain/:studyId')
    expect(await screen.findByTestId('run-status')).toHaveTextContent('Đã có gợi ý cho bác sĩ đọc')
    expect(screen.queryByText(/Điểm mô hình/)).toBeNull()
    expect(screen.getByText(/Chưa có kết quả/)).toBeInTheDocument()
  })

  it('bác sĩ thấy ca trong danh sách, thấy gợi ý kèm cảnh báo, ký kết quả và người dùng đọc được', async () => {
    const s = await services.imaging.create('rec-mri-demo')
    await services.imaging.grantConsent('provider_sharing'); await services.imaging.grantConsent('imaging_ai')
    await services.imaging.share(s.id, 'prov-mock-1'); await services.imaging.requestAnalysis(s.id)

    const w = wrap(<ReaderWorklist />, '/brain/reader', '/brain/reader')
    expect(await screen.findAllByTestId('worklist-item')).toHaveLength(1)
    w.unmount()

    wrap(<ReaderStudy />, `/brain/reader/${s.id}`, '/brain/reader/:studyId')
    const hint = await screen.findByTestId('ai-hint')
    expect(hint).toHaveTextContent('Điểm mô hình')
    expect(hint).toHaveTextContent('không phải chẩn đoán')
    const u = userEvent.setup()
    const sign = screen.getByRole('button', { name: 'Ký kết quả' })
    expect(sign).toBeDisabled()
    await u.selectOptions(screen.getByLabelText('Nhận định'), 'no_lesion_seen')
    await u.selectOptions(screen.getByLabelText('So với gợi ý AI'), 'agree')
    await u.type(screen.getByLabelText(/Mô tả và kết luận/), 'Không thấy tổn thương khu trú trên FLAIR.')
    expect(sign).toBeEnabled()
    await u.click(sign)
    await waitFor(() => expect(screen.getAllByTestId('signed-review')).toHaveLength(1))

    const mine = await services.imaging.get(s.id)
    expect(mine.reviews).toHaveLength(1)
    expect(mine.reviews[0]).not.toHaveProperty('aiAgreement')
  })
})
