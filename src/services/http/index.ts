/**
 * `httpServices`: REST implementations of the existing `Services` interfaces (FRONTEND_API_MAPPING §1, §4). Adapters live here, never in components.
 * A group listed in `CONNECTED_GROUPS` is served ONLY by the backend: a method the backend has no operation for throws `NotConnectedError`
 * (shown as "chưa kết nối") — it never quietly runs the mock, and a failed request is never replaced by mock data.
 */
import type { Services } from '../interfaces'
import type {
  Alert, AlertState, EmergencyEvent, FamilyMember, HealthInsight, HealthStatus, Medication, MemberId, Notification, RiskAssessment, DoseStatus, AccessScope, User, Consent,
} from '@/types/domain'
import { ApiError, api, memberIds, refreshAccessToken, session } from './client'
import { health, user } from './health'
import { familyMore } from './family'
import { appointment, program } from './care'
import { lifestyle } from './lifestyle'
import { riskProfile } from './riskprofile'
import { imaging } from './imaging'
import { record, report } from './records'

export class NotConnectedError extends Error {
  readonly code = 'NOT_CONNECTED' as const
  constructor(what: string) { super(`"${what}" chưa được kết nối với máy chủ ở bản này.`); this.name = 'NotConnectedError' }
}
/** A feature the backend reports as unavailable by design (no LLM, no validated risk model…). Carries the API status so the UI can say so truthfully. */
export class FeatureUnavailableError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'FeatureUnavailableError' }
}

/* ───────── presentation helpers (timezone and units come from the server's ISO instants) ───────── */
const TZ = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const hm = (d: Date) => new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ() }).format(d)
const dm = (d: Date) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: TZ() }).format(d)
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ() }).format(d)
export function timeLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return dayKey(d) === dayKey(now) ? `Hôm nay, ${hm(d)}` : `${dm(d)}, ${hm(d)}`
}
/** `0912…` → `+84912…`; anything already E.164 is kept. */
export const toE164 = (v: string): string => { const s = v.replace(/[\s.-]/g, ''); return /^0\d{9}$/.test(s) ? `+84${s.slice(1)}` : s }

interface Page<T> { items: T[] }
const mid = (m: MemberId) => memberIds.toApi(m)

/* ───────── auth ───────── */
interface MeDto { id: string; fullName: string; phone: string; email?: string | null; birthDate?: string | null; sex?: 'male' | 'female' | 'other' | null; usageRole?: string | null }
interface TokenDto { accessToken: string; user: MeDto }
const ageOf = (b?: string | null) => (b ? Math.max(0, Math.floor((Date.now() - new Date(b).getTime()) / 31_557_600_000)) : 0)
export const userOf = (m: MeDto): User => ({
  id: m.id, fullName: m.fullName, shortName: m.fullName.trim().split(/\s+/).slice(-1)[0] ?? m.fullName, age: ageOf(m.birthDate),
  // The backend has no billing plan and no mandatory sex/blood type: unknown stays empty instead of an invented value.
  gender: m.sex === 'male' ? 'Nam' : 'Nữ', bloodType: '', email: m.email ?? '', phone: m.phone, planName: '', planPricePerMonth: 0,
  role: m.usageRole === 'caregiver' || m.usageRole === 'both' ? m.usageRole : 'self',
})
let challengeId: string | null = null
const adopt = (t: TokenDto): { user: User } => { session.setToken(t.accessToken); memberIds.setSelf(t.user.id); return { user: userOf(t.user) } }

