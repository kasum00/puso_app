/**
 * Dữ liệu giả lập thống nhất (single source of truth) — theo puso_developer_handoff_architecture_spec.md.
 * Không chứa dữ liệu y tế thật.
 */
import type {
  Alert, Appointment, CareTask, Consent, DataAccessLogEntry, Device, DataRequest, Doctor, FamilyMember, FamilyPermission,
  HealthGoal, HealthProfile, HealthRecord, HealthcareProvider, Medication, Notification, PreventionProgram,
  DoseLog, User, AccessScope, ManualMeasurement,
} from '@/types/domain'
import { SCOPES } from '@/services/access/policy'

export const USER: User = {
  id: 'u-minh-anh', fullName: 'Nguyễn Minh Anh', shortName: 'Minh Anh', age: 36, gender: 'Nữ', bloodType: 'O (Rh+)',
  email: 'minhanh.demo@puso.example', phone: '0900 000 001', planName: 'PUSO Gia đình', planPricePerMonth: 249000, role: 'both',
}

export const DEMO_OTP = '123456'
/** Tài khoản mẫu duy nhất của bản demo/offline (dữ liệu giả) — đưa cho ban giám khảo. */
export const DEMO_ACCOUNT = { phone: '0900000001', password: 'Puso@2026' } as const

export const MEMBERS: FamilyMember[] = [
  { id: 'self', relationLabel: 'Của tôi', fullName: 'Nguyễn Minh Anh', age: 36, status: 'stable', statusLabel: 'Đang ổn định', lastSyncMin: 3 },
  { id: 'father', relationLabel: 'Bố', fullName: 'Nguyễn Văn Minh', age: 68, status: 'attention', statusLabel: 'Cần theo dõi', lastSyncMin: 12, phone: '0903 128 456' },
  { id: 'mother', relationLabel: 'Mẹ', fullName: 'Trần Thị Lan', age: 64, status: 'stable', statusLabel: 'Ổn định', lastSyncMin: 8, phone: '0912 345 678' },
]

export const PROFILES: HealthProfile[] = [
  { memberId: 'self', heightCm: 160, weightKg: 52, conditions: [], allergies: [], smoker: false, baselineBp: { sys: 119, dia: 76 }, baselineHr: 64, baselineSleepMin: 438, baselineDeepSleepMin: 92, activityGoalMin: 30 },
  { memberId: 'father', heightCm: 166, weightKg: 70, conditions: ['Tăng huyết áp', 'Rối loạn mỡ máu'], allergies: [], smoker: false, baselineBp: { sys: 128, dia: 80 }, baselineHr: 72, baselineSleepMin: 400, baselineDeepSleepMin: 80, activityGoalMin: 30 },
  { memberId: 'mother', heightCm: 155, weightKg: 54, conditions: [], allergies: [], smoker: false, baselineBp: { sys: 116, dia: 74 }, baselineHr: 68, baselineSleepMin: 425, baselineDeepSleepMin: 88, activityGoalMin: 30 },
]

/** Giá trị đo mới nhất theo từng người (đơn vị chuẩn hoá). */
export interface LatestVitals {
  hr: number; hrNote: string
  sys: number; dia: number; bpTime: string; bpSource: 'watch' | 'cuff' | 'manual'
  spo2: number
  hrv: number
  sleepMin: number; deepSleepMin: number
  steps: number; stepsDeltaPct: number
  tempC: number; stress: number
  freshnessMin: number
  /** Chỉ có khi người dùng nhập tay (không có cảm biến tương ứng trên Watch) */
  weightKg?: number; glucose?: number
  /** Máy chủ: chỉ số nào thực sự có dữ liệu (các trường số còn lại khi đó vô nghĩa). Vắng mặt ở mock = có đủ. */
  have?: Partial<Record<'hr' | 'bp' | 'spo2' | 'hrv' | 'sleep' | 'steps' | 'temp' | 'stress', boolean>>
  stale?: boolean; lastSyncAt?: string | null
  /** Nguồn & thời điểm của từng chỉ số khi khác mặc định (ví dụ số đo nhập tay mới hơn số đo thiết bị) */
  sources?: Partial<Record<'heartRate' | 'spo2' | 'temperature' | 'sleep' | 'weight' | 'glucose', { source: 'watch' | 'cuff' | 'manual'; timeLabel: string }>>
}
export const LATEST: Record<string, LatestVitals> = {
  self: { hr: 72, hrNote: 'Đều', sys: 128, dia: 82, bpTime: '07:15', bpSource: 'cuff', spo2: 98, hrv: 42, sleepMin: 444, deepSleepMin: 108, steps: 4820, stepsDeltaPct: -12, tempC: 36.5, stress: 24, freshnessMin: 5 },
  father: { hr: 76, hrNote: 'Đều', sys: 142, dia: 88, bpTime: '07:15', bpSource: 'cuff', spo2: 97, hrv: 36, sleepMin: 372, deepSleepMin: 70, steps: 3150, stepsDeltaPct: -8, tempC: 36.6, stress: 38, freshnessMin: 12 },
  mother: { hr: 68, hrNote: 'Đều', sys: 118, dia: 76, bpTime: '06:50', bpSource: 'cuff', spo2: 98, hrv: 40, sleepMin: 425, deepSleepMin: 88, steps: 5200, stepsDeltaPct: 3, tempC: 36.4, stress: 22, freshnessMin: 8 },
}

