/** Phase 39 — hồ sơ nguy cơ dài hạn (43 biến), onboarding rút gọn, duyệt kết quả đọc giấy tờ. Chạy ở chế độ mock. */
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { resetRiskProfileMock } from '@/services/mocks/riskprofile'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { EXTRA_SCREENS, SCREENS } from '@/app/router/screens'
import { RISK_INPUT_COUNT, RISK_VARS, toCanonical } from '@/features/riskprofile/catalog'
import RiskProfile from '@/features/riskprofile/pages/RiskProfile'
import RiskProfileGroup from '@/features/riskprofile/pages/RiskProfileGroup'
import DocumentReview from '@/features/riskprofile/pages/DocumentReview'
import HealthProfileSetup from '@/features/onboarding/pages/HealthProfileSetup'
import InitialConsent from '@/features/onboarding/pages/InitialConsent'

const wrap = (ui: ReactNode, path: string, pattern = '*') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={ui} /><Route path="/profile/risk-profile" element={<p>R1-đích</p>} /></Routes></MemoryRouter>
  </QueryClientProvider>)
beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); resetRiskProfileMock(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never) })

describe('Danh mục 43 biến', () => {
  it('bản sao ở app trùng từng chữ với danh mục của backend (một nguồn sự thật)', () => {
    const app = readFileSync('src/features/riskprofile/catalog.ts', 'utf8')
    expect(app.slice(app.indexOf('\n') + 1)).toBe(readFileSync('backend/src/modules/risk-profile/catalog.ts', 'utf8')) // dòng 1 của bản app là ghi chú bản sao
  })
  it('43 biến đánh số 1..43, 39 biến đầu vào, 4 nhãn không hỏi người dùng', () => {
    expect(RISK_VARS.map((v) => v.no)).toEqual(Array.from({ length: 43 }, (_, i) => i + 1))
    expect(RISK_INPUT_COUNT).toBe(39)
    expect(RISK_VARS.filter((v) => v.source === 'label').map((v) => v.no)).toEqual([40, 41, 42, 43])
  })
  it('đổi đơn vị: mg/dL → mmol/L chỉ lệch trong phạm vi làm tròn 1 chữ số thập phân', () => {
    for (const mg of [70, 99, 126, 200]) { const r = toCanonical('lab_glucose', mg, 'mg/dL'); expect(r.ok).toBe(true); if (r.ok) expect(Math.abs(r.value - mg / 18.016)).toBeLessThanOrEqual(0.05 + 1e-9) }
    expect(toCanonical('lab_glucose', 5, 'kg').ok).toBe(false)
  })
})