const auth: Services['auth'] = {
  async getSession() {
    if (!session.hasToken()) { const t = await refreshAccessToken().catch(() => null); if (!t) return null }
    try { const me = await api.get<MeDto>('/me'); memberIds.setSelf(me.id); return { user: userOf(me) } } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e }
  },
  async login(login, password) { return adopt(await api.post<TokenDto>('/auth/login', { login: /@/.test(login) ? login.trim() : toE164(login), password }, { anonymous: true })) },
  async register(i) {
    const c = await api.post<{ challengeId: string }>('/auth/register', { fullName: i.fullName, phone: toE164(i.phone), password: i.password, ...(i.email ? { email: i.email } : {}) }, { anonymous: true })
    challengeId = c.challengeId; return { otpSent: true }
  },
  async verifyOtp(code) {
    if (!challengeId) throw new ApiError(422, 'VALIDATION_FAILED', 'Phiên xác thực đã hết. Hãy đăng ký lại.')
    adopt(await api.post<TokenDto>('/auth/otp/verify', { challengeId, code }, { anonymous: true })); challengeId = null
  },
  async resendOtp() {
    if (!challengeId) throw new ApiError(422, 'VALIDATION_FAILED', 'Phiên xác thực đã hết. Hãy đăng ký lại.')
    challengeId = (await api.post<{ challengeId: string }>('/auth/otp/resend', { challengeId }, { anonymous: true })).challengeId
  },
  async changePassword(currentPassword, newPassword) { await api.put('/me/password', { currentPassword, newPassword }) },
  async requestDeletion(currentPassword) { const r = await api.post<{ scheduledFor: string }>('/me/deletion-request', { currentPassword }); return { scheduledFor: r.scheduledFor } },
  async logout() { try { await api.post('/auth/logout') } finally { session.end() } },
}

/* ───────── consent ───────── */
const CONSENT_TEXT: Record<string, { label: string; description: string }> = {
  device_data: { label: 'Dữ liệu từ thiết bị đeo', description: 'Cho phép PUSO xử lý số đo sức khỏe của bạn.' },
  ai_analysis: { label: 'Phân tích bằng PUSO AI', description: 'Dùng dữ liệu của bạn để tạo gợi ý và đánh giá. Không thay thế bác sĩ.' },
  family_sharing: { label: 'Chia sẻ với người thân', description: 'Cho phép người thân bạn chọn xem các chỉ số được cấp quyền.' },
  provider_sharing: { label: 'Chia sẻ với cơ sở y tế', description: 'Chỉ chia sẻ khi bạn gửi yêu cầu hoặc đồng ý cho từng lần.' },
  emergency_location: { label: 'Vị trí khi SOS', description: 'Chỉ ghi vị trí trong lúc một sự kiện SOS đang diễn ra.' },
  notifications: { label: 'Thông báo', description: 'Nhận thông báo cảnh báo và nhắc nhở.' },
  lifestyle_self_report: { label: 'Ghi nhận lối sống tự khai', description: 'Cho phép lưu những gì bạn tự ghi về vận động, ngủ, ăn uống, căng thẳng, chất có hại và kết nối xã hội.' },
  document_reading: { label: 'Đọc giấy tờ y tế bằng mô hình của PUSO', description: 'Cho phép mô hình chạy trên máy chủ của PUSO đọc ảnh giấy tờ bạn tải lên và đề xuất các chỉ số; bạn xác nhận từng giá trị trước khi lưu. Ảnh không được gửi ra ngoài.' },
  lifestyle_family_checkin: { label: 'Nhận yêu cầu và nhắc từ người thân', description: 'Cho phép người thân mà bạn cấp riêng quyền “Gửi yêu cầu & nhắc” gửi yêu cầu và lời nhắc trong ứng dụng. Bạn tự trả lời từng yêu cầu; có thể thu hồi bất cứ lúc nào.' },
}
interface ConsentDto { purpose: string; granted: boolean; required: boolean; textVersion: string }
let consentVersions: Record<string, string> = {}
const consent: Services['consent'] = {
  async list() {
    const r = await api.get<Page<ConsentDto>>('/me/consents')
    consentVersions = Object.fromEntries(r.items.map((c) => [c.purpose, c.textVersion]))
    return r.items.map<Consent>((c) => ({ id: c.purpose, ...(CONSENT_TEXT[c.purpose] ?? { label: c.purpose, description: '' }), granted: c.granted, required: c.required, expiry: 'Cho đến khi bạn thu hồi' }))
  },
  async set(id, granted) { if (!consentVersions[id]) await consent.list(); await api.put(`/me/consents/${id}`, { granted, textVersion: consentVersions[id] ?? '0', source: 'settings' }) },
  async accessLog() {
    const r = await api.get<{ items: { at: string; actorName?: string | null; action: string }[] }>('/me/access-log', { limit: 50 })
    return r.items.map((e, i) => ({ id: `${e.at}-${i}`, who: e.actorName ?? 'Hệ thống', what: e.action, whenLabel: timeLabel(e.at) }))
  },
}

