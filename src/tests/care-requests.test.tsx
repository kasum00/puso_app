import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import type { CareRequestRow } from '@/types/domain'
import CareRequests from '@/features/family/pages/CareRequests'

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><CareRequests /></MemoryRouter></QueryClientProvider>)
const row = (over: Partial<CareRequestRow> = {}): CareRequestRow => ({ id: 'r1', memberId: 'self', memberName: 'Bố', requesterId: 'u2', requesterName: 'Con', kind: 'measure_bp', status: 'open', dueLabel: '', createdLabel: '10/12/2026', ...over })
beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never); vi.restoreAllMocks() })

describe('Việc nhờ người thân (Phase 35)', () => {
  it('người được nhờ trả lời bằng lựa chọn cố định; không có ô văn bản tự do; lời nhờ chỉ trong ứng dụng', async () => {
    const u = userEvent.setup()
    let list = [row()]
    vi.spyOn(services.family, 'listCareRequests').mockImplementation(async (role) => (role === 'received' ? list : []))
    const answer = vi.spyOn(services.family, 'answerCareRequest').mockImplementation(async (_id, status) => { list = [row({ status })] })
    vi.spyOn(services.consent, 'list').mockResolvedValue([{ id: 'lifestyle_family_checkin', granted: true } as never])
    wrap()
    const item = await screen.findByTestId('care-request')
    expect(item).toHaveTextContent('Đo huyết áp'); expect(item).toHaveTextContent('Con'); expect(item).toHaveTextContent('Đang chờ trả lời')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText(/không ghi gì về sức khỏe hay cảm xúc/)).toBeInTheDocument(); expect(screen.getByText(/không gửi SMS hay thông báo đẩy/)).toBeInTheDocument()
    await u.click(within(item).getByRole('button', { name: /Đã làm/ }))
    await waitFor(() => expect(answer).toHaveBeenCalledWith('r1', 'done'))
    expect(await screen.findByText(/Đã làm$/, { selector: 'p' })).toBeInTheDocument()
  })

  it('chưa bật nhận yêu cầu: nói rõ và chỉ bật khi người dùng bấm', async () => {
    const u = userEvent.setup()
    vi.spyOn(services.family, 'listCareRequests').mockResolvedValue([])
    vi.spyOn(services.consent, 'list').mockResolvedValue([{ id: 'lifestyle_family_checkin', granted: false } as never])
    const set = vi.spyOn(services.consent, 'set').mockResolvedValue(undefined)
    wrap()
    expect(await screen.findByText('Bạn chưa bật nhận yêu cầu')).toBeInTheDocument(); expect(set).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Bật nhận yêu cầu từ người thân' }))
    await waitFor(() => expect(set).toHaveBeenCalledWith('lifestyle_family_checkin', true))
  })

  it('người nhờ: chưa được cấp quyền thì không gửi được và có thể xin quyền; quyền đọc không thay thế quyền này', async () => {
    const u = userEvent.setup()
    vi.spyOn(services.family, 'listCareRequests').mockResolvedValue([])
    vi.spyOn(services.consent, 'list').mockResolvedValue([{ id: 'lifestyle_family_checkin', granted: true } as never])
    const send = vi.spyOn(services.family, 'sendCareRequest').mockResolvedValue(undefined)
    const members = await services.family.listMembers(); const m = members.find((x) => x.id !== 'self')
    expect(m).toBeTruthy()
    vi.spyOn(services.access, 'getAccess').mockResolvedValue({ memberId: (m as { id: string }).id, scopes: { summary: true, vitals: true } } as never)
    const ask = vi.spyOn(services.family, 'requestAccess').mockResolvedValue(undefined)
    wrap()
    await screen.findByRole('option', { name: new RegExp((m as { relationLabel: string }).relationLabel) })
    await u.selectOptions(screen.getByLabelText('Cho ai'), (m as { id: string }).id)
    expect(await screen.findByText('Chưa được phép gửi')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu' })).toBeDisabled(); expect(send).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Xin quyền gửi yêu cầu' }))
    await waitFor(() => expect(ask).toHaveBeenCalledWith((m as { id: string }).id, 'care_requests'))
  })
})