describe('Màn hình và luồng', () => {
  it('3 màn mới đăng ký ngoài 75 màn Stitch; R3 có kiểm soát quyền hồ sơ', () => {
    expect(SCREENS).toHaveLength(75)
    expect(EXTRA_SCREENS.filter((s) => s.module === 'riskprofile').map((s) => s.id)).toEqual(['R1', 'R2', 'R3'])
    expect(EXTRA_SCREENS.find((s) => s.id === 'R3')?.access).toMatchObject({ scope: 'records', owner: 'record', param: 'recordId' })
  })

  it('onboarding: hồ sơ cơ thể đi thẳng tới đồng thuận (bỏ bước tiền sử), tổng 5 bước', async () => {
    wrap(<InitialConsent />, '/onboarding/consent')
    expect(await screen.findByText('Bước 5/5')).toBeInTheDocument()
    expect(readFileSync('src/features/onboarding/pages/HealthProfileSetup.tsx', 'utf8')).toContain("nav('/onboarding/consent')")
    expect(readFileSync('src/features/onboarding/pages/InitialConsent.tsx', 'utf8')).toContain('back="/onboarding/profile"')
    wrap(<HealthProfileSetup />, '/onboarding/profile')
    expect(await screen.findByText('Bước 4/5')).toBeInTheDocument()
  })

  it('R1: hồ sơ trống nói rõ "chưa có", không số liệu bịa, không đánh giá tốt/xấu', async () => {
    wrap(<RiskProfile />, '/r1', '/r1')
    expect(await screen.findByText(/0\s*\/\s*39/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/điểm nguy cơ|\d+\s*%\s*nguy cơ|\b(Tốt|Xấu|Bình thường|Bất thường)\b/)
  })

  it('R2: "Không rõ" khác "chưa trả lời"; lưu số có đổi đơn vị; giá trị vô lý bị chặn', async () => {
    const u = userEvent.setup()
    const g = wrap(<RiskProfileGroup />, '/profile/risk-profile/history', '/profile/risk-profile/:group')
    const card = await screen.findByTestId('risk-var-hx_hypertension')
    await u.click(within(card).getByRole('button', { name: 'Không rõ' }))
    await u.click(screen.getByRole('button', { name: 'Lưu câu trả lời' }))
    expect(await screen.findByText('R1-đích')).toBeInTheDocument()
    g.unmount()
    const p = await services.riskProfile.get('self')
    expect(p.vars.find((v) => v.code === 'hx_hypertension')?.status).toBe('unknown')
    expect(p.vars.find((v) => v.code === 'hx_diabetes')?.status).toBe('missing')

    wrap(<RiskProfileGroup />, '/profile/risk-profile/labs_body', '/profile/risk-profile/:group')
    const glu = await screen.findByTestId('risk-var-lab_glucose')
    await u.type(within(glu).getByLabelText(/Giá trị/), '9999')
    await u.click(screen.getByRole('button', { name: 'Lưu câu trả lời' }))
    expect(await within(glu).findByText(/ngoài giới hạn/)).toBeInTheDocument()
    await u.clear(within(glu).getByLabelText(/Giá trị/)); await u.type(within(glu).getByLabelText(/Giá trị/), '99')
    await u.selectOptions(within(glu).getByLabelText('Đơn vị'), 'mg/dL')
    await u.click(screen.getByRole('button', { name: 'Lưu câu trả lời' }))
    expect(await screen.findByText('R1-đích')).toBeInTheDocument()
    const v = (await services.riskProfile.get('self')).vars.find((x) => x.code === 'lab_glucose')
    expect(v?.status).toBe('provided'); expect(v?.unit).toBe('mmol/L'); expect(Number(v?.value)).toBeCloseTo(5.5, 1)
  })

  it('R3: cần đồng thuận trước; đề xuất độ tin cậy thấp KHÔNG được chọn sẵn; sửa giá trị rồi lưu đúng giá trị đã sửa', async () => {
    const u = userEvent.setup()
    wrap(<DocumentReview />, '/records/rec-1/read', '/records/:recordId/read')
    const go = await screen.findByRole('button', { name: 'Tiếp tục' })
    expect(go).toBeDisabled()
    await u.click(screen.getByLabelText(/Đồng ý cho PUSO đọc giấy tờ/))
    await u.click(go)
    const hba1c = await screen.findByTestId('proposal-lab_hba1c')
    const ldl = screen.getByTestId('proposal-lab_ldl')
    expect(within(ldl).getByRole('checkbox')).not.toBeChecked() // độ tin cậy thấp: người dùng tự chọn nếu đúng
    expect(within(hba1c).getByRole('checkbox')).toBeChecked()
    const val = within(hba1c).getByLabelText('Giá trị'); await u.clear(val); await u.type(val, '6.1')
    await u.click(screen.getByRole('button', { name: /Lưu 2 chỉ số đã chọn/ }))
    expect(await screen.findByText('R1-đích')).toBeInTheDocument()
    const p = await services.riskProfile.get('self')
    const h = p.vars.find((x) => x.code === 'lab_hba1c')
    expect(h?.value).toBe(6.1); expect(h?.origin).toBe('document_extracted'); expect(h?.recordId).toBe('rec-1')
    expect(p.vars.find((x) => x.code === 'lab_ldl')?.status).toBe('missing')
  })
})

describe('Chế độ mock không bịa dữ liệu', () => {
  it('hồ sơ ban đầu: mọi biến đầu vào là "chưa có" hoặc "chờ vòng tay"', async () => {
    const p = await services.riskProfile.get('self')
    expect(p.inputs.provided).toBe(0)
    await waitFor(() => expect(p.vars.filter((v) => v.no <= 39).every((v) => ['missing', 'awaiting_device', 'not_collected'].includes(v.status) || ['account', 'derived', 'measurements', 'lifestyle'].includes(RISK_VARS[v.no - 1]!.source))).toBe(true))
  })
})