/* ───────── access + family ───────── */
const SCOPE_IDS: AccessScope[] = ['summary', 'vitals', 'insights', 'alerts', 'meds', 'appointments', 'records', 'sos', 'device', 'contact', 'lifestyle', 'lifestyle_sensitive', 'care_requests']
const access: Services['access'] = {
  async getAccess(m) {
    const a = await api.get<{ scopes: Record<AccessScope, boolean> }>(`/members/${mid(m)}/access`)
    return { memberId: m, scopes: Object.fromEntries(SCOPE_IDS.map((s) => [s, a.scopes[s] === true])) as Record<AccessScope, boolean> }
  },
  async resolveOwner(kind, id) {
    try { const r = await api.get<{ memberId: string }>(`/resources/${kind}/${id}/owner`); return memberIds.toUi(r.memberId) } catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e }
  },
}
interface FamilyDto { memberId: string; displayName: string; relationLabel: string | null; status?: { level?: string; lastMeasuredAt?: string | null } | null; contact?: { phone?: string } | null; redacted?: AccessScope[] }
const STATUS_LABEL: Record<string, string> = { normal: 'Chưa có cảnh báo', attention: 'Cần theo dõi', alert: 'Cần chú ý ngay', unknown: 'Chưa có dữ liệu' }
const STATUS: Record<string, HealthStatus> = { normal: 'stable', attention: 'attention', alert: 'urgent', unknown: 'missing' }
const memberOf = (f: FamilyDto): FamilyMember => ({
  id: memberIds.toUi(f.memberId), relationLabel: f.relationLabel ?? 'Người thân', fullName: f.displayName, age: 0,
  status: f.redacted?.includes('summary') ? 'restricted' : STATUS[f.status?.level ?? 'unknown'] ?? 'missing', statusLabel: STATUS_LABEL[f.status?.level ?? 'unknown'] ?? '',
  lastSyncMin: f.status?.lastMeasuredAt ? Math.max(0, Math.round((Date.now() - new Date(f.status.lastMeasuredAt).getTime()) / 60_000)) : null, phone: f.contact?.phone, hidden: f.redacted,
})
async function listMembers(): Promise<FamilyMember[]> {
  {
    const [me, r] = await Promise.all([api.get<MeDto>('/me'), api.get<Page<FamilyDto>>('/family/members')])
    return [{ id: 'self' as MemberId, relationLabel: 'Của tôi', fullName: me.fullName, age: ageOf(me.birthDate), status: 'missing' as HealthStatus, statusLabel: '', lastSyncMin: null }, ...r.items.filter((f) => f.memberId !== me.id).map(memberOf)]
  }
}
const family: Partial<Services['family']> = {
  ...familyMore,
  listMembers,
  async getMember(id) { return (await listMembers()).find((m) => m.id === id) ?? Promise.reject(new ApiError(404, 'NOT_FOUND', 'Không tìm thấy người thân')) },
}

/* ───────── risk (screens 05, 07, 07a): the backend's honest states, never a made-up level ───────── */
interface RiskDto { status: NonNullable<RiskAssessment['status']>; category?: 'low' | 'moderate' | 'elevated' | null; computedAt?: string | null; dataCompleteness?: number | null; missingData?: string[]; factors?: { code: string; label?: string; kind: 'risk' | 'protective' | 'unknown' }[]; disclaimer: string }
const RISK_TEXT: Record<RiskDto['status'], { label: string; summary: string }> = {
  available: { label: '', summary: '' },
  not_available: { label: 'Chưa khả dụng', summary: 'PUSO chưa có mô hình đánh giá nguy cơ đã được thẩm định, nên không đưa ra mức nguy cơ nào.' },
  insufficient_data: { label: 'Chưa đủ dữ liệu', summary: 'Chưa đủ dữ liệu để đánh giá. PUSO không hiển thị mức nguy cơ khi thiếu dữ liệu.' },
  withheld_low_confidence: { label: 'Chưa đủ tin cậy', summary: 'Kết quả chưa đủ tin cậy để hiển thị.' },
  consent_required: { label: 'Cần đồng ý', summary: 'Cần sự đồng ý "Phân tích bằng PUSO AI" của chủ dữ liệu để đánh giá.' },
}
const CAT: Record<string, { level: RiskAssessment['level']; label: string }> = { low: { level: 'low', label: 'Mức thấp' }, moderate: { level: 'moderate', label: 'Mức trung bình' }, elevated: { level: 'elevated', label: 'Cần lưu ý' } }
const risk = {
  async get(memberId: MemberId): Promise<RiskAssessment> {
    const r = await api.get<RiskDto>(`/members/${mid(memberId)}/risk-assessment`)
    const c = r.status === 'available' && r.category ? CAT[r.category] : undefined
    const t = RISK_TEXT[r.status]
    return {
      memberId, status: r.status, level: c?.level ?? 'insufficient', levelLabel: c?.label ?? t.label, assessedOn: r.computedAt ? timeLabel(r.computedAt) : '',
      summary: c ? r.disclaimer : `${t.summary} ${r.disclaimer}`, trend: [], missingData: r.missingData ?? [], completeness: r.dataCompleteness ?? undefined,
      factors: (r.factors ?? []).map((f) => ({ id: f.code, label: f.label ?? f.code, detail: '', kind: f.kind })),
    }
  },
}