export const DEVICES: Device[] = [
  {
    id: 'dev-watch', name: 'PUSO Watch S2 • 8841', model: 'PUSO Watch S2', connected: true, batteryPct: 84,
    firmware: 'v2.4.1', latestFirmware: 'v2.5.0', lastSyncLabel: '3 phút trước',
    sensors: [
      { id: 'ppg', label: 'Cảm biến nhịp tim quang học (PPG)', ok: true, note: 'Độ chính xác tín hiệu 98%' },
      { id: 'spo2', label: 'Cảm biến SpO₂ ban đêm', ok: true, note: 'Hoạt động ổn định' },
      { id: 'bp', label: 'Ước lượng huyết áp cổ tay', ok: false, note: 'Thiếu dữ liệu hiệu chuẩn 28 ngày' },
      { id: 'ble', label: 'Kết nối Bluetooth LE', ok: true, note: 'Độ trễ thấp • Không mất gói tin' },
    ],
  },
  {
    id: 'dev-cuff', name: 'Vòng đo huyết áp PUSO Cuff', model: 'PUSO Cuff', connected: false, batteryPct: null,
    firmware: 'v1.8.0', lastSyncLabel: '2 ngày trước',
    sensors: [{ id: 'bp', label: 'Cảm biến áp suất', ok: false, note: 'Chưa có kết nối' }],
  },
]

export const ALERTS: Alert[] = [
  { id: 'al-bp-father', memberId: 'father', severity: 'attention', title: 'Huyết áp có xu hướng tăng', detail: 'Mức đo 142/88 mmHg cao hơn nền 14 mmHg trong 3 ngày qua.', timeLabel: '02/12 • 07:15', read: false, state: 'new', readingLabel: '142/88 mmHg', suggestedActions: ['Kiểm tra lại huyết áp', 'Liên hệ bố', 'Đặt lịch khám'] },
  { id: 'al-device-mother', memberId: 'mother', severity: 'attention', title: 'Đồng hồ tạm ngắt kết nối ban đêm', detail: 'Chưa có dữ liệu giấc ngủ đêm qua do đồng hồ hết pin. Không phải cảnh báo y tế.', timeLabel: '02/12 • 06:30', read: false, state: 'new', suggestedActions: ['Nhắc mẹ sạc đồng hồ'] },
  { id: 'al-activity-self', memberId: 'self', severity: 'attention', title: 'Vận động giảm nhẹ 5 ngày qua', detail: 'Đã xem phân tích và thêm mục tiêu đi bộ 30 phút.', timeLabel: '29/11 • 19:20', read: true, state: 'resolved', suggestedActions: [] },
]

export const MEDICATIONS: Medication[] = [
  { id: 'med-amlo', memberId: 'father', name: 'Amlodipine', dose: '5mg', slot: '07:30', mealNote: 'Sau ăn sáng', active: true, purpose: 'Huyết áp' },
  { id: 'med-ator', memberId: 'father', name: 'Atorvastatin', dose: '10mg', slot: '21:00', mealNote: 'Trước khi ngủ', active: true, purpose: 'Mỡ máu' },
]
export const DOSE_LOGS: DoseLog[] = [
  { id: 'd-0207', medicationId: 'med-amlo', dateLabel: 'Hôm nay • 07:30', status: 'taken' },
  { id: 'd-0206', medicationId: 'med-ator', dateLabel: 'Hôm nay • 21:00', status: 'pending' },
  { id: 'd-1201a', medicationId: 'med-amlo', dateLabel: '01/12 • 07:30', status: 'taken' },
  { id: 'd-1201b', medicationId: 'med-ator', dateLabel: '01/12 • 21:00', status: 'taken' },
  { id: 'd-1130a', medicationId: 'med-amlo', dateLabel: '30/11 • 07:30', status: 'missed' },
  { id: 'd-1130b', medicationId: 'med-ator', dateLabel: '30/11 • 21:00', status: 'taken' },
]
/** 26/28 liều trong 14 ngày = 93% (Developer Handoff). */
export const ADHERENCE = { taken: 26, total: 28, windowDays: 14 }

