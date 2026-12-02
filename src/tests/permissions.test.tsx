/**
 * Kiểm thử quyền chia sẻ dữ liệu gia đình ở 4 lớp: policy (thuần), service, route (truy cập URL trực tiếp) và component.
 * Lưu ý: đây là kiểm thử cho MÔ PHỎNG frontend. Backend thật phải tự thực thi cùng chính sách.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { services as s } from '@/services'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { useChat } from '@/stores/chat'
import { SCREENS } from '@/app/router/screens'
import { ScreenGate } from '@/components/access/ScreenGate'
import { onPermissionChanged } from '@/hooks/useAccess'
import { AccessDeniedError, PRESETS, canAccess, isAccessDenied, matchPreset, redactMember } from '@/services/access/policy'
import FamilyMemberDetail from '@/features/family/pages/FamilyMemberDetail'
import FamilyDashboard from '@/features/family/pages/FamilyDashboard'
import MedicationCenter from '@/features/medication/pages/MedicationCenter'
import FamilyReport from '@/features/reports/pages/FamilyReport'
import type { FamilyPermission } from '@/types/domain'

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
function wrap(ui: ReactNode, path: string, route = '*', qc = newClient()) {
  const r = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>)
  return { ...r, qc }
}
const denied = async (p: Promise<unknown>) => { const e = await p.then(() => null, (x: unknown) => x); expect(isAccessDenied(e)).toBe(true) }

beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default' }) })

describe('policy (thuần)', () => {
  const perms: FamilyPermission[] = [{ memberId: 'father', viewer: 'self', scopes: [{ id: 'vitals', label: '', granted: true }, { id: 'contact', label: '', granted: false }] }]
  it('dữ liệu của chính mình luôn được phép; thành viên/phạm vi lạ mặc định bị từ chối', () => {
    expect(canAccess([], 'self', 'records')).toBe(true)
    expect(canAccess(perms, 'father', 'vitals')).toBe(true)
    expect(canAccess(perms, 'father', 'contact')).toBe(false)
    expect(canAccess(perms, 'father', 'records')).toBe(false)
    expect(canAccess(perms, 'stranger', 'vitals')).toBe(false)
  })
  it('redactMember xóa số điện thoại, thiết bị và trạng thái khi không được chia sẻ', () => {
    const m = redactMember({ id: 'father', fullName: 'A', relationLabel: 'Bố', age: 68, status: 'attention', statusLabel: 'x', lastSyncMin: 3, phone: '0900' }, perms)
    expect(m.phone).toBeUndefined(); expect(m.lastSyncMin).toBeNull(); expect(m.status).toBe('restricted')
    expect(m.hidden).toEqual(expect.arrayContaining(['summary', 'device', 'contact']))
  })
  it('mỗi mức quyền được nhận diện lại đúng', () => {
    for (const p of PRESETS) expect(matchPreset(p.scopes)).toBe(p.id)
    expect(matchPreset(['vitals'])).toBeNull()
    expect(new AccessDeniedError('father', 'vitals').code).toBe('PERMISSION_DENIED')
  })
})

describe('service level — granted / denied / revoked', () => {
  it('granted: đọc được chỉ số và chuỗi biểu đồ của Bố', async () => {
    expect((await s.health.getLatest('father')).sys).toBeGreaterThan(0)
    expect((await s.health.getSeries('father', 'bloodPressure', '7d')).length).toBeGreaterThan(1)
  })
  it('denied: Mẹ không chia sẻ thuốc, lịch hẹn, hồ sơ → service từ chối, danh sách tổng hợp loại bỏ', async () => {
    await denied(s.medication.list('mother'))
    await denied(s.medication.logs('mother'))
    await denied(s.record.list('mother'))
    expect((await s.appointment.list()).some((a) => a.patientId === 'mother')).toBe(false)
  })
  it('denied: hồ sơ của Bố không chia sẻ → không đọc được kể cả khi biết id', async () => {
    await denied(s.record.get('rec-rx-father'))
    await denied(s.record.list('father'))
  })
  it('revoked: tắt "vitals" của Bố → chỉ số, biểu đồ, nhập tay, hồ sơ nền đều bị chặn', async () => {
    await s.family.setPermission('father', 'vitals', false)
    await denied(s.health.getLatest('father'))
    await denied(s.health.getSeries('father', 'heartRate', '30d'))
    await denied(s.health.listManual('father'))
    await denied(s.health.addManual('father', 'weight', { value: 70, measuredAt: '2026-12-02T08:00' }))
    await denied(s.user.getProfile('father'))
  })
  it('revoked: tắt "alerts" → cảnh báo, chi tiết cảnh báo và thông báo liên quan biến mất', async () => {
    expect((await s.alert.list()).some((a) => a.memberId === 'father')).toBe(true)
    await s.family.setPermission('father', 'alerts', false)
    expect((await s.alert.list()).some((a) => a.memberId === 'father')).toBe(false)
    await denied(s.alert.get('al-bp-father'))
    expect((await s.notification.list()).some((n) => n.memberId === 'father' && n.scope === 'alerts')).toBe(false)
  })
  it('revoked: tắt "insights" → nguy cơ đột quỵ và PUSO AI của Bố bị chặn, AI từ chối trả lời về Bố', async () => {
    await s.family.setPermission('father', 'insights', false)
    await denied(s.risk.get('father')); await denied(s.ai.getInsight('father'))
    const r = await s.ai.ask('Huyết áp của bố hôm nay thế nào?')
    expect(r.text).toMatch(/chưa được|không có quyền|chưa chia sẻ/i)
  })
  it('AI nhận diện "bố"/"mẹ" theo ranh giới từ tiếng Việt (không nhầm "chào" là "cha")', async () => {
    await s.family.setPermission('father', 'insights', false)
    const hello = await s.ai.ask('Chào PUSO, giấc ngủ của tôi thế nào?')
    expect(hello.text).not.toMatch(/chưa được|không có quyền|chưa chia sẻ/i)
    const father = await s.ai.ask('Cha tôi có ổn không?')
    expect(father.text).toMatch(/chưa được|không có quyền|chưa chia sẻ/i)
  })
  it('revoked: "contact" và "sos" → không còn số điện thoại và thẻ y tế của Bố', async () => {
    await s.family.setPermission('father', 'contact', false); await s.family.setPermission('father', 'sos', false)
    expect((await s.family.getMember('father')).phone).toBeUndefined()
    await denied(s.emergency.getMedicalCard('father'))
  })
  it('báo cáo gia đình chỉ gồm phạm vi được phép và ghi rõ phần bị loại trừ', async () => {
    await s.family.setPermission('father', 'vitals', false)
    const r = await s.report.get('family'); const father = r.sections.find((x) => x.memberId === 'father')
    expect(father?.excluded).toContain('vitals')
    expect(father?.lines.join(' ')).not.toMatch(/Huyết áp mới nhất/)
    const mother = r.sections.find((x) => x.memberId === 'mother')
    expect(mother?.excluded).toEqual(expect.arrayContaining(['meds', 'appointments']))
  })
  it('áp dụng mức "Chỉ khi khẩn cấp" chỉ giữ SOS + liên hệ', async () => {
    await s.family.applyPreset('father', 'emergency')
    const a = await s.access.getAccess('father')
    expect(Object.entries(a.scopes).filter(([, v]) => v).map(([k]) => k).sort()).toEqual(['contact', 'sos'])
  })
  it('yêu cầu cấp quyền tạo yêu cầu đang chờ (không tự cấp quyền)', async () => {
    await s.family.requestAccess('mother', 'meds')
    expect((await s.family.listAccessRequests()).some((r) => r.memberId === 'mother' && r.scope === 'meds')).toBe(true)
    expect((await s.access.getAccess('mother')).scopes.meds).toBe(false)
  })
})

describe('route level — truy cập trực tiếp bằng URL', () => {
  const gate = (id: string) => { const def = SCREENS.find((x) => x.id === id); if (!def) throw new Error(id); return def }
  it('/records/rec-rx-father bị chặn khi Bố không chia sẻ hồ sơ', async () => {
    wrap(<ScreenGate screen={gate('18a')}><p>NỘI DUNG HỒ SƠ</p></ScreenGate>, '/records/rec-rx-father', '/records/:recordId')
    expect(await screen.findByTestId('permission-denied')).toBeInTheDocument()
    expect(screen.queryByText('NỘI DUNG HỒ SƠ')).not.toBeInTheDocument()
  })
  it('/alerts/al-bp-father hiển thị khi được phép, bị chặn sau khi thu hồi', async () => {
    const a = wrap(<ScreenGate screen={gate('10')}><p>CHI TIẾT</p></ScreenGate>, '/alerts/al-bp-father', '/alerts/:alertId')
    expect(await screen.findByText('CHI TIẾT')).toBeInTheDocument(); a.unmount()
    await s.family.setPermission('father', 'alerts', false)
    wrap(<ScreenGate screen={gate('10')}><p>CHI TIẾT</p></ScreenGate>, '/alerts/al-bp-father', '/alerts/:alertId')
    expect(await screen.findByTestId('permission-denied')).toBeInTheDocument()
    expect(screen.queryByText('CHI TIẾT')).not.toBeInTheDocument()
  })
  it('màn hình chỉ số theo người đang chọn: Bố bị thu hồi vitals → chặn; dữ liệu của tôi vẫn xem được', async () => {
    await s.family.setPermission('father', 'vitals', false); useUi.setState({ activeMemberId: 'father' })
    const a = wrap(<ScreenGate screen={gate('06')}><p>BIỂU ĐỒ</p></ScreenGate>, '/health/vitals/bloodPressure')
    expect(await screen.findByTestId('permission-denied')).toBeInTheDocument(); a.unmount()
    useUi.setState({ activeMemberId: 'self' })
    wrap(<ScreenGate screen={gate('06')}><p>BIỂU ĐỒ</p></ScreenGate>, '/health/vitals/bloodPressure')
    expect(await screen.findByText('BIỂU ĐỒ')).toBeInTheDocument()
  })
})

describe('component level — thu hồi khi đang xem, chuyển thành viên', () => {
  it('đang xem hồ sơ Bố, Bố thu hồi chỉ số → chỉ số biến mất ngay, không còn dữ liệu cũ', async () => {
    const { qc } = wrap(<FamilyMemberDetail />, '/family/father', '/family/:memberId')
    expect(await screen.findByText('Huyết áp')).toBeInTheDocument()
    await act(async () => { await s.family.setPermission('father', 'vitals', false); onPermissionChanged(qc) })
    await waitFor(() => expect(screen.queryByText('Huyết áp')).not.toBeInTheDocument())
    expect(await screen.findByTestId('permission-denied')).toBeInTheDocument()
    expect(qc.getQueryData(['latest', 'father'])).toBeUndefined()
  })
  it('thu hồi quyền xóa lịch sử trò chuyện AI (có thể chứa dữ liệu người thân)', async () => {
    useChat.setState({ messages: [{ id: 'x', role: 'user', text: 'Huyết áp của bố?' }] } as never)
    onPermissionChanged(newClient())
    expect(useChat.getState().messages ?? []).toHaveLength(0)
  })
  it('bảng gia đình: Mẹ không chia sẻ thuốc → không hiển thị thuốc của Mẹ', async () => {
    wrap(<FamilyDashboard />, '/family')
    expect(await screen.findByTestId('member-card-father')).toBeInTheDocument()
    expect(await screen.findByText(/Amlodipine 5mg/)).toBeInTheDocument()
    expect(screen.getByTestId('member-card-mother').textContent).not.toMatch(/mg/)
  })
  it('chuyển từ Bố sang Mẹ ở Trung tâm thuốc → không lộ thuốc của Bố, hiện trạng thái không có quyền', async () => {
    useUi.setState({ activeMemberId: 'father' })
    const { unmount } = wrap(<MedicationCenter />, '/medications')
    expect(await screen.findAllByText(/Amlodipine/)).not.toHaveLength(0)
    act(() => useUi.setState({ activeMemberId: 'mother' }))
    expect(await screen.findAllByTestId('permission-denied')).not.toHaveLength(0)
    expect(screen.queryByText(/Amlodipine/)).not.toBeInTheDocument()
    unmount()
  })
  it('chuyển nhanh nhiều lần giữa các thành viên vẫn kết thúc ở đúng dữ liệu', async () => {
    wrap(<MedicationCenter />, '/medications')
    act(() => { for (const id of ['father', 'mother', 'father', 'mother', 'self', 'father'] as const) useUi.setState({ activeMemberId: id }) })
    expect(await screen.findAllByText(/Amlodipine/)).not.toHaveLength(0)
    act(() => useUi.setState({ activeMemberId: 'mother' }))
    await waitFor(() => expect(screen.queryByText(/Amlodipine/)).not.toBeInTheDocument())
  })
  it('báo cáo gia đình hiển thị phần bị loại trừ thay vì số liệu', async () => {
    await s.family.setPermission('father', 'vitals', false)
    wrap(<FamilyReport />, '/reports/family')
    const card = await screen.findByTestId('report-father')
    expect(card.textContent).toMatch(/Không có trong báo cáo/)
    expect(card.textContent).not.toMatch(/mmHg/)
  })
})