/* ───────── AI: truthful AI_UNAVAILABLE ───────── */
let conversationId: string | null = null
const ai: Services['ai'] = {
  async getInsight(memberId) {
    const r = await api.get<{ status: string; text?: string | null; disclaimer?: string }>(`/members/${mid(memberId)}/insights/latest`)
    if (r.status !== 'available' || !r.text) throw new FeatureUnavailableError(`INSIGHT_${r.status.toUpperCase()}`, r.status === 'consent_required' ? 'Cần đồng ý phân tích bằng PUSO AI.' : r.status === 'insufficient_data' ? 'Chưa đủ dữ liệu để đưa ra nhận xét.' : 'Chưa có nhận xét nào được duyệt cho dữ liệu của bạn.')
    return { id: `insight-${memberId}`, memberId, title: 'Nhận xét từ dữ liệu của bạn', body: r.text, disclaimer: r.disclaimer ?? '' } satisfies HealthInsight
  },
  async ask(prompt) {
    if (!conversationId) conversationId = (await api.post<{ id: string }>('/ai/conversations', {})).id
    const m = await api.postKeyed<{ id: string; text: string }>(`/ai/conversations/${conversationId}/messages`, { text: prompt })
    return { id: m.id, text: m.text }
  },
}

/* ───────── alerts + notifications ───────── */
interface AlertDto { id: string; memberId: string; severity: 'info' | 'attention' | 'urgent'; title?: string; body?: string; state: string; read: boolean; createdAt: string; suggestedActions?: { label: string }[] }
const alertOf = (a: AlertDto): Alert => ({
  id: a.id, memberId: memberIds.toUi(a.memberId), severity: a.severity === 'urgent' ? 'urgent' : 'attention', title: a.title ?? 'Cảnh báo', detail: a.body ?? '', timeLabel: timeLabel(a.createdAt), read: a.read,
  state: (a.state === 'follow_up' ? 'followUp' : a.state) as AlertState, suggestedActions: (a.suggestedActions ?? []).map((s) => s.label),
})
const alert: Services['alert'] = {
  list: async () => (await api.get<Page<AlertDto>>('/alerts', { limit: 50 })).items.map(alertOf),
  get: async (id) => alertOf(await api.get<AlertDto>(`/alerts/${id}`)),
  async setState(id, state) {
    if (state === 'new') throw new ApiError(422, 'VALIDATION_FAILED', 'Không thể đặt cảnh báo về trạng thái mới.')
    await api.patch(`/alerts/${id}`, { state: state === 'followUp' ? 'follow_up' : state })
  },
  markRead: async (id) => { await api.post(`/alerts/${id}/read`) },
}
interface NotifDto { id: string; type: string; title: string; body?: string; link?: string | null; memberId?: string | null; read: boolean; createdAt: string }
const CATEGORY = (t: string): Notification['category'] => (t.startsWith('alert') ? 'alert' : t.startsWith('appointment') ? 'appointment' : t.startsWith('device') ? 'device' : t.startsWith('medication') ? 'medication' : 'system')
const notification: Services['notification'] = {
  list: async () => (await api.get<Page<NotifDto>>('/notifications', { limit: 50 })).items.map((n) => ({ id: n.id, title: n.title, body: n.body ?? '', timeLabel: timeLabel(n.createdAt), read: n.read, category: CATEGORY(n.type), linkTo: n.link ?? undefined, memberId: n.memberId ? memberIds.toUi(n.memberId) : undefined })),
  markRead: async (id) => { await api.post(`/notifications/${id}/read`) },
  markAllRead: async () => { await api.post('/notifications/read-all') },
}

