import * as S from '@/constants/seed'
import { buildSeries } from '@/utils/series'
import { db, patchDb } from './db'
import type { Services } from '../interfaces'
import type { MemberId, RiskAssessment } from '@/types/domain'

export const latencyMs = { value: import.meta.env?.MODE === 'test' ? 0 : 180 }
const wait = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), latencyMs.value))
const fail = (msg: string) => new Promise<never>((_, rej) => setTimeout(() => rej(new Error(msg)), latencyMs.value))
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`
const must = <T,>(v: T | undefined, msg: string): T => { if (v === undefined) throw new Error(msg); return v }

const riskFor = (id: MemberId): RiskAssessment => {
  if (id === 'father')
    return { memberId: id, level: 'moderate', levelLabel: 'Mức trung bình', assessedOn: '02/12/2026', summary: 'Huyết áp buổi sáng cao hơn mức nền trong 3 ngày. Đây là đánh giá nguy cơ từ dữ liệu theo dõi, không phải chẩn đoán.',
      factors: [
        { id: 'f1', label: 'Huyết áp cao hơn nền', detail: '142/88 so với nền 128/80 mmHg', kind: 'risk' },
        { id: 'f2', label: 'Giấc ngủ ngắn hơn bình thường', detail: 'Ngắn hơn 28 phút so với nền', kind: 'risk' },
        { id: 'f3', label: 'Uống thuốc đều', detail: 'Tuân thủ 93% trong 14 ngày', kind: 'protective' },
        { id: 'f4', label: 'Chưa có dữ liệu cholesterol gần đây', detail: 'Cần kết quả xét nghiệm để đánh giá đầy đủ hơn', kind: 'unknown' },
      ],
      trend: [{ label: 'T10', levelIndex: 1 }, { label: 'T11', levelIndex: 1 }, { label: 'T12', levelIndex: 2 }],
      uncertainty: 'Thiếu dữ liệu mỡ máu mới; mức nguy cơ có thể thay đổi khi bổ sung.' }
  return { memberId: id, level: 'low', levelLabel: 'Mức thấp', assessedOn: '02/12/2026', summary: 'Các chỉ số gần đây ổn định so với mức nền cá nhân. Mức thấp không đồng nghĩa với không có nguy cơ.',
    factors: [
      { id: 'f1', label: 'Nhịp tim nghỉ ổn định', detail: '64–72 bpm, gần nền cá nhân', kind: 'protective' },
      { id: 'f2', label: 'Vận động giảm nhẹ', detail: 'Giảm 12% so với tuần trước', kind: 'risk' },
      { id: 'f3', label: 'Huyết áp sáng nay hơi cao hơn nền', detail: '128/82 so với nền 119/76 mmHg', kind: 'risk' },
      { id: 'f4', label: 'Chưa có dữ liệu thiết bị đo huyết áp 2 ngày', detail: 'PUSO Cuff đang ngắt kết nối', kind: 'unknown' },
    ],
    trend: [{ label: 'T10', levelIndex: 0 }, { label: 'T11', levelIndex: 0 }, { label: 'T12', levelIndex: 0 }] }
}

export const mockServices: Services = {
  auth: {
    getSession: async () => { const id = db().sessionUserId; return wait(id ? { user: S.USER } : null) },
    login: async (login, pw) => {
      if (!login.trim() || pw.length < 6) return fail('Thông tin đăng nhập chưa đúng. Hãy kiểm tra lại.')
      patchDb({ sessionUserId: S.USER.id }); return wait({ user: S.USER })
    },
    register: async () => { patchDb({ pendingOtp: true }); return wait({ otpSent: true as const }) },
    verifyOtp: async (code) => {
      if (code !== S.DEMO_OTP) return fail('Mã OTP chưa đúng. Mã demo là 123456.')
      patchDb({ pendingOtp: false, sessionUserId: S.USER.id }); return wait(undefined)
    },
    logout: async () => { patchDb({ sessionUserId: null }); return wait(undefined) },
  },
  user: {
    getProfile: async (id) => wait(must(S.PROFILES.find((p) => p.memberId === id), 'Không tìm thấy hồ sơ')),
    updateProfile: async (id, patch) => wait({ ...must(S.PROFILES.find((p) => p.memberId === id), 'Không tìm thấy hồ sơ'), ...patch }),
  },
  health: {
    getLatest: async (id) => {
      const base = must(S.LATEST[id], 'Không có dữ liệu'); const o = db().bpOverride[id]
      return wait(o ? { ...base, sys: o.sys, dia: o.dia, hr: o.pulse ?? base.hr, bpTime: 'Vừa xong', bpSource: 'manual' as const } : base)
    },
    getSeries: async (id, metric, range) => {
      const l = must(S.LATEST[id], 'Không có dữ liệu'); const p = must(S.PROFILES.find((x) => x.memberId === id), 'Không có hồ sơ')
      const mk = {
        heartRate: () => buildSeries(id, metric, range, p.baselineHr, l.hr, 4),
        hrv: () => buildSeries(id, metric, range, 45, l.hrv, 5),
        bloodPressure: () => buildSeries(id, metric, range, p.baselineBp.sys, l.sys, 4, p.baselineBp.dia, l.dia, 3),
        spo2: () => buildSeries(id, metric, range, 97.5, l.spo2, 0.6),
        sleep: () => buildSeries(id, metric, range, p.baselineSleepMin, l.sleepMin, 25),
        activity: () => buildSeries(id, metric, range, 5500, l.steps, 900),
        temperature: () => buildSeries(id, metric, range, 36.5, l.tempC, 0.15),
        stress: () => buildSeries(id, metric, range, 30, l.stress, 6),
      }[metric]
      return wait(mk())
    },
    addManualMeasurement: async (id, sys, dia, pulse) => {
      if (sys < 60 || sys > 260 || dia < 30 || dia > 160) return fail('Giá trị ngoài khoảng hợp lệ. Hãy kiểm tra lại số đo.')
      patchDb((s) => ({ manualEntries: [{ id: uid('man'), label: `${sys}/${dia} mmHg${pulse ? ` • ${pulse} bpm` : ''} • Nhập tay, vừa xong` }, ...s.manualEntries], bpOverride: { ...s.bpOverride, [id]: { sys, dia, pulse } } }))
      return wait(undefined)
    },
    getManualEntries: async () => wait(db().manualEntries),
  },
  device: {
    list: async () => wait(db().devices),
    connect: async (id) => {
      patchDb((s) => ({ devices: s.devices.map((d) => d.id === id ? { ...d, connected: true, batteryPct: d.batteryPct ?? 62, lastSyncLabel: 'Vừa xong', sensors: d.sensors.map((x) => ({ ...x, ok: true, note: undefined })) } : d) }))
      return wait(must(db().devices.find((d) => d.id === id), 'Không có thiết bị'))
    },
    disconnect: async (id) => { patchDb((s) => ({ devices: s.devices.map((d) => d.id === id ? { ...d, connected: false } : d) })); return wait(undefined) },
    startFirmwareUpdate: async (id) => { patchDb((s) => ({ devices: s.devices.map((d) => d.id === id ? { ...d, firmware: d.latestFirmware ?? d.firmware, latestFirmware: undefined } : d) })); return wait(undefined) },
    calibrate: async (id, sid) => { patchDb((s) => ({ devices: s.devices.map((d) => d.id === id ? { ...d, sensors: d.sensors.map((x) => x.id === sid ? { ...x, ok: true, note: 'Đã hiệu chuẩn lúc 08:46' } : x) } : d) })); return wait(undefined) },
    pairNew: async () => {
      const d = db().devices[0]; patchDb((s) => ({ devices: s.devices.map((x) => x.id === d.id ? { ...x, connected: true, lastSyncLabel: 'Vừa xong' } : x) })); return wait(d)
    },
  },
  family: {
    listMembers: async () => wait(db().members),
    getMember: async (id) => wait(must(db().members.find((m) => m.id === id), 'Không tìm thấy người thân')),
    invite: async ({ name, relation, contact }) => {
      if (!name.trim() || !contact.trim()) return fail('Vui lòng nhập đủ tên và liên hệ.')
      patchDb((s) => ({ notifications: [{ id: uid('n'), title: 'Đã gửi lời mời (mô phỏng)', body: `${name} (${relation}) • ${contact}`, timeLabel: 'Vừa xong', read: false, category: 'system' as const }, ...s.notifications] }))
      return wait(undefined)
    },
    getPermissions: async (id) => wait(must(db().permissions.find((p) => p.memberId === id), 'Chưa có quyền chia sẻ')),
    setPermission: async (id, scope, granted) => {
      patchDb((s) => ({ permissions: s.permissions.map((p) => p.memberId === id ? { ...p, scopes: p.scopes.map((x) => x.id === scope ? { ...x, granted } : x) } : p) }))
      return wait(undefined)
    },
    listTasks: async () => wait(db().tasks),
    toggleTask: async (id) => { patchDb((s) => ({ tasks: s.tasks.map((t) => t.id === id ? { ...t, done: !t.done } : t) })); return wait(undefined) },
    addTask: async (t) => { patchDb((s) => ({ tasks: [{ ...t, id: uid('ct'), done: false }, ...s.tasks] })); return wait(undefined) },
    sendNudge: async (id) => {
      const m = db().members.find((x) => x.id === id)
      patchDb((s) => ({ notifications: [{ id: uid('n'), title: 'Đã gửi nhắc đo (mô phỏng)', body: `Nhắc ${m?.relationLabel ?? ''} đo huyết áp.`, timeLabel: 'Vừa xong', read: false, category: 'system' as const }, ...s.notifications] }))
      return wait(undefined)
    },
  },
  risk: {
    get: async (id) => wait(riskFor(id)),
    getPrograms: async () => wait({ program: db().program, goals: db().goals }),
    enroll: async () => { patchDb((s) => ({ program: { ...s.program, enrolled: true } })); return wait(undefined) },
    toggleProgramAction: async (id) => { patchDb((s) => ({ program: { ...s.program, actions: s.program.actions.map((a) => a.id === id ? { ...a, done: !a.done } : a) } })); return wait(undefined) },
    addGoal: async (g) => { patchDb((s) => ({ goals: [...s.goals, { ...g, id: uid('g'), done: false }] })); return wait(undefined) },
    advanceGoal: async (id) => { patchDb((s) => ({ goals: s.goals.map((g) => g.id === id ? { ...g, progress: Math.min(g.target, g.progress + 1), done: g.progress + 1 >= g.target } : g) })); return wait(undefined) },
  },
  ai: {
    getInsight: async (id) => {
      const copy = id === 'father'
        ? { title: 'Huyết áp buổi sáng tăng nhẹ', body: 'Huyết áp buổi sáng của bố tăng nhẹ 3 ngày gần đây.', advice: 'Bạn có thể gọi nhắc bố đo lại sau khi nghỉ ngơi.' }
        : { title: 'Vận động giảm nhẹ', body: 'Mức vận động của bạn giảm nhẹ trong 5 ngày gần đây.', advice: 'Duy trì thói quen đi bộ có thể giúp cải thiện sức khỏe tổng thể.' }
      return wait({ id: `ins-${id}`, memberId: id, ...copy, disclaimer: 'Gợi ý từ PUSO AI chỉ mang tính tham khảo, không thay thế bác sĩ.' })
    },
    ask: async (prompt) => {
      const q = prompt.toLowerCase()
      const out = q.includes('bố') ? { text: 'Huyết áp sáng nay của bố là 142/88 mmHg, cao hơn mức nền 128/80 mmHg trong 3 ngày liên tiếp. Bố đã uống thuốc sáng đúng giờ. Bạn có thể nhắc bố nghỉ ngơi 5 phút rồi đo lại. Đây là thông tin tham khảo, không thay thế bác sĩ.', links: [{ label: 'Xem chi tiết cảnh báo', to: '/alerts/al-bp-father' }, { label: 'Hồ sơ của bố', to: '/family/father' }] }
        : q.includes('làm gì') || q.includes('hôm nay') ? { text: 'Hôm nay bạn có thể: đo lại huyết áp vào chiều sau khi nghỉ 5 phút, đi bộ nhẹ 30 phút và uống thuốc đúng giờ nếu bác sĩ đã kê. Các chỉ số của bạn hiện ổn định so với mức nền, nhưng điều này không đảm bảo sức khỏe hoàn toàn tốt.', links: [{ label: 'Xem kế hoạch sức khỏe', to: '/plan' }] }
        : q.includes('huyết áp') ? { text: 'Huyết áp sáng nay của bạn là 128/82 mmHg, cao hơn mức nền 119/76 khoảng 9/6 mmHg, trùng thời điểm số bước đi bộ giảm 12%. Đây là thông tin tham khảo, không phải chẩn đoán. Bạn có thể đo lại sau khi nghỉ 5 phút. Nếu có dấu hiệu bất thường như đau đầu dữ dội, tê yếu tay chân, hãy liên hệ cơ sở y tế.', links: [{ label: 'Xem chi tiết huyết áp', to: '/health/vitals/bloodPressure' }] }
        : q.includes('ngủ') ? { text: 'Đêm qua bạn ngủ 7g 24p, ngủ sâu 1g 48p, nhỉnh hơn mức nền 7g 18p. PUSO AI không thay thế tư vấn của bác sĩ.', links: [{ label: 'Xem phân tích giấc ngủ', to: '/health/vitals/sleep' }] }
        : q.includes('đột quỵ') ? { text: 'PUSO hiện hiển thị đánh giá nguy cơ ở mức thấp dựa trên dữ liệu gần đây. Đây không phải chẩn đoán và không đồng nghĩa với không có nguy cơ. Nếu bạn có dấu hiệu đột ngột như méo miệng, yếu liệt một bên, nói khó, hãy gọi cấp cứu ngay.', links: [{ label: 'Xem hồ sơ nguy cơ', to: '/health/risk' }] }
        : { text: 'Mình có thể giải thích các chỉ số gần đây của bạn, nhưng không thay thế bác sĩ. Bạn muốn hỏi về huyết áp, giấc ngủ hay nguy cơ đột quỵ?' }
      return wait({ id: uid('ai'), ...out })
    },
  },
  alert: {
    list: async () => wait(db().alerts),
    get: async (id) => wait(must(db().alerts.find((a) => a.id === id), 'Không tìm thấy cảnh báo')),
    setState: async (id, state) => { patchDb((s) => ({ alerts: s.alerts.map((a) => a.id === id ? { ...a, state, read: true } : a) })); return wait(undefined) },
    markRead: async (id) => { patchDb((s) => ({ alerts: s.alerts.map((a) => a.id === id ? { ...a, read: true } : a) })); return wait(undefined) },
  },
  emergency: {
    getEvent: async () => wait(db().emergency),
    start: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'countdown', startedAt: '08:36', timeline: [{ time: '08:36', text: 'Bắt đầu đếm ngược SOS (mô phỏng)' }] } })); return wait(undefined) },
    cancel: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'cancelled', timeline: [...s.emergency.timeline, { time: '08:36', text: 'Bạn đã hủy SOS' }] } })); return wait(undefined) },
    activate: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'active', timeline: [...s.emergency.timeline, { time: '08:36', text: 'Kích hoạt SOS & gửi vị trí GPS (mô phỏng)' }, { time: '08:37', text: 'Bố (Nguyễn Văn Minh) đã xác nhận xem (mô phỏng)' }] } })); return wait(undefined) },
    complete: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'completed' } })); return wait(undefined) },
    reset: async () => { patchDb({ emergency: { id: 'em-demo', startedAt: '', state: 'idle', simulated: true, timeline: [] } }); return wait(undefined) },
  },
  appointment: {
    providers: async () => wait(S.PROVIDERS.map((p) => ({ ...p, connected: db().connectedProviderIds.includes(p.id) }))),
    doctors: async () => wait(S.DOCTORS),
    list: async () => wait(db().appointments),
    book: async (i) => {
      const clash = db().appointments.some((a) => (a.status === 'upcoming' || a.status === 'pending') && a.dateISO === i.dateISO && a.time === i.time && a.doctorId === i.doctorId)
      if (clash) return fail('Khung giờ này đã có lịch. Hãy chọn giờ khác.')
      const apt = { ...i, id: uid('apt'), hospitalId: must(S.DOCTORS.find((d) => d.id === i.doctorId), 'Không có bác sĩ').hospitalId, status: 'upcoming' as const }
      patchDb((s) => ({ appointments: [apt, ...s.appointments], notifications: [{ id: uid('n'), title: 'Đã đặt lịch khám', body: `${i.dateLabel} • ${i.time}`, timeLabel: 'Vừa xong', read: false, category: 'appointment' as const, linkTo: '/appointments' }, ...s.notifications] }))
      return wait(apt)
    },
    cancel: async (id) => { patchDb((s) => ({ appointments: s.appointments.map((a) => a.id === id ? { ...a, status: 'cancelled' as const } : a) })); return wait(undefined) },
    reschedule: async (id, dateISO, dateLabel, time) => { patchDb((s) => ({ appointments: s.appointments.map((a) => a.id === id ? { ...a, dateISO, dateLabel, time } : a) })); return wait(undefined) },
    dataRequests: async () => wait(db().dataRequests),
    respondDataRequest: async (id, accept, scopeIds) => {
      if (accept && scopeIds.length === 0) return fail('Hãy chọn ít nhất một phạm vi dữ liệu để chia sẻ, hoặc từ chối yêu cầu.')
      patchDb((s) => ({ dataRequests: s.dataRequests.map((r) => r.id === id ? { ...r, status: accept ? 'accepted' as const : 'declined' as const, scopes: r.scopes.map((x) => ({ ...x, granted: scopeIds.includes(x.id) })) } : r),
        accessLog: accept ? [{ id: uid('al'), who: 'BV Đại học Y Dược TP.HCM', what: 'Được cấp quyền xem huyết áp của Bố (30 ngày)', whenLabel: 'Vừa xong' }, ...s.accessLog] : s.accessLog }))
      return wait(undefined)
    },
    getAppointment: async (id) => wait(must(db().appointments.find((a) => a.id === id), 'Không tìm thấy lịch hẹn')),
  },
  medication: {
    list: async (id) => wait(db().medications.filter((m) => m.memberId === id)),
    logs: async (id) => { const ids = db().medications.filter((m) => m.memberId === id).map((m) => m.id); return wait(db().doseLogs.filter((l) => ids.includes(l.medicationId))) },
    adherence: async (id) => {
      // Nền 26/28 (Handoff) cho Bố; thay đổi liều trong phiên làm số liều đã uống thay đổi tương ứng so với seed.
      const taken = (list: typeof S.DOSE_LOGS) => list.filter((l) => l.status === 'taken').length
      const mine = (l: { medicationId: string }) => db().medications.find((m) => m.id === l.medicationId)?.memberId === id
      if (id !== 'father') return wait({ memberId: id, takenDoses: 0, totalDoses: 0, windowDays: S.ADHERENCE.windowDays })
      const delta = taken(db().doseLogs.filter(mine)) - taken(S.DOSE_LOGS)
      return wait({ memberId: id, takenDoses: Math.max(0, S.ADHERENCE.taken + delta), totalDoses: S.ADHERENCE.total, windowDays: S.ADHERENCE.windowDays })
    },
    setDose: async (logId, status) => { patchDb((s) => ({ doseLogs: s.doseLogs.map((l) => (l.id === logId ? { ...l, status } : l)) })); return wait(undefined) },
    add: async (m) => {
      if (!m.name.trim()) return fail('Vui lòng nhập tên thuốc.')
      const id = uid('med'); patchDb((s) => ({ medications: [...s.medications, { ...m, id, active: true }], doseLogs: [{ id: uid('d'), medicationId: id, dateLabel: `Hôm nay • ${m.slot}`, status: 'pending' as const }, ...s.doseLogs] })); return wait(undefined)
    },
  },
  record: {
    list: async (id) => wait(db().records.filter((r) => r.memberId === id)),
    upload: async (id, title) => { if (!title.trim()) return fail('Vui lòng nhập tên tài liệu.'); patchDb((s) => ({ records: [{ id: uid('rec'), memberId: id, title, dateLabel: '02/12/2026', provider: 'Bạn tải lên (mô phỏng)', kind: 'upload' as const, origin: 'user_upload' as const, summary: 'Tài liệu do bạn tải lên, chưa được cơ sở y tế xác minh.' }, ...s.records] })); return wait(undefined) },
  },
  report: {
    get: async (scope) => wait(scope === 'personal'
      ? { id: 'rep-personal', scope, title: 'Báo cáo sức khỏe cá nhân', periodLabel: '26/11 – 02/12/2026', sections: [
          { title: 'Chỉ số đo', lines: ['Nhịp tim nghỉ trung bình 68 bpm (nền 64)', 'Huyết áp mới nhất 128/82 mmHg (nền 119/76)', 'SpO₂ 98%'] },
          { title: 'Giấc ngủ & vận động', lines: ['Ngủ 7g 24p, ngủ sâu 1g 48p', 'Vận động giảm 12% so với tuần trước'] },
          { title: 'Lưu ý', lines: ['Báo cáo tổng hợp dữ liệu theo dõi, không phải chẩn đoán y khoa.'] } ] }
      : { id: 'rep-family', scope, title: 'Báo cáo sức khỏe gia đình', periodLabel: '26/11 – 02/12/2026', sections: [
          { title: 'Bố — Nguyễn Văn Minh', lines: ['Huyết áp sáng 142/88 mmHg, cao hơn nền 128/80', 'Tuân thủ thuốc 93% (26/28 liều)'] },
          { title: 'Mẹ — Trần Thị Lan', lines: ['Chỉ số ổn định; thiếu dữ liệu giấc ngủ đêm qua do hết pin đồng hồ'] },
          { title: 'Lưu ý', lines: ['Chỉ gồm chỉ số các thành viên đã đồng ý chia sẻ.'] } ] }),
    share: async (scope, recipient, days) => { if (!recipient.trim()) return fail('Vui lòng nhập người nhận.'); patchDb((s) => ({ shares: [{ id: uid('sh'), recipient, scope: scope === 'personal' ? 'Báo cáo cá nhân' : 'Báo cáo gia đình', expiry: `${days} ngày` }, ...s.shares] })); return wait(undefined) },
    shares: async () => wait(db().shares),
  },
  consent: {
    list: async () => wait(db().consents),
    set: async (id, granted) => {
      const c = db().consents.find((x) => x.id === id)
      if (c?.required && !granted) return fail('Quyền này cần thiết để thiết bị hoạt động. Hãy ngắt kết nối thiết bị nếu muốn thu hồi.')
      patchDb((s) => ({ consents: s.consents.map((x) => x.id === id ? { ...x, granted } : x) })); return wait(undefined)
    },
    accessLog: async () => wait(db().accessLog),
  },
  notification: {
    list: async () => wait(db().notifications),
    markRead: async (id) => { patchDb((s) => ({ notifications: s.notifications.map((n) => n.id === id ? { ...n, read: true } : n) })); return wait(undefined) },
    markAllRead: async () => { patchDb((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) })); return wait(undefined) },
  },
}