export const CARE_TASKS: CareTask[] = [
  { id: 'ct-self-bp', memberId: 'self', title: 'Đo huyết áp', assignee: 'Bạn', dueLabel: 'Sáng nay', done: false, icon: 'monitor_heart' },
  { id: 'ct-self-walk', memberId: 'self', title: 'Đi bộ 30 phút', assignee: 'Bạn', dueLabel: 'Hôm nay', done: false, icon: 'directions_walk' },
  { id: 'ct-self-med', memberId: 'self', title: 'Uống thuốc đúng giờ', assignee: 'Bạn', dueLabel: '07:30', done: true, icon: 'medication' },
  { id: 'ct-bp-father', memberId: 'father', title: 'Nhắc bố đo lại huyết áp chiều', assignee: 'Minh Anh', dueLabel: '16:00', done: false, icon: 'monitor_heart' },
  { id: 'ct-med-mother', memberId: 'mother', title: 'Nhắc mẹ uống thuốc huyết áp tối', assignee: 'Anh Tuấn', dueLabel: '20:00', done: false, icon: 'medication' },
  { id: 'ct-med-father-am', memberId: 'father', title: 'Bố uống thuốc sáng', assignee: 'Bố', dueLabel: '07:30', done: true, icon: 'medication' },
]

export const PROVIDERS: HealthcareProvider[] = [
  { id: 'hosp-ydp', name: 'BV Đại học Y Dược TP.HCM', address: '215 Hồng Bàng, Phường 11, Quận 5, TP.HCM', distanceKm: 2.4, specialties: ['Tim mạch', 'Thần kinh', 'Nội khoa'], hours: 'Thứ 2 – Thứ 7 • 06:30 – 16:30', phone: '028 3855 4269', connected: true, tagline: 'Tim mạch, Đột quỵ' },
  { id: 'hosp-tamduc', name: 'BV Tim Tâm Đức', address: '4 Nguyễn Lương Bằng, Quận 7, TP.HCM', distanceKm: 5.1, specialties: ['Tim mạch', 'Nội khoa'], hours: 'Thứ 2 – Chủ nhật • 07:00 – 17:00', phone: '028 5411 0000', connected: false, tagline: 'Chuyên sâu Tim mạch & Huyết áp' },
  { id: 'hosp-vientim', name: 'Viện Tim TP.HCM', address: '4 Dương Quang Trung, Quận 10, TP.HCM', distanceKm: 5.6, specialties: ['Tim mạch'], hours: '07:00 – 16:00', phone: '028 3865 1234', connected: true, tagline: 'Tim mạch', unlisted: true, linkedSince: '04/08/2026', readOnly: true },
  { id: 'hosp-115', name: 'BV Nhân dân 115', address: '527 Sư Vạn Hạnh, Quận 10, TP.HCM', distanceKm: 3.2, specialties: ['Thần kinh', 'Cấp cứu đột quỵ'], hours: '24/7', phone: '028 3865 2368', connected: true, tagline: 'Đơn vị Đột quỵ & Thần kinh' },
]
export const DOCTORS: Doctor[] = [
  { id: 'doc-nam', name: 'BS. CKII Lê Hoàng Nam', specialty: 'Tim mạch', hospitalId: 'hosp-ydp', experienceYears: 18, rating: 4.9, languages: ['Tiếng Việt', 'English'], bio: 'Tư vấn và quản lý tăng huyết áp, rối loạn nhịp tim, đánh giá nguy cơ đột quỵ và theo dõi tim mạch dài hạn cho người trung niên và cao tuổi.', feeVnd: 350000, nextSlot: 'Thứ 7, 05/12' },
  { id: 'doc-ha', name: 'TS. BS. Trần Thu Hà', specialty: 'Thần kinh Đột quỵ', hospitalId: 'hosp-115', experienceYears: 15, rating: 4.8, languages: ['Tiếng Việt'], bio: 'Quan tâm phòng ngừa đột quỵ và theo dõi nguy cơ mạch máu não.', feeVnd: 400000, nextSlot: 'Thứ 6, 06/12' },
  { id: 'doc-bao', name: 'ThS. BS. Phạm Quốc Bảo', specialty: 'Nội tổng quát', hospitalId: 'hosp-tamduc', experienceYears: 10, rating: 4.7, languages: ['Tiếng Việt', 'English'], bio: 'Khám sức khỏe tổng quát và quản lý bệnh mạn tính.', feeVnd: 300000, nextSlot: 'Hôm nay, 15:00' },
  { id: 'doc-thuha', name: 'ThS. BS Nguyễn Thu Hà', specialty: 'Nội tổng quát', hospitalId: 'hosp-ydp', experienceYears: 12, rating: 4.8, languages: ['Tiếng Việt'], bio: 'Khám định kỳ và tư vấn dự phòng.', feeVnd: 300000, nextSlot: 'Thứ 4, 16/12' },
]
export const APPOINTMENTS: Appointment[] = [
  { id: 'apt-father-cardio', patientId: 'father', doctorId: 'doc-nam', hospitalId: 'hosp-ydp', dateISO: '2026-12-05', dateLabel: 'Thứ 7, 05/12/2026', time: '09:30', status: 'upcoming', reason: 'Khám Tim mạch định kỳ', note: 'Mang theo hồ sơ huyết áp 30 ngày từ PUSO' },
  { id: 'apt-self-checkup', patientId: 'self', doctorId: 'doc-thuha', hospitalId: 'hosp-ydp', dateISO: '2026-12-16', dateLabel: 'Thứ 4, 16/12/2026', time: '14:00', status: 'pending', reason: 'Khám định kỳ 6 tháng' },
  { id: 'apt-father-1012', patientId: 'father', doctorId: 'doc-nam', hospitalId: 'hosp-ydp', dateISO: '2026-10-12', dateLabel: '12/10/2026', time: '09:00', status: 'completed', reason: 'Khám Tim mạch', note: 'Có kết quả & đơn thuốc' },
  { id: 'apt-self-0804', patientId: 'self', doctorId: 'doc-bao', hospitalId: 'hosp-tamduc', dateISO: '2026-08-04', dateLabel: '04/08/2026', time: '08:00', status: 'completed', reason: 'Xét nghiệm sinh hóa máu định kỳ', note: 'Đã lưu vào Hồ sơ y tế' },
]