/* ───────── emergency (SOS): a record and a notification to contacts — never a rescue dispatch (dispatchStatus: not_supported) ───────── */
interface EmDto { id: string; status: 'countdown' | 'active' | 'cancelled' | 'resolved'; countdownEndsAt?: string | null; activatedAt?: string | null; timeline: { at: string; type: string; detail?: string | null }[]; createdAt?: string }
const EM_TEXT: Record<string, string> = {
  created: 'Bắt đầu đếm ngược SOS', activated: 'Đã kích hoạt SOS', contact_notified: 'Đã gửi thông báo tới người liên hệ', contact_notify_failed: 'Không gửi được thông báo tới một người liên hệ',
  location_shared: 'Đã ghi vị trí của bạn', cancelled: 'Bạn đã hủy SOS', resolved: 'Đã kết thúc sự kiện', contact_acknowledged: 'Người liên hệ xác nhận đã nhận thông báo',
  dispatch_not_supported: 'PUSO không tự gọi cấp cứu. Hãy gọi 115 nếu cần.',
}
const emState = (s: EmDto['status']): EmergencyEvent['state'] => (s === 'resolved' ? 'completed' : s)
const emOf = (e: EmDto): EmergencyEvent => ({ id: e.id, startedAt: e.timeline[0] ? hm(new Date(e.timeline[0].at)) : '', state: emState(e.status), simulated: false, timeline: e.timeline.map((t) => ({ time: hm(new Date(t.at)), text: EM_TEXT[t.type] ?? t.type })) })
const idleEvent: EmergencyEvent = { id: '', startedAt: '', state: 'idle', simulated: false, timeline: [] }
let currentEm: string | null = null
let dismissed: string | null = null
const currentId = async () => currentEm ?? (await api.get<EmDto>('/emergency/events/current')).id
const emergency: Services['emergency'] = {
  async getEvent() {
    try {
      const e = await api.get<EmDto>('/emergency/events/current')
      if (e.id === dismissed) return idleEvent
      currentEm = e.id; return emOf(e)
    } catch (e) { if (e instanceof ApiError && e.status === 404) return idleEvent; throw e }
  },
  async start() { const e = await api.postKeyed<EmDto>('/emergency/events', { trigger: 'manual' }); currentEm = e.id; dismissed = null },
  async cancel() { await api.post(`/emergency/events/${await currentId()}/cancel`) },
  async activate() { await api.post(`/emergency/events/${await currentId()}/activate`) },
  async complete() { await api.post(`/emergency/events/${await currentId()}/resolve`, {}) },
  /** The server owns the lifecycle (C6): "reset" only hides an already finished event from the next screen. */
  async reset() { if (currentEm) dismissed = currentEm; currentEm = null },
  async getMedicalCard(m) {
    const c = await api.get<{ fullName: string; birthDate?: string | null; bloodType?: string | null; conditions?: string[]; allergies?: string[]; medications?: { name: string; dose?: string | null }[]; emergencyContacts?: { name?: string; relation?: string; phone?: string }[] }>(`/members/${mid(m)}/medical-card`)
    const k = c.emergencyContacts?.[0]
    return { memberId: m, fullName: c.fullName, age: ageOf(c.birthDate), sex: '', bloodType: c.bloodType ?? 'Chưa khai báo', conditions: c.conditions ?? [], allergies: c.allergies ?? [], medications: (c.medications ?? []).map((x) => (x.dose ? `${x.name} ${x.dose}` : x.name)), contact: k?.phone ? { name: k.name ?? '', relation: k.relation ?? '', phone: k.phone } : null }
  },
}

