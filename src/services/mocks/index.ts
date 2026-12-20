import * as S from '@/constants/seed'
import { buildSeries } from '@/utils/series'
import { db, patchDb, useMockDb } from './db'
import { mockRiskProfile } from './riskprofile'
import { mockImaging } from './imaging'
import type { MedicalCardData, Services } from '../interfaces'
import type { LifestyleGoalInfo, LifestyleGoalInput, LifestyleReminderInfo, LifestyleReminderInput, ActivityLogInput, EntryPatchInput, HabitLogInput, MealLogInput, StressLogInput, RelaxationLogInput, SocialLogInput, SubstanceLogInput, LifestyleEntryInfo, LifestylePillar, LifestyleSummaryInfo, PillarState, SleepLogInput, AccessScope, ManualMeasurement, ManualMetric, MemberId, MetricKey, MetricPoint, RiskAssessment, ReportSection, HealthProfile } from '@/types/domain'
import type { LatestVitals } from '@/constants/seed'
import {
  AccessDeniedError, PRESETS, SCOPES, canAccess, filterAlerts, filterAppointments, filterNotifications, filterTasks, redactMember, scopeLabel,
} from '@/services/access/policy'
import { DEMO_NOW, MANUAL_METRICS, fmtManualValue, fmtMeasuredAt, unitOf, validateManual } from '@/utils/manualMetrics'
import type { ManualInput } from '@/utils/manualMetrics'
import { fmtSleep } from '@/utils/format'
import { askGeminiDirect } from '@/services/ai/geminiDirect'
import { findAccount, hashPassword, loadSnapshot, newSalt, saveAccount, saveSnapshot } from './accountStore'
import type { StoredAccount } from './accountStore'