export const DATA_REQUESTS: DataRequest[] = [
  { id: 'dr-ydp-father', providerId: 'hosp-ydp', doctorId: 'doc-nam', memberId: 'father', days: 30, status: 'pending', scopes: [{ id: 'bp', label: 'Chỉ số huyết áp & nhịp tim 30 ngày gần nhất', granted: true }, { id: 'meds', label: 'Lịch sử uống thuốc huyết áp', granted: true }] },
]
export const RECORDS: HealthRecord[] = [
  { id: 'rec-lab-1018', memberId: 'self', title: 'Xét nghiệm tổng quát', dateLabel: '18/10/2026', provider: 'BV Đại học Y Dược TP.HCM', kind: 'lab', origin: 'verified_record', summary: 'Kết quả đã được cơ sở y tế xác minh. Chỉ số trong giới hạn tham chiếu của phòng xét nghiệm.' },
  { id: 'rec-rx-father', memberId: 'father', title: 'Đơn thuốc hiện tại', dateLabel: '05/11/2026', provider: 'BV Đại học Y Dược TP.HCM', kind: 'prescription', origin: 'verified_record', summary: 'Amlodipine 5mg, Atorvastatin 10mg theo chỉ định của bác sĩ.' },
  { id: 'rec-bp-manual', memberId: 'self', title: 'Nhật ký huyết áp tự đo', dateLabel: '30/11/2026', provider: 'Người dùng nhập', kind: 'upload', origin: 'user_upload', summary: 'Dữ liệu do bạn nhập thủ công, chưa được cơ sở y tế xác minh.' },
  { id: 'rec-mri-demo', memberId: 'self', title: 'MRI sọ não (tệp mô phỏng)', dateLabel: '12/12/2026', provider: 'Bạn tải lên (mô phỏng)', kind: 'imaging', origin: 'user_upload', summary: 'Tệp ảnh MRI do bạn tải lên, chưa được cơ sở y tế xác minh. Dùng để thử PUSO Brain ở chế độ mô phỏng.' },
]