/* ───────── medications: schedule and adherence (unconfirmed ≠ "missed", BD-58) ───────── */
interface MedDto { id: string; memberId: string; name: string; dose?: string | null; instructions?: string | null; times: string[]; active: boolean }
interface DoseDto { id: string; medicationId: string; scheduledAt: string; status: 'scheduled' | 'taken' | 'skipped' | 'missed' }
const DOSE_IN: Record<string, DoseStatus> = { scheduled: 'pending', taken: 'taken', skipped: 'missed', missed: 'missed' }
const medication: Services['medication'] = {
  list: async (m) => (await api.get<Page<MedDto>>(`/members/${mid(m)}/medications`)).items.map<Medication>((x) => ({ id: x.id, memberId: memberIds.toUi(x.memberId), name: x.name, dose: x.dose ?? '', slot: x.times.join(' • '), mealNote: x.instructions ?? '', active: x.active })),
  logs: async (m) => (await api.get<Page<DoseDto>>(`/members/${mid(m)}/dose-events`, { from: new Date(Date.now() - 14 * 86_400_000).toISOString(), to: new Date(Date.now() + 36 * 3_600_000).toISOString() })).items.map((d) => ({ id: d.id, medicationId: d.medicationId, dateLabel: timeLabel(d.scheduledAt), status: DOSE_IN[d.status] ?? 'pending' })),
  async adherence(m) { const a = await api.get<{ taken: number; scheduled: number; windowDays: number }>(`/members/${mid(m)}/medication-adherence`); return { memberId: m, takenDoses: a.taken, totalDoses: a.scheduled, windowDays: a.windowDays } },
  async setDose(id, status) { await api.patch(`/dose-events/${id}`, { status: status === 'taken' ? 'taken' : status === 'missed' ? 'skipped' : 'scheduled' }) },
  async add(m) { await api.postKeyed(`/members/${mid(m.memberId)}/medications`, { name: m.name, dose: m.dose || undefined, instructions: m.mealNote || undefined, times: m.slot.split(/[•,\s]+/).filter((t) => /^\d{2}:\d{2}$/.test(t)) }) },
}

/** Per-session module state must not survive a logout (the next user would inherit a conversation or an SOS event). */
export function resetHttpState(): void { challengeId = null; conversationId = null; currentEm = null; dismissed = null; consentVersions = {}; memberIds.setSelf(null) }

/** Groups served by the backend in this build. Everything else keeps the mock and is labelled so (see `unconnectedGroups`). */
/** Devices stay deferred (Phase 23): no wearable exists behind the API, so the list is truthfully empty and every action says it is unavailable. */
const deviceGone = () => Promise.reject(new FeatureUnavailableError('DEVICE_UNAVAILABLE', 'Kết nối thiết bị chưa khả dụng ở phiên bản này.'))
const device: Services['device'] = { list: async () => [], connect: deviceGone, disconnect: deviceGone, startFirmwareUpdate: deviceGone, pairNew: deviceGone, calibrate: deviceGone }
const connected = { device, auth, consent, access, family, risk, ai, alert, notification, emergency, medication, user, health, appointment, program, lifestyle, record, report, riskProfile, imaging } as unknown as Record<keyof Services, object>

function strict<T extends object>(group: string, impl: T, shape: T): T {
  return new Proxy(impl, {
    get(t, p, r) {
      if (p in t) return Reflect.get(t, p, r) as unknown
      if (typeof p === 'string' && p in shape) return () => Promise.reject(new NotConnectedError(`${group}.${p}`))
      return undefined
    },
  })
}
/**
 * Connected groups are served by the API. Every other group is, by default, ALSO strict: its calls fail with `NotConnectedError`, so a real user never sees
 * seeded mock data as if it were theirs. `allowMock` (explicit review builds only: VITE_ALLOW_MOCK_GROUPS=true) keeps the labelled mock for those groups.
 */
export function buildHttpServices(mock: Services, groups: readonly string[], allowMock = true): Services {
  const out = { ...mock } as Record<string, object>
  if (!allowMock) for (const g of Object.keys(mock)) if (!groups.includes(g)) out[g] = strict(g, {}, (mock as unknown as Record<string, object>)[g] as object)
  for (const g of groups) {
    const impl = connected[g as keyof Services]
    if (impl) out[g] = strict(g, impl, (mock as unknown as Record<string, object>)[g] as object)
  }
  return out as unknown as Services
}
export const CONNECTED_GROUPS = Object.keys(connected) as (keyof Services)[]