export const latencyMs = { value: import.meta.env?.MODE === 'test' ? 0 : 180 }
const wait = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), latencyMs.value))
const fail = (msg: string) => new Promise<never>((_, rej) => setTimeout(() => rej(new Error(msg)), latencyMs.value))
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`
const must = <T,>(v: T | undefined, msg: string): T => { if (v === undefined) throw new Error(msg); return v }

/* ───────── Thực thi quyền ở SERVICE LEVEL (mô phỏng cho backend) ───────── */
const can = (m: MemberId, s: AccessScope) => canAccess(db().permissions, m, s)
/** Từ chối bằng lỗi có mã PERMISSION_DENIED; UI hiển thị trạng thái "Không có quyền". */
const guard = (m: MemberId, s: AccessScope) => { if (!can(m, s)) throw new AccessDeniedError(m, s) }
const knownMember = (m: MemberId) => must(db().members.find((x) => x.id === m), 'Không tìm thấy người thân')

const riskFor = (id: MemberId): RiskAssessment => {
  if (db().blank && id === 'self') return { memberId: id, status: 'insufficient_data', level: 'insufficient', levelLabel: 'Chưa đủ dữ liệu', assessedOn: '', summary: 'Bạn chưa có số đo nào nên PUSO chưa thể đánh giá nguy cơ. Hãy nhập số đo hoặc kết nối thiết bị để bắt đầu.', missingData: ['Huyết áp', 'Nhịp tim', 'SpO₂', 'Giấc ngủ'], completeness: 0, factors: [], trend: [] }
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

/* ───────── Số đo nhập tay ───────── */
const minusMin = (iso: string, min: number) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - min); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }
const manualOf = (m: MemberId, metric?: ManualMetric) =>
  db().manualMeasurements.filter((x) => x.memberId === m && (!metric || x.metric === metric)).sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
const today = DEMO_NOW.slice(0, 10)

/** Gộp số đo nhập tay MỚI HƠN số đo thiết bị vào "giá trị mới nhất", có ghi rõ nguồn. */
function latestWithManual(m: MemberId): LatestVitals {
  const base = structuredClone(db().blank && m === 'self' ? BLANK_LATEST : must(S.LATEST[m], 'Không có dữ liệu'))
  const out: LatestVitals = { ...base, sources: {} }
  const deviceAt = { bp: `${today}T${base.bpTime}`, other: minusMin(DEMO_NOW, base.freshnessMin), sleep: `${today}T06:09` }
  const newest = (metric: ManualMetric) => manualOf(m, metric)[0]
  const bp = newest('bloodPressure')
  if (bp && bp.measuredAt > deviceAt.bp) { out.sys = bp.value; out.dia = bp.value2 ?? out.dia; out.bpTime = fmtMeasuredAt(bp.measuredAt).replace('Hôm nay • ', ''); out.bpSource = 'manual'; if (bp.pulse && bp.measuredAt > deviceAt.other) { out.hr = bp.pulse; out.sources!.heartRate = { source: 'manual', timeLabel: fmtMeasuredAt(bp.measuredAt) } } }
  const apply = (metric: 'heartRate' | 'spo2' | 'temperature' | 'sleep', key: 'hr' | 'spo2' | 'tempC' | 'sleepMin', since: string) => {
    const x = newest(metric); if (x && x.measuredAt > since) { out[key] = x.value; out.sources![metric] = { source: 'manual', timeLabel: fmtMeasuredAt(x.measuredAt) } }
  }
  apply('heartRate', 'hr', deviceAt.other); apply('spo2', 'spo2', deviceAt.other); apply('temperature', 'tempC', deviceAt.other); apply('sleep', 'sleepMin', deviceAt.sleep)
  if (out.have) { // tài khoản mới: chỉ số nào có số đo nhập tay thì mới "có dữ liệu"
    if (out.bpSource === 'manual' && bp) out.have.bp = true
    for (const [metric, key] of [['heartRate', 'hr'], ['spo2', 'spo2'], ['temperature', 'temp'], ['sleep', 'sleep']] as const) if (out.sources?.[metric]) out.have[key] = true
  }
  const w = newest('weight'); if (w) { out.weightKg = w.value; out.sources!.weight = { source: 'manual', timeLabel: fmtMeasuredAt(w.measuredAt) } }
  const g = newest('glucose'); if (g) { out.glucose = g.value; out.sources!.glucose = { source: 'manual', timeLabel: fmtMeasuredAt(g.measuredAt) } }
  return out
}
const seriesMetric: Partial<Record<MetricKey, ManualMetric>> = { bloodPressure: 'bloodPressure', heartRate: 'heartRate', spo2: 'spo2', sleep: 'sleep', temperature: 'temperature' }
function mergeManual(pts: MetricPoint[], list: ManualMeasurement[], hourly: boolean): MetricPoint[] {
  for (const x of [...list].reverse()) { // cũ → mới, bản mới nhất trong cùng ô sẽ thắng
    const [d, t] = x.measuredAt.split('T'); const [, mo, da] = d.split('-')
    if (hourly && d !== today) continue
    const label = hourly ? `${t.slice(0, 2)}:00` : `${da}/${mo}`
    const p = pts.find((y) => y.label === label); if (!p) continue
    p.value = x.value; if (x.value2 !== undefined) p.value2 = x.value2; p.source = 'manual'
  }
  return pts
}
const toMeasurement = (memberId: MemberId, metric: ManualMetric, i: ManualInput, id = uid('mm'), createdAt = DEMO_NOW): ManualMeasurement => ({
  id, memberId, metric, value: i.value, unit: MANUAL_METRICS[metric].unit, measuredAt: i.measuredAt, source: 'manual', createdAt,
  ...(metric === 'bloodPressure' ? { value2: i.value2, ...(i.pulse !== undefined ? { pulse: i.pulse } : {}) } : {}),
  ...(metric === 'glucose' && i.context ? { context: i.context } : {}),
  ...(i.note?.trim() ? { note: i.note.trim() } : {}),
})
const validationError = (metric: ManualMetric, i: ManualInput) => { const e = validateManual(metric, i); const first = Object.values(e)[0]; return first ? new Error(first) : null }

/* ───────── Báo cáo được tạo động — chỉ chứa phạm vi được phép ───────── */
function memberReport(m: MemberId): ReportSection {
  const mem = redactMember(knownMember(m), db().permissions); const excluded: AccessScope[] = []
  const lines: string[] = []
  const l = S.LATEST[m]; const p = profileOf(m)
  if (can(m, 'vitals') && l && p) {
    const v = latestWithManual(m)
    lines.push(`Huyết áp mới nhất ${v.sys}/${v.dia} mmHg (nền ${p.baselineBp.sys}/${p.baselineBp.dia})${v.bpSource === 'manual' ? ' — người dùng nhập' : ''}`, `Nhịp tim ${v.hr} bpm • SpO₂ ${v.spo2}% • Ngủ ${fmtSleep(v.sleepMin)}`)
    const man = manualOf(m); if (man.length) lines.push(`${man.length} số đo nhập tay (chưa xác minh), gần nhất: ${MANUAL_METRICS[man[0].metric].short} ${fmtManualValue(man[0])} ${unitOf(man[0].metric)}`.trim())
  } else excluded.push('vitals')
  if (can(m, 'meds')) {
    const meds = db().medications.filter((x) => x.memberId === m && x.active)
    lines.push(meds.length ? `Thuốc đang dùng: ${meds.map((x) => `${x.name} ${x.dose}`).join(', ')}` : 'Chưa ghi nhận thuốc đang dùng')
  } else excluded.push('meds')
  if (can(m, 'appointments')) {
    const a = db().appointments.filter((x) => x.patientId === m && (x.status === 'upcoming' || x.status === 'pending')).sort((x, y) => x.dateISO.localeCompare(y.dateISO))[0]
    lines.push(a ? `Lịch khám tiếp theo: ${a.dateLabel} • ${a.time}` : 'Chưa có lịch khám sắp tới')
  } else excluded.push('appointments')
  if (can(m, 'alerts')) { const open = db().alerts.filter((x) => x.memberId === m && x.state !== 'resolved'); lines.push(open.length ? `${open.length} cảnh báo chưa xử lý: ${open.map((x) => x.title).join('; ')}` : 'Không có cảnh báo chưa xử lý') } else excluded.push('alerts')
  if (!can(m, 'summary')) excluded.push('summary')
  return { title: `${mem.relationLabel} — ${mem.fullName}`, lines, memberId: m, status: mem.status, statusLabel: mem.statusLabel, excluded }
}

/** Tài khoản do người dùng tự đăng ký (danh tính + băm mật khẩu) lưu ở accountStore; dữ liệu sức khỏe không lưu ở đó. */
let pendingPassword = ''
const normId = (v: string) => (v.includes('@') ? v.trim().toLowerCase() : v.replace(/[\s.-]/g, '').replace(/^\+84/, '0'))
const ageOf = (iso: string): number | undefined => { const d = new Date(iso); if (!iso || Number.isNaN(d.getTime())) return undefined; const n = new Date(DEMO_NOW); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a -= 1; return a >= 0 && a < 130 ? a : undefined }

const BLANK_LATEST: LatestVitals = {
  hr: 0, hrNote: '', sys: 0, dia: 0, bpTime: '', bpSource: 'manual', spo2: 0, hrv: 0, sleepMin: 0, deepSleepMin: 0, steps: 0, stepsDeltaPct: 0, tempC: 0, stress: 0, freshnessMin: 0,
  have: { hr: false, bp: false, spo2: false, hrv: false, sleep: false, steps: false, temp: false, stress: false }, stale: true, lastSyncAt: null,
}
/** Hồ sơ nền của một thành viên; tài khoản mới chỉ có hồ sơ của chính mình, dựng từ những gì người dùng đã nhập. */
function profileOf(id: MemberId) {
  if (db().blank) {
    if (id !== 'self') return undefined
    const b = db().account?.body
    return { memberId: 'self', heightCm: Number(b?.height) || 0, weightKg: Number(b?.weight) || 0, conditions: b?.conditions ?? [], allergies: [] as string[], smoker: false,
      baselineBp: { sys: 120, dia: 80 }, baselineHr: 70, baselineSleepMin: 420, baselineDeepSleepMin: 90, activityGoalMin: 30 } as HealthProfile
  }
  return S.PROFILES.find((x) => x.memberId === id)
}
/** Dữ liệu trống hoàn toàn cho tài khoản vừa đăng ký — người dùng tự nhập từ đầu. */
/** Lưu dữ liệu của tài khoản đăng ký đang dùng (nếu có) trước khi chuyển sang tài khoản khác. */
function snapshotBlank() {
  const st = db(); if (!st.blank || !st.account?.phone) return
  const { reset: _r, ...rest } = st as unknown as Record<string, unknown>; void _r
  saveSnapshot(normId(st.account.phone), rest)
}
function restoreSnapshot(r: { phone: string }): boolean {
  const snap = loadSnapshot(normId(r.phone)); if (!snap || !snap.blank) return false
  patchDb(snap as never); return true
}
function startBlank(acc: { fullName: string; phone: string; email: string }) {
  patchDb({
    blank: true, account: { fullName: acc.fullName, phone: acc.phone, ...(acc.email ? { email: acc.email } : {}) },
    members: [{ id: 'self', relationLabel: 'Của tôi', fullName: acc.fullName, age: 0, status: 'stable', statusLabel: 'Chưa có dữ liệu', lastSyncMin: 0 }],
    devices: [], alerts: [], medications: [], doseLogs: [], tasks: [], appointments: [], records: [], goals: [], notifications: [], manualMeasurements: [],
    shares: [], connectedProviderIds: [], dataRequests: [], accessLog: [], permissions: [], accessRequests: [],
    consents: S.CONSENTS.map((c) => ({ ...c, granted: false })),
  })
  applyUser()
}

const DEFAULT_USER = structuredClone(S.USER)
/**
 * Đồng bộ đối tượng người dùng dùng chung (S.USER) với phiên hiện tại: tài khoản mẫu = hồ sơ mẫu;
 * tài khoản tự đăng ký = tên/số/email/chỉ số cơ thể người dùng đã nhập (các màn đọc USER trực tiếp sẽ hiện đúng).
 */
function applyUser() {
  Object.assign(S.USER, DEFAULT_USER)
  const a = db().account
  if (!a || !db().blank) return
  const b = a.body; const fullName = a.fullName || DEFAULT_USER.fullName
  Object.assign(S.USER, { fullName, shortName: fullName.split(/\s+/).pop() ?? fullName, phone: a.phone ?? '', email: a.email ?? '',
    age: (b ? ageOf(b.birthDate) : undefined) ?? 0, gender: b?.sex ?? DEFAULT_USER.gender, bloodType: b?.blood ?? 'Chưa rõ', planName: 'dùng thử', planPricePerMonth: 0 })
}
function currentUser(): typeof S.USER { applyUser(); return S.USER }
applyUser()

export const mockServices: Services = {
  auth: {
    changePassword: async () => wait(undefined),
    requestDeletion: async () => wait({ scheduledFor: '' }),
    getSession: async () => { const id = db().sessionUserId; return wait(id ? { user: currentUser() } : null) },
    login: async (login, pw) => {
      const id = normId(login)
      if (id === S.DEMO_ACCOUNT.phone && pw === S.DEMO_ACCOUNT.password) {
        snapshotBlank()
        if (db().blank) useMockDb.getState().reset() // quay về bộ dữ liệu mẫu đầy đủ
        patchDb({ sessionUserId: S.USER.id, account: null, blank: false }); return wait({ user: currentUser() })
      }
      const r = findAccount(id)
      if (r && (await hashPassword(pw, r.salt)) === r.hash) {
        if (!db().blank || db().account?.phone !== r.phone) { snapshotBlank(); if (!restoreSnapshot(r)) startBlank(r) }
        patchDb({ sessionUserId: S.USER.id }); return wait({ user: currentUser() })
      }
      return fail('Sai số điện thoại hoặc mật khẩu. Hãy kiểm tra lại.')
    },
    register: async (input) => {
      const i = input as { fullName?: string; phone?: string; email?: string; password?: string } | undefined
      pendingPassword = i?.password ?? ''
      patchDb({ pendingOtp: true, pendingAccount: i?.fullName && i?.phone ? { fullName: i.fullName.trim(), phone: i.phone.trim(), email: (i.email ?? '').trim() } : null })
      return wait({ otpSent: true as const })
    },
    verifyOtp: async (code) => {
      if (code !== S.DEMO_OTP) return fail('Mã OTP chưa đúng. Mã demo là 123456.')
      const pa = db().pendingAccount
      if (pa && pendingPassword) {
        const salt = newSalt()
        const rec: StoredAccount = { id: normId(pa.phone), fullName: pa.fullName, phone: pa.phone, email: pa.email, salt, hash: await hashPassword(pendingPassword, salt) }
        snapshotBlank(); saveAccount(rec); startBlank(rec)
      }
      pendingPassword = ''
      patchDb({ pendingOtp: false, sessionUserId: S.USER.id, pendingAccount: null }); return wait(undefined)
    },
    resendOtp: async () => wait(undefined),
    logout: async () => { patchDb({ sessionUserId: null }); return wait(undefined) },
  },
  access: {
    getAccess: async (m) => { knownMember(m); return wait({ memberId: m, scopes: Object.fromEntries(SCOPES.map((s) => [s.id, can(m, s.id)])) as Record<AccessScope, boolean> }) },
    resolveOwner: async (kind, id) => {
      const s = db()
      const owner = kind === 'alert' ? s.alerts.find((a) => a.id === id)?.memberId
        : kind === 'record' ? s.records.find((r) => r.id === id)?.memberId
          : kind === 'appointment' ? s.appointments.find((a) => a.id === id)?.patientId
            : s.medications.find((m) => m.id === s.doseLogs.find((l) => l.id === id)?.medicationId)?.memberId
      return wait(owner ?? null)
    },
  },
  user: {
    getProfile: async (id) => {
      const p = structuredClone(must(profileOf(id), 'Không tìm thấy hồ sơ'))
      guard(id, 'vitals') // mức nền dùng cho biểu đồ thuộc phạm vi chỉ số
      if (!can(id, 'records')) { p.conditions = []; p.allergies = [] } // bệnh nền/dị ứng thuộc hồ sơ bệnh án
      return wait(p)
    },
    saveOnboarding: async (input) => {
      const d = input as { sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string; conditions: string[]; consents: { vitals: boolean; ai: boolean } }
      if (db().blank) patchDb((st) => ({
        account: { ...(st.account ?? {}), body: { sex: d.sex, birthDate: d.birthDate, height: d.height, weight: d.weight, blood: d.blood, conditions: d.conditions ?? [] } },
        members: st.members.map((m) => (m.id === 'self' ? { ...m, age: ageOf(d.birthDate) ?? m.age } : m)),
        consents: st.consents.map((c) => (c.id === 'c-device' ? { ...c, granted: !!d.consents?.vitals } : c.id === 'c-ai' ? { ...c, granted: !!d.consents?.ai } : c)),
      }))
      applyUser(); return wait(undefined)
    },
    getBody: async () => {
      const bd = db().blank ? db().account?.body : undefined
      if (db().blank) return wait({ sex: bd?.sex ?? S.USER.gender, birthDate: bd?.birthDate ?? '', height: bd?.height ?? '', weight: bd?.weight ?? '', blood: bd?.blood ?? 'Chưa rõ' })
      const p = must(profileOf('self'), 'Không tìm thấy hồ sơ'); return wait({ sex: S.USER.gender, birthDate: '1990-01-01', height: String(p.heightCm), weight: String(p.weightKg), blood: S.USER.bloodType || 'Chưa rõ' })
    },
    saveBody: async () => wait(undefined),
    updateProfile: async (id, patch) => { if (id !== 'self') return fail('Chỉ có thể sửa hồ sơ của chính bạn.'); return wait({ ...must(profileOf(id), 'Không tìm thấy hồ sơ'), ...patch }) },
  },
  health: {
    getLatest: async (id) => { guard(id, 'vitals'); return wait(latestWithManual(id)) },
    getSeries: async (id, metric, range) => {
      guard(id, 'vitals')
      const l = latestWithManual(id); const p = must(profileOf(id), 'Không có hồ sơ')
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
      const mm = seriesMetric[metric]
      const pts = mm ? mergeManual(mk(), manualOf(id, mm), range === '1d') : mk()
      return wait(db().blank && id === 'self' ? pts.filter((x) => x.source === 'manual') : pts)
    },
    listManual: async (id, metric) => { guard(id, 'vitals'); return wait(manualOf(id, metric)) },
    addManual: async (id, metric, input) => {
      knownMember(id); guard(id, 'vitals')
      const err = validationError(metric, input); if (err) return fail(err.message)
      const m = toMeasurement(id, metric, input)
      patchDb((s) => ({ manualMeasurements: [m, ...s.manualMeasurements] })); return wait(m)
    },
    updateManual: async (mid, input) => {
      const cur = db().manualMeasurements.find((x) => x.id === mid); if (!cur) return fail('Không tìm thấy số đo.')
      guard(cur.memberId, 'vitals')
      const err = validationError(cur.metric, input); if (err) return fail(err.message)
      const next = { ...toMeasurement(cur.memberId, cur.metric, input, cur.id, cur.createdAt), updatedAt: DEMO_NOW }
      patchDb((s) => ({ manualMeasurements: s.manualMeasurements.map((x) => (x.id === mid ? next : x)) })); return wait(next)
    },
    deleteManual: async (mid) => {
      const cur = db().manualMeasurements.find((x) => x.id === mid); if (!cur) return fail('Không tìm thấy số đo.')
      guard(cur.memberId, 'vitals')
      patchDb((s) => ({ manualMeasurements: s.manualMeasurements.filter((x) => x.id !== mid) })); return wait(undefined)
    },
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
    listMembers: async () => wait(db().members.map((m) => redactMember(m, db().permissions))),
    getMember: async (id) => wait(redactMember(knownMember(id), db().permissions)),
    invite: async ({ name, relation, contact }) => {
      if (!name.trim() || !contact.trim()) return fail('Vui lòng nhập đủ tên và liên hệ.')
      patchDb((s) => ({ notifications: [{ id: uid('n'), title: 'Đã gửi lời mời (mô phỏng)', body: `${name} (${relation}) • ${contact}`, timeLabel: 'Vừa xong', read: false, category: 'system' as const }, ...s.notifications] }))
      return wait(undefined)
    },
    getPermissions: async (id) => wait(must(db().permissions.find((p) => p.memberId === id), 'Chưa có quyền chia sẻ')),
    setPermission: async (id, scope, granted) => {
      must(db().permissions.find((p) => p.memberId === id), 'Chưa có quyền chia sẻ')
      patchDb((s) => ({
        permissions: s.permissions.map((p) => p.memberId === id ? { ...p, scopes: p.scopes.map((x) => x.id === scope ? { ...x, granted } : x) } : p),
        accessRequests: granted ? s.accessRequests.filter((r) => !(r.memberId === id && r.scope === scope)) : s.accessRequests,
      }))
      return wait(undefined)
    },
    applyPreset: async (id, presetId) => {
      const preset = PRESETS.find((p) => p.id === presetId); if (!preset) return fail('Mức quyền không hợp lệ.')
      patchDb((s) => ({
        permissions: s.permissions.map((p) => p.memberId === id ? { ...p, scopes: p.scopes.map((x) => ({ ...x, granted: preset.scopes.includes(x.id as AccessScope) })) } : p),
        accessRequests: s.accessRequests.filter((r) => !(r.memberId === id && preset.scopes.includes(r.scope))),
      }))
      return wait(undefined)
    },
    requestAccess: async (id, scope) => {
      const m = knownMember(id)
      if (can(id, scope)) return wait(undefined)
      if (db().accessRequests.some((r) => r.memberId === id && r.scope === scope)) return wait(undefined)
      patchDb((s) => ({
        accessRequests: [...s.accessRequests, { id: uid('ar'), memberId: id, scope, status: 'pending' as const, createdLabel: 'Vừa xong' }],
        notifications: [{ id: uid('n'), title: 'Đã gửi yêu cầu cấp quyền (mô phỏng)', body: `Yêu cầu xem "${scopeLabel(scope).toLowerCase()}" đang chờ ${m.relationLabel} đồng ý.`, timeLabel: 'Vừa xong', read: false, category: 'system' as const }, ...s.notifications],
      }))
      return wait(undefined)
    },
    listAccessRequests: async () => wait(db().accessRequests),
    listTasks: async () => wait(filterTasks(db().tasks, db().permissions)),
    toggleTask: async (id) => {
      const t = db().tasks.find((x) => x.id === id); if (!t) return fail('Không tìm thấy việc chăm sóc.'); guard(t.memberId, 'summary')
      patchDb((s) => ({ tasks: s.tasks.map((x) => x.id === id ? { ...x, done: !x.done } : x) })); return wait(undefined)
    },
    addTask: async (t) => { guard(t.memberId, 'summary'); patchDb((s) => ({ tasks: [{ ...t, id: uid('ct'), done: false }, ...s.tasks] })); return wait(undefined) },
    listInvitations: async () => wait([]), respondInvitation: async () => wait(undefined), cancelInvitation: async () => wait(undefined), removeMember: async () => wait(undefined),
    listGrants: async () => wait([]), setGrant: async () => wait(undefined), applyGrantPreset: async () => wait(undefined), revokeGrant: async () => wait(undefined),
    listIncomingRequests: async () => wait([]), respondRequest: async () => wait(undefined),
    sendNudge: async (id) => {
      const m = knownMember(id)
      patchDb((s) => ({ notifications: [{ id: uid('n'), title: 'Đã gửi nhắc đo (mô phỏng)', body: `Nhắc ${m.relationLabel} đo huyết áp.`, timeLabel: 'Vừa xong', read: false, category: 'system' as const }, ...s.notifications] }))
      return wait(undefined)
    },
    // Phase 35 chỉ có ở chế độ máy chủ: mock không bịa yêu cầu của người thân.
    listCareRequests: async () => wait([]), sendCareRequest: async () => wait(undefined), answerCareRequest: async () => wait(undefined), cancelCareRequest: async () => wait(undefined),
  },
  risk: {
    get: async (id) => { guard(id, 'insights'); return wait(riskFor(id)) },
    getPrograms: async () => wait({ program: db().program, goals: db().goals }),
    enroll: async () => { patchDb((s) => ({ program: { ...s.program, enrolled: true } })); return wait(undefined) },
    toggleProgramAction: async (id) => { patchDb((s) => ({ program: { ...s.program, actions: s.program.actions.map((a) => a.id === id ? { ...a, done: !a.done } : a) } })); return wait(undefined) },
    addGoal: async (g) => { patchDb((s) => ({ goals: [...s.goals, { ...g, id: uid('g'), done: false }] })); return wait(undefined) },
    advanceGoal: async (id) => { patchDb((s) => ({ goals: s.goals.map((g) => g.id === id ? { ...g, progress: Math.min(g.target, g.progress + 1), done: g.progress + 1 >= g.target } : g) })); return wait(undefined) },
  },
  ai: {
    getInsight: async (id) => {
      guard(id, 'insights')
      const copy = id === 'father'
        ? { title: 'Huyết áp buổi sáng tăng nhẹ', body: 'Huyết áp buổi sáng của bố tăng nhẹ 3 ngày gần đây.', advice: 'Bạn có thể gọi nhắc bố đo lại sau khi nghỉ ngơi.' }
        : id === 'mother'
          ? { title: 'Thiếu dữ liệu giấc ngủ đêm qua', body: 'Đồng hồ của mẹ hết pin nên chưa có dữ liệu giấc ngủ đêm qua. Các chỉ số khác gần mức nền.', advice: 'Bạn có thể nhắc mẹ sạc đồng hồ trước khi ngủ.' }
          : { title: 'Vận động giảm nhẹ', body: 'Mức vận động của bạn giảm nhẹ trong 5 ngày gần đây.', advice: 'Duy trì thói quen đi bộ có thể giúp cải thiện sức khỏe tổng thể.' }
      return wait({ id: `ins-${id}`, memberId: id, ...copy, disclaimer: 'Gợi ý từ PUSO AI chỉ mang tính tham khảo, không thay thế bác sĩ.' })
    },
    ask: async (prompt) => {
      const q = prompt.toLowerCase()
      // AI không được dùng dữ liệu người thân khi người dùng không có quyền (mô phỏng guardrail phía server).
      const word = (w: string) => new RegExp(`(^|[^\\p{L}])(${w})($|[^\\p{L}])`, 'u').test(q)
      const target: MemberId | null = word('bố|cha') ? 'father' : word('mẹ|má') ? 'mother' : null
      if (target && !(can(target, 'vitals') && can(target, 'insights'))) {
        const m = knownMember(target)
        return wait({ id: uid('ai'), text: `Mình không thể trả lời về sức khỏe của ${m.relationLabel} vì ${m.relationLabel} chưa chia sẻ chỉ số và đánh giá sức khỏe với bạn. Bạn có thể gửi yêu cầu cấp quyền; ${m.relationLabel} sẽ quyết định có đồng ý hay không.`, links: [{ label: `Mở hồ sơ ${m.relationLabel}`, to: `/family/${target}` }] })
      }
      // Bản APK offline (VITE_GEMINI_DIRECT=true): trả lời bằng Gemini gọi trực tiếp từ app; chỉ gửi số liệu ẩn danh làm tròn của chính người dùng, không bao giờ tên/SĐT.
      if (import.meta.env.VITE_GEMINI_DIRECT === 'true') { const v = target ? undefined : latestWithManual('self'); return askGeminiDirect(prompt, v && v.sys > 0 && v.hr > 0 && v.spo2 > 0 ? { sys: v.sys, dia: v.dia, hr: v.hr, spo2: v.spo2 } : undefined) }
      const out = target === 'father' ? { text: `Huyết áp sáng nay của bố là ${latestWithManual('father').sys}/${latestWithManual('father').dia} mmHg, cao hơn mức nền 128/80 mmHg trong 3 ngày liên tiếp. Bạn có thể nhắc bố nghỉ ngơi 5 phút rồi đo lại. Đây là thông tin tham khảo, không thay thế bác sĩ.`, links: [...(can('father', 'alerts') ? [{ label: 'Xem chi tiết cảnh báo', to: '/alerts/al-bp-father' }] : []), { label: 'Hồ sơ của bố', to: '/family/father' }] }
        : target === 'mother' ? { text: 'Các chỉ số tim mạch gần đây của mẹ gần mức nền cá nhân. Đêm qua chưa có dữ liệu giấc ngủ vì đồng hồ hết pin — thiếu dữ liệu không có nghĩa là mọi thứ đều ổn. Đây là thông tin tham khảo, không thay thế bác sĩ.', links: [{ label: 'Hồ sơ của mẹ', to: '/family/mother' }] }
          : q.includes('làm gì') || q.includes('hôm nay') ? { text: 'Hôm nay bạn có thể: đo lại huyết áp vào chiều sau khi nghỉ 5 phút, đi bộ nhẹ 30 phút và uống thuốc đúng giờ nếu bác sĩ đã kê. Các chỉ số của bạn hiện ổn định so với mức nền, nhưng điều này không đảm bảo sức khỏe hoàn toàn tốt.', links: [{ label: 'Xem kế hoạch sức khỏe', to: '/plan' }] }
            : q.includes('huyết áp') ? { text: `Huyết áp gần nhất của bạn là ${latestWithManual('self').sys}/${latestWithManual('self').dia} mmHg, mức nền của bạn là 119/76 mmHg. Đây là thông tin tham khảo, không phải chẩn đoán. Bạn có thể đo lại sau khi nghỉ 5 phút. Nếu có dấu hiệu bất thường như đau đầu dữ dội, tê yếu tay chân, hãy liên hệ cơ sở y tế.`, links: [{ label: 'Xem chi tiết huyết áp', to: '/health/vitals/bloodPressure' }] }
              : q.includes('ngủ') ? { text: 'Đêm qua bạn ngủ 7g 24p, ngủ sâu 1g 48p, nhỉnh hơn mức nền 7g 18p. PUSO AI không thay thế tư vấn của bác sĩ.', links: [{ label: 'Xem phân tích giấc ngủ', to: '/health/vitals/sleep' }] }
                : q.includes('đột quỵ') ? { text: 'PUSO hiện hiển thị đánh giá nguy cơ ở mức thấp dựa trên dữ liệu gần đây. Đây không phải chẩn đoán và không đồng nghĩa với không có nguy cơ. Nếu bạn có dấu hiệu đột ngột như méo miệng, yếu liệt một bên, nói khó, hãy gọi cấp cứu ngay.', links: [{ label: 'Xem hồ sơ nguy cơ', to: '/health/risk' }] }
                  : { text: 'Mình có thể giải thích các chỉ số gần đây của bạn, nhưng không thay thế bác sĩ. Bạn muốn hỏi về huyết áp, giấc ngủ hay nguy cơ đột quỵ?' }
      return wait({ id: uid('ai'), ...out })
    },
  },
  alert: {
    list: async () => wait(filterAlerts(db().alerts, db().permissions)),
    get: async (id) => { const a = must(db().alerts.find((x) => x.id === id), 'Không tìm thấy cảnh báo'); guard(a.memberId, 'alerts'); return wait(a) },
    setState: async (id, state) => { const a = must(db().alerts.find((x) => x.id === id), 'Không tìm thấy cảnh báo'); guard(a.memberId, 'alerts'); patchDb((s) => ({ alerts: s.alerts.map((x) => x.id === id ? { ...x, state, read: true } : x) })); return wait(undefined) },
    markRead: async (id) => { const a = must(db().alerts.find((x) => x.id === id), 'Không tìm thấy cảnh báo'); guard(a.memberId, 'alerts'); patchDb((s) => ({ alerts: s.alerts.map((x) => x.id === id ? { ...x, read: true } : x) })); return wait(undefined) },
  },
  emergency: {
    getEvent: async () => wait(db().emergency),
    start: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'countdown', startedAt: '08:36', timeline: [{ time: '08:36', text: 'Bắt đầu đếm ngược SOS (mô phỏng)' }] } })); return wait(undefined) },
    cancel: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'cancelled', timeline: [...s.emergency.timeline, { time: '08:36', text: 'Bạn đã hủy SOS' }] } })); return wait(undefined) },
    activate: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'active', timeline: [...s.emergency.timeline, { time: '08:36', text: 'Kích hoạt SOS & ghi nhận vị trí mẫu (mô phỏng — chưa gửi đi đâu)' }, { time: '08:37', text: 'Thông báo mô phỏng tới Bố (Nguyễn Văn Minh) — chưa gửi thật' }] } })); return wait(undefined) },
    complete: async () => { patchDb((s) => ({ emergency: { ...s.emergency, state: 'completed' } })); return wait(undefined) },
    reset: async () => { patchDb({ emergency: { id: 'em-demo', startedAt: '', state: 'idle', simulated: true, timeline: [] } }); return wait(undefined) },
    getMedicalCard: async (id) => {
      const m = knownMember(id); guard(id, 'sos')
      const p = must(profileOf(id), 'Không tìm thấy hồ sơ')
      const contacts: Record<string, MedicalCardData['contact']> = {
        ...(db().blank ? {} : { self: { name: 'Nguyễn Văn Minh', relation: 'Bố', phone: '0903 128 456' } }),
        father: { name: currentUser().fullName, relation: 'Con gái', phone: currentUser().phone }, mother: { name: currentUser().fullName, relation: 'Con gái', phone: currentUser().phone },
      }
      const card: MedicalCardData = {
        memberId: id, fullName: m.fullName, age: m.age, sex: db().blank ? (db().account?.body?.sex ?? 'Nữ') : id === 'father' ? 'Nam' : 'Nữ', bloodType: db().blank ? (db().account?.body?.blood ?? 'Chưa rõ') : id === 'self' ? S.USER.bloodType : 'Chưa khai báo',
        conditions: p.conditions, allergies: p.allergies,
        medications: db().medications.filter((x) => x.memberId === id && x.active).map((x) => `${x.name} ${x.dose} (${x.slot}, ${x.mealNote.toLowerCase()})`),
        contact: contacts[id] ?? null,
      }
      return wait(card)
    },
  },
  appointment: {
    providers: async () => wait(S.PROVIDERS.map((p) => ({ ...p, connected: db().connectedProviderIds.includes(p.id) }))),
    doctors: async () => wait(S.DOCTORS),
    list: async () => wait(filterAppointments(db().appointments, db().permissions)),
    book: async (i) => {
      guard(i.patientId, 'appointments')
      const clash = db().appointments.some((a) => (a.status === 'upcoming' || a.status === 'pending') && a.dateISO === i.dateISO && a.time === i.time && a.doctorId === i.doctorId)
      if (clash) return fail('Khung giờ này đã có lịch. Hãy chọn giờ khác.')
      const apt = { ...i, id: uid('apt'), hospitalId: must(S.DOCTORS.find((d) => d.id === i.doctorId), 'Không có bác sĩ').hospitalId, status: 'upcoming' as const }
      patchDb((s) => ({ appointments: [apt, ...s.appointments], notifications: [{ id: uid('n'), title: 'Đã đặt lịch khám', body: `${i.dateLabel} • ${i.time}`, timeLabel: 'Vừa xong', read: false, category: 'appointment' as const, linkTo: '/appointments', memberId: i.patientId, scope: 'appointments' as const }, ...s.notifications] }))
      return wait(apt)
    },
    cancel: async (id) => { const a = must(db().appointments.find((x) => x.id === id), 'Không tìm thấy lịch hẹn'); guard(a.patientId, 'appointments'); patchDb((s) => ({ appointments: s.appointments.map((x) => x.id === id ? { ...x, status: 'cancelled' as const } : x) })); return wait(undefined) },
    reschedule: async (id, dateISO, dateLabel, time) => {
      const a = must(db().appointments.find((x) => x.id === id), 'Không tìm thấy lịch hẹn'); guard(a.patientId, 'appointments')
      const clash = db().appointments.some((x) => x.id !== id && (x.status === 'upcoming' || x.status === 'pending') && x.dateISO === dateISO && x.time === time && x.doctorId === a.doctorId)
      if (clash) return fail('Khung giờ này đã có lịch. Hãy chọn giờ khác.')
      patchDb((s) => ({ appointments: s.appointments.map((x) => x.id === id ? { ...x, dateISO, dateLabel, time } : x) })); return wait(undefined)
    },
    dataRequests: async () => wait(db().dataRequests),
    respondDataRequest: async (id, accept, scopeIds) => {
      if (accept && scopeIds.length === 0) return fail('Hãy chọn ít nhất một phạm vi dữ liệu để chia sẻ, hoặc từ chối yêu cầu.')
      patchDb((s) => ({ dataRequests: s.dataRequests.map((r) => r.id === id ? { ...r, status: accept ? 'accepted' as const : 'declined' as const, scopes: r.scopes.map((x) => ({ ...x, granted: scopeIds.includes(x.id) })) } : r),
        accessLog: accept ? [{ id: uid('al'), who: 'BV Đại học Y Dược TP.HCM', what: 'Được cấp quyền xem huyết áp của Bố (30 ngày)', whenLabel: 'Vừa xong' }, ...s.accessLog] : s.accessLog }))
      return wait(undefined)
    },
    availability: async () => wait({ source: 'none' as const, slots: [] }), followUp: async () => wait({ source: 'none' as const, items: [] }),
    getAppointment: async (id) => { const a = must(db().appointments.find((x) => x.id === id), 'Không tìm thấy lịch hẹn'); guard(a.patientId, 'appointments'); return wait(a) },
  },
  medication: {
    list: async (id) => { guard(id, 'meds'); return wait(db().medications.filter((m) => m.memberId === id)) },
    logs: async (id) => { guard(id, 'meds'); const ids = db().medications.filter((m) => m.memberId === id).map((m) => m.id); return wait(db().doseLogs.filter((l) => ids.includes(l.medicationId))) },
    adherence: async (id) => {
      guard(id, 'meds')
      // Nền 26/28 (Handoff) cho Bố; thay đổi liều trong phiên làm số liều đã uống thay đổi tương ứng so với seed.
      const taken = (list: typeof S.DOSE_LOGS) => list.filter((l) => l.status === 'taken').length
      const mine = (l: { medicationId: string }) => db().medications.find((m) => m.id === l.medicationId)?.memberId === id
      if (id !== 'father') return wait({ memberId: id, takenDoses: 0, totalDoses: 0, windowDays: S.ADHERENCE.windowDays })
      const delta = taken(db().doseLogs.filter(mine)) - taken(S.DOSE_LOGS)
      return wait({ memberId: id, takenDoses: Math.max(0, S.ADHERENCE.taken + delta), totalDoses: S.ADHERENCE.total, windowDays: S.ADHERENCE.windowDays })
    },
    setDose: async (logId, status) => {
      const log = must(db().doseLogs.find((l) => l.id === logId), 'Không tìm thấy liều thuốc')
      guard(must(db().medications.find((m) => m.id === log.medicationId), 'Không tìm thấy thuốc').memberId, 'meds')
      patchDb((s) => ({ doseLogs: s.doseLogs.map((l) => (l.id === logId ? { ...l, status } : l)) })); return wait(undefined)
    },
    add: async (m) => {
      if (!m.name.trim()) return fail('Vui lòng nhập tên thuốc.')
      guard(m.memberId, 'meds')
      const id = uid('med'); patchDb((s) => ({ medications: [...s.medications, { ...m, id, active: true }], doseLogs: [{ id: uid('d'), medicationId: id, dateLabel: `Hôm nay • ${m.slot}`, status: 'pending' as const }, ...s.doseLogs] })); return wait(undefined)
    },
  },
  record: {
    list: async (id) => { guard(id, 'records'); return wait(db().records.filter((r) => r.memberId === id)) },
    get: async (id) => { const r = must(db().records.find((x) => x.id === id), 'Không tìm thấy hồ sơ.'); guard(r.memberId, 'records'); return wait(r) },
    uploadFile: async () => fail('Tải tệp chỉ có ở chế độ máy chủ.'), fileLink: async () => fail('Tải tệp chỉ có ở chế độ máy chủ.'),
    upload: async (id, title) => { if (!title.trim()) return fail('Vui lòng nhập tên tài liệu.'); guard(id, 'records'); patchDb((s) => ({ records: [{ id: uid('rec'), memberId: id, title, dateLabel: '02/12/2026', provider: 'Bạn tải lên (mô phỏng)', kind: 'upload' as const, origin: 'user_upload' as const, summary: 'Tài liệu do bạn tải lên, chưa được cơ sở y tế xác minh.' }, ...s.records] })); return wait(undefined) },
  },
  report: {
    // Phase 37: the mock has no lifestyle data to summarise — every pillar says "no data" (never an invented figure); a relative's report holds no lifestyle section.
    lifestyle: async (memberId: MemberId) => wait({ memberId, period: { from: '2026-11-03', to: '2026-12-02' }, generatedAt: '2026-12-02T08:00:00Z', excluded: memberId === 'self' ? [] : (['lifestyle', 'lifestyle_sensitive'] as ('lifestyle' | 'lifestyle_sensitive')[]),
      groups: memberId === 'self' ? [{ group: 'lifestyle' as const, goals: [], pillars: (['nutrition', 'activity', 'sleep'] as const).map((pillar) => ({ pillar, status: 'no_data' as const, daysWithData: 0, daysInPeriod: 30, sources: [] })) }, { group: 'lifestyle_sensitive' as const, goals: [], pillars: (['stress', 'substances', 'social'] as const).map((pillar) => ({ pillar, status: 'no_data' as const, daysWithData: 0, daysInPeriod: 30, sources: [] })) }] : [] }),
    shareLifestyle: async () => wait({ url: undefined }),
    get: async (scope) => {
      if (scope === 'personal' && db().blank) return wait({ id: 'rep-personal', scope, title: 'Báo cáo sức khỏe cá nhân', periodLabel: 'Chưa có dữ liệu', generatedFrom: 'Chưa có dữ liệu thiết bị hoặc số đo nhập tay', sections: [{ title: 'Chỉ số đo', lines: manualOf('self').length ? manualOf('self').slice(0, 5).map((x) => `${fmtMeasuredAt(x.measuredAt)}: ${MANUAL_METRICS[x.metric].short} ${fmtManualValue(x)} ${unitOf(x.metric)} — Người dùng nhập`) : ['Chưa có số đo nào.'] }, { title: 'Lưu ý', lines: ['Báo cáo tổng hợp dữ liệu theo dõi, không phải chẩn đoán y khoa.'] }] } as never)
      if (scope === 'personal') {
        const v = latestWithManual('self'); const p = must(profileOf('self'), 'Không có hồ sơ'); const man = manualOf('self')
        return wait({ id: 'rep-personal', scope, title: 'Báo cáo sức khỏe cá nhân', periodLabel: '03/11 – 02/12/2026', generatedFrom: 'Dữ liệu PUSO Watch, máy đo huyết áp và số đo bạn tự nhập', sections: [
          { title: 'Chỉ số đo', lines: [`Nhịp tim nghỉ trung bình 68 bpm (nền ${p.baselineHr})`, `Huyết áp mới nhất ${v.sys}/${v.dia} mmHg (nền ${p.baselineBp.sys}/${p.baselineBp.dia})${v.bpSource === 'manual' ? ' — người dùng nhập' : ''}`, `SpO₂ ${v.spo2}%`] },
          { title: 'Giấc ngủ & vận động', lines: [`Ngủ ${fmtSleep(v.sleepMin)}, ngủ sâu ${fmtSleep(v.deepSleepMin)}`, `Vận động ${v.stepsDeltaPct < 0 ? 'giảm' : 'tăng'} ${Math.abs(v.stepsDeltaPct)}% so với tuần trước`] },
          { title: 'Số đo nhập tay (chưa xác minh)', lines: man.length ? man.slice(0, 5).map((x) => `${fmtMeasuredAt(x.measuredAt)}: ${MANUAL_METRICS[x.metric].short} ${fmtManualValue(x)} ${unitOf(x.metric)} — Người dùng nhập`.replace(/ +—/, ' —')) : ['Chưa có số đo nhập tay trong kỳ.'] },
          { title: 'Lưu ý', lines: ['Báo cáo tổng hợp dữ liệu theo dõi, không phải chẩn đoán y khoa.'] } ] })
      }
      const others = db().members.filter((m) => m.id !== 'self').map((m) => memberReport(m.id))
      return wait({ id: 'rep-family', scope, title: 'Báo cáo sức khỏe gia đình', periodLabel: '26/11 – 02/12/2026', generatedFrom: 'Chỉ gồm dữ liệu các thành viên đã đồng ý chia sẻ với bạn', sections: [...others, { title: 'Lưu ý', lines: ['Chỉ gồm dữ liệu các thành viên đã đồng ý chia sẻ. Báo cáo không phải chẩn đoán y khoa.'] }] })
    },
    share: async (scope, recipient, days) => { if (!recipient.trim()) return fail('Vui lòng nhập người nhận.'); patchDb((s) => ({ shares: [{ id: uid('sh'), recipient, scope: scope === 'personal' ? 'Báo cáo cá nhân' : 'Báo cáo gia đình', expiry: `${days} ngày` }, ...s.shares] })); return wait(undefined) },
    shares: async () => wait(db().shares), revokeShare: async () => wait(undefined),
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
  // Lối sống (Phase 32) ở chế độ mock: bộ nhớ tạm, KHÔNG có số liệu minh họa — rỗng cho tới khi người dùng tự ghi. Không điểm/ngưỡng.
  lifestyle: (() => {
    const store: LifestyleEntryInfo[] = []
    const goalStore: LifestyleGoalInfo[] = []
    const reminderStore: LifestyleReminderInfo[] = []
    const day = (d: Date) => d.toISOString().slice(0, 10)
    const mk = (e: Partial<LifestyleEntryInfo> & { pillar: LifestylePillar }): LifestyleEntryInfo => ({ id: `ls-${store.length + 1}`, localDate: day(new Date()), occurredAt: new Date().toISOString(), source: 'self_report', steps: null, activeMinutes: null, workoutType: null, sleepMinutes: null, bedtime: null, wakeTime: null, awakenings: null, note: null, kind: undefined, mealType: null, foodGroups: [], description: null, portion: null, vegetableTimes: null, fruitTimes: null, sugaryDrinkTimes: null, saltyFoodTimes: null, stressLevel: null, mood: null, triggers: [], relaxationType: null, relaxationMinutes: null, substance: null, substanceCount: null, socialType: null, socialWith: null, socialMinutes: null, supportLevel: null, ...e })
    const HABITS = ['vegetableTimes', 'fruitTimes', 'sugaryDrinkTimes', 'saltyFoodTimes'] as const
    const released: LifestylePillar[] = ['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social']
    return {
      overview: async () => wait((['nutrition', 'activity', 'sleep', 'stress', 'substances', 'social'] as LifestylePillar[]).map<PillarState>((pillar) => {
        if (!released.includes(pillar)) return { pillar, status: 'not_available', daysWithData7d: null, lastRecordedAt: null, sources: [] }
        const xs = store.filter((e) => e.pillar === pillar)
        return { pillar, status: xs.length ? 'available' : 'no_data', daysWithData7d: new Set(xs.map((e) => e.localDate)).size, lastRecordedAt: xs[0]?.occurredAt ?? null, sources: xs.length ? ['self_report'] : [] }
      })),
      summary: async (_m: MemberId, pillar: 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social', days: 7 | 14 | 28) => {
        const xs = store.filter((e) => e.pillar === pillar); const to = day(new Date()); const from = day(new Date(Date.now() - (days - 1) * 86_400_000))
        const sum = (k: 'steps' | 'activeMinutes') => { const v = xs.map((e) => e[k]).filter((n): n is number => n !== null); return v.length ? v.reduce((a, b) => a + b, 0) : null }
        const sl = xs.map((e) => e.sleepMinutes).filter((n): n is number => n !== null); const aw = xs.map((e) => e.awakenings).filter((n): n is number => n !== null)
        const meals = xs.filter((e) => e.kind === 'meal'); const perDay = new Map<string, Map<string, number>>()
        for (const e of [...xs].reverse().filter((x) => x.kind === 'diet_habit')) { const f = perDay.get(e.localDate) ?? new Map<string, number>(); perDay.set(e.localDate, f); for (const h of HABITS) { const v = e[h]; if (typeof v === 'number') f.set(h, v) } }
        const habits: NonNullable<LifestyleSummaryInfo['nutrition']>['habits'] = {}
        for (const h of HABITS) { const vs = [...perDay.values()].map((f) => f.get(h)).filter((v): v is number => v !== undefined); if (vs.length) habits[h] = { daysReported: vs.length, total: vs.reduce((a, b) => a + b, 0), daysNone: vs.filter((v) => v === 0).length } }
        const tally = (xsr: string[]) => xsr.reduce<Record<string, number>>((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {})
        const nn = (k: 'stressLevel' | 'mood') => xs.map((e) => e[k]).filter((n): n is number => typeof n === 'number'); const av = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null)
        const checks = xs.filter((e) => e.kind === 'stress_checkin'); const relax = xs.filter((e) => e.kind === 'relaxation'); const rm = relax.map((e) => e.relaxationMinutes).filter((n): n is number => typeof n === 'number')
        const bySubstance: NonNullable<LifestyleSummaryInfo['substances']>['bySubstance'] = {}
        for (const sub of ['tobacco', 'vaping', 'alcohol', 'passive_smoke'] as const) { const per = new Map<string, number>(); for (const e of xs) if (e.substance === sub && typeof e.substanceCount === 'number') per.set(e.localDate, (per.get(e.localDate) ?? 0) + e.substanceCount); const v = [...per.values()]; if (v.length) bySubstance[sub] = { daysReported: v.length, total: v.reduce((a, b) => a + b, 0), daysNone: v.filter((n) => n === 0).length } }
        return wait<LifestyleSummaryInfo>({ status: xs.length ? 'available' : 'no_data', from, to, days, daysWithData: new Set(xs.map((e) => e.localDate)).size,
          activity: pillar === 'activity' && xs.length ? { totalSteps: sum('steps'), totalActiveMinutes: sum('activeMinutes'), workouts: xs.length } : null,
          nutrition: pillar === 'nutrition' && xs.length ? { mealsLogged: meals.length, daysWithMeals: new Set(meals.map((e) => e.localDate)).size, byMealType: tally(meals.map((e) => e.mealType ?? '').filter(Boolean)), mealsWithGroup: tally(meals.flatMap((e) => e.foodGroups ?? [])), habits } : null,
          stress: pillar === 'stress' && xs.length ? { checkins: checks.length, daysWithCheckins: new Set(checks.map((e) => e.localDate)).size, stressLevel: { reports: nn('stressLevel').length, average: av(nn('stressLevel')) }, mood: { reports: nn('mood').length, average: av(nn('mood')) }, triggerCounts: tally(checks.flatMap((e) => e.triggers ?? [])), relaxation: { sessions: relax.length, minutesReported: rm.length, totalMinutes: rm.length ? rm.reduce((a, b) => a + b, 0) : null, byType: tally(relax.map((e) => e.relaxationType ?? '').filter(Boolean)) } } : null,
          social: pillar === 'social' && xs.length ? { contacts: xs.length, daysWithContact: new Set(xs.map((e) => e.localDate)).size, byType: tally(xs.map((e) => e.socialType ?? '').filter(Boolean)), byWith: tally(xs.map((e) => e.socialWith ?? '').filter(Boolean)), minutesReported: xs.filter((e) => typeof e.socialMinutes === 'number').length, totalMinutes: xs.some((e) => typeof e.socialMinutes === 'number') ? xs.reduce((a, e) => a + (e.socialMinutes ?? 0), 0) : null, support: { reports: xs.filter((e) => typeof e.supportLevel === 'number').length, average: av(xs.map((e) => e.supportLevel).filter((n): n is number => typeof n === 'number')) } } : null,
          substances: pillar === 'substances' && xs.length ? { entries: xs.length, bySubstance } : null,
          sleep: pillar === 'sleep' && xs.length ? { nights: sl.length, averageSleepMinutes: sl.length ? Math.round(sl.reduce((a, b) => a + b, 0) / sl.length) : null, diaryNights: aw.length, averageAwakenings: aw.length ? Math.round((aw.reduce((a, b) => a + b, 0) / aw.length) * 10) / 10 : null } : null })
      },
      listEntries: async (_m: MemberId, pillar?: LifestylePillar) => wait(store.filter((e) => !pillar || e.pillar === pillar)),
      consentGranted: async () => wait(true), grantConsent: async () => wait(undefined),
      addActivity: async (i: ActivityLogInput) => { const e = mk({ pillar: 'activity', steps: i.steps ?? null, activeMinutes: i.activeMinutes ?? null, workoutType: i.workoutType ?? null, note: i.note ?? null }); store.unshift(e); return wait(e) },
      addSleep: async (i: SleepLogInput) => { const e = mk({ pillar: 'sleep', bedtime: i.bedtime, wakeTime: i.wakeTime, awakenings: i.awakenings ?? null, note: i.note ?? null, sleepMinutes: Math.round((Date.parse(i.wakeTime) - Date.parse(i.bedtime)) / 60_000) }); store.unshift(e); return wait(e) },
      addMeal: async (i: MealLogInput) => { const e = mk({ pillar: 'nutrition', kind: 'meal', occurredAt: new Date(i.occurredAt).toISOString(), localDate: day(new Date(i.occurredAt)), mealType: i.mealType, foodGroups: i.foodGroups ?? [], description: i.description ?? null, portion: i.portion ?? null }); store.unshift(e); return wait(e) },
      addHabit: async (i: HabitLogInput) => { const e = mk({ pillar: 'nutrition', kind: 'diet_habit', localDate: i.date, vegetableTimes: i.vegetableTimes ?? null, fruitTimes: i.fruitTimes ?? null, sugaryDrinkTimes: i.sugaryDrinkTimes ?? null, saltyFoodTimes: i.saltyFoodTimes ?? null }); store.unshift(e); return wait(e) },
      addStress: async (i: StressLogInput) => { const e = mk({ pillar: 'stress', kind: 'stress_checkin', occurredAt: new Date(i.occurredAt).toISOString(), localDate: day(new Date(i.occurredAt)), stressLevel: i.stressLevel ?? null, mood: i.mood ?? null, triggers: i.triggers ?? [], note: i.note ?? null }); store.unshift(e); return wait(e) },
      addRelaxation: async (i: RelaxationLogInput) => { const e = mk({ pillar: 'stress', kind: 'relaxation', occurredAt: new Date(i.occurredAt).toISOString(), localDate: day(new Date(i.occurredAt)), relaxationType: i.relaxationType, relaxationMinutes: i.relaxationMinutes ?? null, note: i.note ?? null }); store.unshift(e); return wait(e) },
      addSocial: async (i: SocialLogInput) => { const e = mk({ pillar: 'social', kind: 'social_contact', occurredAt: new Date(i.occurredAt).toISOString(), localDate: day(new Date(i.occurredAt)), socialType: i.socialType, socialWith: i.socialWith ?? null, socialMinutes: i.socialMinutes ?? null, supportLevel: i.supportLevel ?? null, note: i.note ?? null }); store.unshift(e); return wait(e) },
      addSubstance: async (i: SubstanceLogInput) => { const e = mk({ pillar: 'substances', kind: 'substance_log', localDate: i.date, substance: i.substance, substanceCount: i.substanceCount, note: i.note ?? null }); store.unshift(e); return wait(e) },
      updateEntry: async (id: string, patch: EntryPatchInput) => { const i = store.findIndex((e) => e.id === id); const cur = store[i] as LifestyleEntryInfo; const next = { ...cur, ...patch, ...(patch.occurredAt ? { occurredAt: new Date(patch.occurredAt).toISOString(), localDate: day(new Date(patch.occurredAt)) } : {}) } as LifestyleEntryInfo; store[i] = next; return wait(next) },
      deleteEntry: async (id: string) => { const i = store.findIndex((e) => e.id === id); if (i >= 0) store.splice(i, 1); return wait(undefined) },
      // Phase 36: in-memory only; progress is never invented (the mock has no way to count entries) — always "chưa có dữ liệu".
      listGoals: async (_m: MemberId, pillar?: LifestylePillar) => wait(goalStore.filter((g) => !pillar || g.pillar === pillar)),
      addGoal: async (i: LifestyleGoalInput) => { const t = new Date().toISOString().slice(0, 10); const g: LifestyleGoalInfo = { id: `lg-${goalStore.length + 1}`, ...i, status: 'active', dueDate: null, periodStart: t, periodEnd: t, progress: { value: null, state: 'no_data', fraction: null } }; goalStore.push(g); return wait(g) },
      updateGoal: async (id: string, patch: { target?: number; status?: 'active' | 'achieved' | 'archived' }) => { const g = goalStore.find((x) => x.id === id) as LifestyleGoalInfo; Object.assign(g, patch); if (patch.status && patch.status !== 'active') g.progress = { value: null, state: 'not_tracked', fraction: null }; return wait({ ...g }) },
      listReminders: async () => wait([...reminderStore]),
      addReminder: async (i: LifestyleReminderInput) => { const r: LifestyleReminderInfo = { id: `lr-${reminderStore.length + 1}`, ...i, enabled: true, nextDueAt: null }; reminderStore.push(r); return wait(r) },
      updateReminder: async (id: string, patch: { localTime?: string; weekdays?: number[]; enabled?: boolean }) => { const r = reminderStore.find((x) => x.id === id) as LifestyleReminderInfo; Object.assign(r, patch); return wait({ ...r }) },
      deleteReminder: async (id: string) => { const i = reminderStore.findIndex((x) => x.id === id); if (i >= 0) reminderStore.splice(i, 1); return wait(undefined) },
    }
  })(),
  program: {
    listPrograms: async () => wait([]), listEnrollments: async () => wait([]), enrollIn: async () => wait(undefined), setAction: async () => wait(undefined),
    listGoals: async () => wait([]), createGoal: async () => wait(undefined), checkIn: async () => wait(undefined), setGoalStatus: async () => wait(undefined), weeklySummary: async () => wait({ weekStart: '', goals: [] }),
  },
  notification: {
    list: async () => wait(filterNotifications(db().notifications, db().permissions)),
    markRead: async (id) => { patchDb((s) => ({ notifications: s.notifications.map((n) => n.id === id ? { ...n, read: true } : n) })); return wait(undefined) },
    markAllRead: async () => { const visible = new Set(filterNotifications(db().notifications, db().permissions).map((n) => n.id)); patchDb((s) => ({ notifications: s.notifications.map((n) => (visible.has(n.id) ? { ...n, read: true } : n)) })); return wait(undefined) },
  },
  riskProfile: mockRiskProfile,
  imaging: mockImaging,
}
