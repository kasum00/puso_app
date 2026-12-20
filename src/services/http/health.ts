/**
 * `user` and `health` adapters (FRONTEND_API_MAPPING §3.2, §3.4). Nothing is invented: a metric the server has no value for is reported through
 * `LatestVitals.have`, and clinical baselines stay unavailable unless the server says `sufficient`.
 */
import type { Services } from '../interfaces'
import type { HealthProfile, ManualMeasurement, ManualMetric, MemberId, MetricKey, MetricPoint, Range } from '@/types/domain'
import type { LatestVitals } from '@/constants/seed'
import type { ManualInput } from '@/utils/manualMetrics'
import { api, memberIds } from './client'

const mid = (m: MemberId) => memberIds.toApi(m)
interface Page<T> { items: T[] }

/* ───────── metric vocabulary ───────── */
type Code = 'heart_rate' | 'hrv' | 'blood_pressure' | 'spo2' | 'sleep_duration' | 'sleep_deep' | 'steps' | 'active_minutes' | 'temperature' | 'stress_index' | 'weight' | 'glucose'
const CODE: Record<MetricKey, Code> = { heartRate: 'heart_rate', hrv: 'hrv', bloodPressure: 'blood_pressure', spo2: 'spo2', sleep: 'sleep_duration', activity: 'steps', temperature: 'temperature', stress: 'stress_index' }
const MANUAL_CODE: Record<ManualMetric, Code> = { bloodPressure: 'blood_pressure', heartRate: 'heart_rate', spo2: 'spo2', weight: 'weight', temperature: 'temperature', glucose: 'glucose', sleep: 'sleep_duration' }
const MANUAL_UI = Object.fromEntries(Object.entries(MANUAL_CODE).map(([k, v]) => [v, k])) as Record<string, ManualMetric>
const CTX_OUT = { fasting: 'fasting', postMeal: 'post_meal', random: 'random' } as const
const CTX_IN: Record<string, 'fasting' | 'postMeal' | 'random'> = { fasting: 'fasting', post_meal: 'postMeal', random: 'random' }

