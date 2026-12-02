import { beforeEach, describe, expect, it } from 'vitest'
import { services as s } from '@/services'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'

beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset() })

describe('auth', () => {
  it('đăng nhập hợp lệ tạo phiên, mật khẩu ngắn bị từ chối', async () => {
    await expect(s.auth.login('0903842119', '123')).rejects.toThrow()
    expect((await s.auth.login('0903842119', 'abcdef')).user.fullName).toContain('Minh Anh')
    expect(await s.auth.getSession()).not.toBeNull()
    await s.auth.logout(); expect(await s.auth.getSession()).toBeNull()
  })
  it('OTP sai bị từ chối, 123456 được chấp nhận', async () => {
    await s.auth.register({ fullName: 'A', phone: '0900000000', password: 'abcdef' })
    await expect(s.auth.verifyOtp('000000')).rejects.toThrow()
    await expect(s.auth.verifyOtp('123456')).resolves.toBeUndefined()
  })
})

describe('đặt lịch khám', () => {
  const base = { patientId: 'father' as const, doctorId: 'doc-nam', dateISO: '2026-12-08', dateLabel: 'Thứ 3, 08/12/2026', time: '09:00', reason: 'Khám Tim mạch' }
  it('đặt lịch thành công, xuất hiện trong danh sách và thông báo', async () => {
    const a = await s.appointment.book(base)
    expect((await s.appointment.list()).some((x) => x.id === a.id && x.status === 'upcoming')).toBe(true)
    expect((await s.notification.list())[0].title).toContain('đặt lịch')
  })
  it('từ chối đặt trùng khung giờ; hủy lịch giải phóng khung giờ', async () => {
    const a = await s.appointment.book(base)
    await expect(s.appointment.book(base)).rejects.toThrow(/đã có lịch/)
    await s.appointment.cancel(a.id)
    await expect(s.appointment.book(base)).resolves.toBeTruthy()
  })
  it('đổi lịch cập nhật ngày giờ', async () => {
    await s.appointment.reschedule('apt-father-cardio', '2026-12-09', 'Thứ 4, 09/12/2026', '10:00')
    const a = await s.appointment.getAppointment('apt-father-cardio'); expect(a.time).toBe('10:00')
  })
  it('chấp nhận yêu cầu dữ liệu cần ít nhất một phạm vi và ghi nhật ký truy cập', async () => {
    const [r] = await s.appointment.dataRequests()
    await expect(s.appointment.respondDataRequest(r.id, true, [])).rejects.toThrow()
    await s.appointment.respondDataRequest(r.id, true, [r.scopes[0].id])
    expect((await s.appointment.dataRequests())[0].status).toBe('accepted')
    expect((await s.consent.accessLog())[0].what).toContain('Được cấp quyền')
  })
})

describe('thuốc & mục tiêu', () => {
  it('đánh dấu uống thuốc tăng số liều tuân thủ', async () => {
    const before = await s.medication.adherence('father')
    expect(before.takenDoses / before.totalDoses).toBeCloseTo(26 / 28)
    await s.medication.setDose('d-0206', 'taken')
    expect((await s.medication.adherence('father')).takenDoses).toBe(27)
  })
  it('thêm thuốc yêu cầu tên và tạo liều chờ', async () => {
    await expect(s.medication.add({ memberId: 'self', name: ' ', dose: '5mg', slot: '08:00', mealNote: 'Sau ăn' })).rejects.toThrow()
    await s.medication.add({ memberId: 'self', name: 'Vitamin D', dose: '1 viên', slot: '08:00', mealNote: 'Sau ăn' })
    expect((await s.medication.list('self')).length).toBe(1)
  })
  it('hoàn thành mục tiêu khi tiến độ đạt đích', async () => {
    const { goals } = await s.risk.getPrograms(); const g = goals.find((x) => x.id === 'g-bp'); if (!g) throw new Error('seed')
    for (let i = g.progress; i < g.target; i++) await s.risk.advanceGoal(g.id)
    expect((await s.risk.getPrograms()).goals.find((x) => x.id === 'g-bp')?.done).toBe(true)
  })
})

describe('gia đình, cảnh báo, đồng thuận', () => {
  it('thu hồi quyền vitals được phản ánh trong quyền', async () => {
    await s.family.setPermission('father', 'vitals', false)
    expect((await s.family.getPermissions('father')).scopes.find((x) => x.id === 'vitals')?.granted).toBe(false)
  })
  it('xác nhận cảnh báo đổi trạng thái và đánh dấu đã đọc', async () => {
    const a = (await s.alert.list())[0]; await s.alert.setState(a.id, 'acknowledged')
    const after = await s.alert.get(a.id); expect(after.state).toBe('acknowledged'); expect(after.read).toBe(true)
  })
  it('không cho thu hồi đồng thuận bắt buộc; đồng thuận khác bật/tắt được', async () => {
    await expect(s.consent.set('c-device', false)).rejects.toThrow()
    await s.consent.set('c-hospital', true)
    expect((await s.consent.list()).find((c) => c.id === 'c-hospital')?.granted).toBe(true)
  })
  it('nhập huyết áp thủ công cập nhật chỉ số mới nhất', async () => {
    await s.health.addManual('self', 'bloodPressure', { value: 131, value2: 84, pulse: 70, measuredAt: '2026-12-02T08:35' })
    const l = await s.health.getLatest('self'); expect(`${l.sys}/${l.dia}`).toBe('131/84'); expect(l.bpSource).toBe('manual')
  })
})

describe('thiết bị & SOS mô phỏng', () => {
  it('kết nối thiết bị đánh dấu đã kết nối', async () => {
    const cuff = (await s.device.list()).find((d) => !d.connected); if (!cuff) throw new Error('seed')
    await s.device.connect(cuff.id); expect((await s.device.list()).find((d) => d.id === cuff.id)?.connected).toBe(true)
  })
  it('SOS: đếm ngược có thể hủy; kích hoạt luôn được gắn nhãn mô phỏng', async () => {
    await s.emergency.start(); expect((await s.emergency.getEvent()).state).toBe('countdown')
    await s.emergency.cancel(); expect((await s.emergency.getEvent()).state).toBe('cancelled')
    await s.emergency.start(); await s.emergency.activate()
    const e = await s.emergency.getEvent(); expect(e.state).toBe('active'); expect(e.simulated).toBe(true)
  })
})

describe('trả lời AI có kiểm soát', () => {
  it('luôn có ngữ cảnh/cảnh báo không thay thế bác sĩ, không đưa xác suất đột quỵ', async () => {
    const r = await s.ai.ask('Nguy cơ đột quỵ của tôi?'); expect(r.text).toMatch(/không phải chẩn đoán/); expect(r.text).not.toMatch(/\d+\s?%/)
  })
})