export const GOALS: HealthGoal[] = [
  { id: 'g-walk', label: 'Đi bộ 30 phút', target: 30, unit: 'phút', progress: 18, done: false },
  { id: 'g-bp', label: 'Đo huyết áp mỗi sáng', target: 7, unit: 'ngày', progress: 5, done: false },
  { id: 'g-sleep', label: 'Ngủ đủ 7 giờ', target: 7, unit: 'đêm', progress: 4, done: false },
]
export const PROGRAM: PreventionProgram = {
  id: 'prog-stroke', name: 'Phòng ngừa đột quỵ', enrolled: false, weekIndex: 3, totalWeeks: 12, baselineBp: '138/86 mmHg',
  actions: [
    { id: 'pa-bp', label: 'Đo huyết áp buổi sáng', done: true },
    { id: 'pa-salt', label: 'Giảm muối trong bữa ăn', done: false },
    { id: 'pa-walk', label: 'Đi bộ nhẹ 30 phút', done: false },
  ],
}

export const CONSENTS: Consent[] = [
  { id: 'c-device', label: 'Dữ liệu từ thiết bị đeo', description: 'Cho phép PUSO đọc nhịp tim, SpO₂, giấc ngủ từ PUSO Watch.', granted: true, expiry: 'Cho đến khi bạn thu hồi', required: true },
  { id: 'c-ai', label: 'Phân tích bằng PUSO AI', description: 'Dùng dữ liệu của bạn để tạo gợi ý. Không thay thế bác sĩ.', granted: true, expiry: 'Cho đến khi bạn thu hồi' },
  { id: 'c-family', label: 'Chia sẻ với người thân', description: 'Cho phép người thân bạn chọn xem các chỉ số được cấp quyền.', granted: true, expiry: 'Cho đến khi bạn thu hồi' },
  { id: 'c-hospital', label: 'Chia sẻ với cơ sở y tế', description: 'Chỉ chia sẻ khi bạn gửi yêu cầu hoặc đồng ý cho từng lần.', granted: false, expiry: '30 ngày' },
]
/** Quyền chia sẻ ban đầu (mô phỏng lựa chọn của Bố/Mẹ). Danh mục phạm vi: services/access/policy.ts */
const scopes = (off: AccessScope[]): FamilyPermission['scopes'] =>
  SCOPES.map((s) => ({ id: s.id, label: s.label, description: s.description, granted: !off.includes(s.id) }))
export const PERMISSIONS: FamilyPermission[] = [
  { memberId: 'father', viewer: 'Minh Anh', scopes: scopes(['records']) },
  { memberId: 'mother', viewer: 'Minh Anh', scopes: scopes(['records', 'meds', 'appointments']) },
]

/** Số đo nhập tay mẫu (nguồn luôn là 'manual'). */
export const MANUAL_MEASUREMENTS: ManualMeasurement[] = [
  { id: 'mm-self-weight-1128', memberId: 'self', metric: 'weight', value: 52.4, unit: 'kg', measuredAt: '2026-11-28T07:00', source: 'manual', createdAt: '2026-11-28T07:02' },
  { id: 'mm-father-weight-1130', memberId: 'father', metric: 'weight', value: 70.5, unit: 'kg', measuredAt: '2026-11-30T06:45', source: 'manual', note: 'Cân ở nhà, buổi sáng', createdAt: '2026-11-30T06:50' },
]
export const ACCESS_LOG: DataAccessLogEntry[] = [
  { id: 'al1', who: 'BS. CKII Lê Hoàng Nam', what: 'Đã xem báo cáo huyết áp 30 ngày', whenLabel: 'Hôm nay • 08:12' },
  { id: 'al2', who: 'Mẹ — Trần Thị Lan', what: 'Đã xem trạng thái sức khỏe tổng quan', whenLabel: 'Hôm qua • 19:40' },
  { id: 'al3', who: 'Bạn (Nguyễn Minh Anh)', what: 'Đã tạo liên kết chia sẻ báo cáo y tế', whenLabel: '28/11/2026 • 10:15' },
]
export const NOTIFICATIONS: Notification[] = [
  { id: 'n-bp', title: 'Huyết áp của Bố tăng nhẹ', body: 'Mức đo 142/88 mmHg lúc 07:15.', timeLabel: '07:15', read: false, category: 'alert', linkTo: '/alerts/al-bp-father', memberId: 'father', scope: 'alerts' },
  { id: 'n-dev', title: 'Đồng hồ của Mẹ ngắt kết nối', body: 'Cần sạc pin để tiếp tục đồng bộ.', timeLabel: '06:30', read: false, category: 'device', linkTo: '/family/mother', memberId: 'mother', scope: 'device' },
  { id: 'n-apt', title: 'Nhắc lịch khám Tim mạch', body: 'Thứ 7, 05/12 • 09:30 cùng Bố.', timeLabel: 'Hôm qua', read: true, category: 'appointment', linkTo: '/appointments', memberId: 'father', scope: 'appointments' },
]