/* ───────── time (user's zone, not the server's) ───────── */
const TZ = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>
const hm = (d: Date) => { const p = parts(d); return `${p.hour}:${p.minute}` }
const dm = (d: Date) => { const p = parts(d); return `${p.day}/${p.month}` }
/** `YYYY-MM-DDTHH:mm` in the user's zone — what the manual-entry form edits. */
const localInput = (iso: string) => { const p = parts(new Date(iso)); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` }
/** The form's zone-less local time → an RFC 3339 instant (the API rejects instants without an offset). */
const toInstant = (local: string) => new Date(local).toISOString()

/* ───────── user ───────── */
interface HealthProfileDto { heightCm?: number | null; bloodType?: string | null; smoking?: 'never' | 'former' | 'current' | null; alcohol?: string | null; activityLevel?: string | null; goals?: string[]; preferredProviderId?: string | null; redacted?: string[] }
interface HistoryDto { items: { category: string; label: string; note?: string | null; since?: string | null }[]; redacted: string[]; declaration: string }
interface LatestItem { metric: Code; variant?: string | null; measuredAt: string; value: number; value2?: number | null; unit: string; source: 'watch' | 'cuff' | 'manual' | 'verified_record' | 'import'; stale: boolean }

import type { BodyProfile } from '../interfaces'
export interface OnboardingInput {
  role: 'both' | 'self' | 'senior'; sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string
  conditions: string[]; note: string; consents: { vitals: boolean; ai: boolean; sos: boolean }
}
const BLOOD: Record<string, string> = { 'O (Rh+)': 'O+', 'A (Rh+)': 'A+', 'B (Rh+)': 'B+', 'AB (Rh+)': 'AB+', 'Chưa rõ': 'unknown' }
const NONE = 'Không có bệnh lý nền'

async function putConsent(purpose: string, granted: boolean) {
  const list = await api.get<Page<{ purpose: string; textVersion: string }>>('/me/consents')
  await api.put(`/me/consents/${purpose}`, { granted, textVersion: list.items.find((c) => c.purpose === purpose)?.textVersion ?? '0' })
}

export const user = {
  async getProfile(m: MemberId): Promise<HealthProfile> {
    const id = mid(m)
    const [p, h, w, b] = await Promise.all([
      api.get<HealthProfileDto>(`/members/${id}/health-profile`),
      api.get<HistoryDto>(`/members/${id}/medical-history`).catch((e) => { if ((e as { status?: number }).status === 403) return null; throw e }),
      api.get<{ items: LatestItem[] }>(`/members/${id}/vitals/latest`, { metrics: 'weight' }).catch(() => ({ items: [] as LatestItem[] })),
      api.get<{ items: { metric: Code; status: string; baseline: { center: number; center2?: number | null } | null }[] }>(`/members/${id}/baselines`).catch(() => ({ items: [] })),
    ])
    const base = (c: Code) => b.items.find((x) => x.metric === c && x.status === 'sufficient')?.baseline ?? null
    const bp = base('blood_pressure'); const hr = base('heart_rate'); const sl = base('sleep_duration'); const dp = base('sleep_deep')
    return {
      memberId: m, heightCm: p.heightCm ?? 0, weightKg: w.items.find((x) => x.metric === 'weight')?.value ?? 0,
      conditions: h?.items.filter((i) => i.category === 'condition').map((i) => i.label) ?? [], allergies: h?.items.filter((i) => i.category === 'allergy').map((i) => i.label) ?? [],
      smoker: p.smoking === 'current',
      baselineBp: { sys: bp?.center ?? 0, dia: bp?.center2 ?? 0 }, baselineHr: hr?.center ?? 0, baselineSleepMin: sl?.center ?? 0, baselineDeepSleepMin: dp?.center ?? 0, activityGoalMin: 0,
      hasBaseline: Boolean(bp || hr),
    }
  },
  async updateProfile(m: MemberId, patch: Partial<HealthProfile>): Promise<HealthProfile> {
    if (m !== 'self') throw new Error('Chỉ có thể sửa hồ sơ của chính bạn.')
    if (patch.heightCm !== undefined || patch.smoker !== undefined) {
      const cur = await api.get<HealthProfileDto>('/me/health-profile')
      const { redacted: _r, ...rest } = cur; void _r
      await api.put('/me/health-profile', { ...rest, ...(patch.heightCm ? { heightCm: patch.heightCm } : {}), ...(patch.smoker !== undefined ? { smoking: patch.smoker ? 'current' : 'never' } : {}) })
    }
    return user.getProfile(m)
  },
  /** Màn "Thông tin cá nhân": đọc giá trị hiện có từ máy chủ (không bịa mặc định). */
  async getBody(): Promise<BodyProfile> {
    const id = mid('self')
    const [me, hp, w] = await Promise.all([
      api.get<{ birthDate?: string | null; sex?: 'male' | 'female' | 'other' | null }>('/me'),
      api.get<HealthProfileDto>('/me/health-profile'),
      api.get<{ items: LatestItem[] }>(`/members/${id}/vitals/latest`, { metrics: 'weight' }).catch(() => ({ items: [] as LatestItem[] })),
    ])
    const blood = Object.entries(BLOOD).find(([, v]) => v === hp.bloodType)?.[0] ?? 'Chưa rõ'
    const wt = w.items.find((x) => x.metric === 'weight')?.value
    return { sex: me.sex === 'male' ? 'Nam' : 'Nữ', birthDate: me.birthDate?.slice(0, 10) ?? '', height: hp.heightCm ? String(hp.heightCm) : '', weight: wt ? String(wt) : '', blood }
  },
  /** Lưu chỉ số cơ thể mà giữ nguyên mọi trường hồ sơ khác, đồng thuận và cờ hoàn tất onboarding. */
  async saveBody(d: BodyProfile): Promise<void> {
    const before = await user.getBody()
    await api.patch('/me', { sex: d.sex === 'Nam' ? 'male' : 'female', ...(d.birthDate ? { birthDate: d.birthDate } : {}) })
    const cur = await api.get<HealthProfileDto>('/me/health-profile')
    // PUT từ chối khóa lạ (memberId, updatedAt, redacted…): chỉ gửi lại đúng các trường cho phép, bỏ null.
    const rest = Object.fromEntries((['smoking', 'alcohol', 'activityLevel', 'goals'] as const).filter((k) => cur[k] != null).map((k) => [k, cur[k]]))
    await api.put('/me/health-profile', { ...rest, ...(d.height ? { heightCm: Number(d.height) } : {}), bloodType: BLOOD[d.blood] ?? 'unknown' })
    if (d.weight && Number(d.weight) !== Number(before.weight)) await api.postKeyed('/members/me/measurements', { metric: 'weight', measuredAt: new Date().toISOString(), value: Number(d.weight) })
  },
  /** One call at the end of onboarding (02c–02f): profile, history, first weight, the three consents, then the completion flag (§3.2). */
  async saveOnboarding(d: OnboardingInput): Promise<void> {
    await api.patch('/me', { usageRole: d.role, sex: d.sex === 'Nam' ? 'male' : 'female', ...(d.birthDate ? { birthDate: d.birthDate } : {}) })
    await api.put('/me/health-profile', { ...(d.height ? { heightCm: Number(d.height) } : {}), bloodType: BLOOD[d.blood] ?? 'unknown' })
    const none = d.conditions.includes(NONE)
    const items = [
      ...d.conditions.filter((c) => c !== NONE).map((label) => ({ category: 'condition', label })),
      ...(d.note.trim() ? [{ category: 'allergy', label: d.note.trim().slice(0, 120), note: d.note.trim().slice(0, 500) }] : []),
    ]
    await api.put('/me/medical-history', { items, ...(none ? { noKnownConditions: true } : {}) })
    if (d.weight) await api.postKeyed('/members/me/measurements', { metric: 'weight', measuredAt: new Date().toISOString(), value: Number(d.weight) })
    await putConsent('device_data', d.consents.vitals); await putConsent('ai_analysis', d.consents.ai); await putConsent('emergency_location', d.consents.sos)
    await api.patch('/me', { onboardingCompleted: true })
  },
}

/* ───────── health ───────── */
export async function latestVitals(m: MemberId): Promise<LatestVitals> {
  const r = await api.get<{ items: LatestItem[]; lastSyncAt?: string | null }>(`/members/${mid(m)}/vitals/latest`)
  const it = (c: Code, v?: string) => r.items.find((x) => x.metric === c && (v === undefined || x.variant === v || !x.variant))
  const hr = it('heart_rate'); const bp = it('blood_pressure'); const spo2 = it('spo2'); const hrv = it('hrv', 'rmssd') ?? it('hrv'); const sl = it('sleep_duration'); const dp = it('sleep_deep')
  const st = it('steps'); const tp = it('temperature'); const ss = it('stress_index'); const wt = it('weight'); const gl = it('glucose')
  const newest = r.items.reduce((a, x) => Math.max(a, new Date(x.measuredAt).getTime()), 0)
  const src = (x: LatestItem | undefined) => (x && x.source !== 'verified_record' && x.source !== 'import' ? { source: x.source, timeLabel: `${dm(new Date(x.measuredAt))} ${hm(new Date(x.measuredAt))}` } : undefined)
  const sources = { heartRate: src(hr), spo2: src(spo2), temperature: src(tp), sleep: src(sl), weight: src(wt), glucose: src(gl) }
  return {
    hr: hr?.value ?? 0, hrNote: '', sys: bp?.value ?? 0, dia: bp?.value2 ?? 0, bpTime: bp ? hm(new Date(bp.measuredAt)) : '', bpSource: (bp?.source === 'watch' || bp?.source === 'cuff' || bp?.source === 'manual' ? bp.source : 'manual'),
    spo2: spo2?.value ?? 0, hrv: hrv?.value ?? 0, sleepMin: sl?.value ?? 0, deepSleepMin: dp?.value ?? 0, steps: st?.value ?? 0, stepsDeltaPct: 0, tempC: tp?.value ?? 0, stress: ss?.value ?? 0,
    freshnessMin: newest ? Math.max(0, Math.round((Date.now() - newest) / 60_000)) : 0,
    ...(wt ? { weightKg: wt.value } : {}), ...(gl ? { glucose: gl.value } : {}),
    sources: Object.fromEntries(Object.entries(sources).filter(([, v]) => v)) as LatestVitals['sources'],
    have: { hr: !!hr, bp: !!bp, spo2: !!spo2, hrv: !!hrv, sleep: !!sl, steps: !!st, temp: !!tp, stress: !!ss },
    stale: r.items.some((x) => x.stale), lastSyncAt: r.lastSyncAt ?? null,
  }
}

const RANGE_MS: Record<Range, number> = { '1d': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, '90d': 90 * 86_400_000 }
interface SeriesDto { points: { t: string; avg?: number | null; avg2?: number | null; sum?: number | null; count: number; manualCount?: number }[] }
interface ManualDto { id: string; memberId: string; metric: Code; measuredAt: string; value: number; value2?: number | null; unit: string; context?: string | null; pulse?: number | null; note?: string | null; updatedAt?: string | null }
const manualOf = (x: ManualDto): ManualMeasurement => ({
  id: x.id, memberId: memberIds.toUi(x.memberId), metric: MANUAL_UI[x.metric] ?? 'heartRate', value: x.value, ...(x.value2 != null ? { value2: x.value2 } : {}), ...(x.pulse != null ? { pulse: x.pulse } : {}),
  unit: x.unit, measuredAt: localInput(x.measuredAt), source: 'manual', ...(x.context ? { context: CTX_IN[x.context] } : {}), ...(x.note ? { note: x.note } : {}), createdAt: x.measuredAt, ...(x.updatedAt ? { updatedAt: x.updatedAt } : {}),
})
const bodyOf = (i: ManualInput) => ({
  measuredAt: toInstant(i.measuredAt), value: i.value, ...(i.value2 !== undefined ? { value2: i.value2 } : {}), ...(i.pulse !== undefined ? { pulse: i.pulse } : {}),
  ...(i.context ? { context: CTX_OUT[i.context] } : {}), ...(i.note ? { note: i.note } : {}),
})

export const health: Pick<Services['health'], 'getLatest' | 'getSeries' | 'listManual' | 'addManual' | 'updateManual' | 'deleteManual'> = {
  getLatest: latestVitals,
  async getSeries(m, metric, range): Promise<MetricPoint[]> {
    const to = new Date(); const from = new Date(to.getTime() - RANGE_MS[range]); const hourly = range === '1d'
    const s = await api.get<SeriesDto>(`/members/${mid(m)}/vitals/${CODE[metric]}/series`, { from: from.toISOString(), to: to.toISOString(), resolution: hourly ? 'hour' : 'day', ...(metric === 'hrv' ? { variant: 'rmssd' } : {}) })
    const cumulative = metric === 'sleep' || metric === 'activity'
    return s.points.filter((p) => p.count > 0).flatMap((p) => {
      const v = cumulative ? p.sum ?? p.avg : p.avg
      if (v == null) return []
      const d = new Date(p.t)
      return [{ label: hourly ? hm(d) : dm(d), value: v, ...(p.avg2 != null ? { value2: p.avg2 } : {}), ...((p.manualCount ?? 0) > 0 && (p.manualCount ?? 0) === p.count ? { source: 'manual' as const } : {}) }]
    })
  },
  async listManual(m, metric) {
    const r = await api.get<Page<ManualDto>>(`/members/${mid(m)}/measurements`, { source: 'manual', ...(metric ? { metric: MANUAL_CODE[metric] } : {}), limit: 100 })
    return r.items.map(manualOf)
  },
  async addManual(m, metric, input) { return manualOf(await api.postKeyed<ManualDto>(`/members/${mid(m)}/measurements`, { metric: MANUAL_CODE[metric], ...bodyOf(input) })) },
  async updateManual(id, input) { return manualOf(await api.patch<ManualDto>(`/measurements/${id}`, bodyOf(input))) },
  async deleteManual(id) { await api.del(`/measurements/${id}`) },
}
