/** Records (secure upload → async scan → short-lived download) and reports (snapshots + share links) — FRONTEND_API_MAPPING Phase 25/26. */
import type { Services } from '../interfaces'
import type { HealthRecord, HealthReport, LifestyleReportInfo, MemberId, ReportSection } from '@/types/domain'
import { ApiError, NetworkError, api, memberIds } from './client'

interface Page<T> { items: T[] }
const day = (iso?: string | null) => (iso ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' }).format(new Date(iso)) : '')
const clock = (iso: string) => new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
interface RecDto { id: string; memberId: string; type: HealthRecord['kind'] | 'other'; title: string; recordedAt: string; providerName?: string | null; origin: HealthRecord['origin']; verification: 'verified' | 'unverified'; summary?: string | null; file?: { scanStatus: NonNullable<HealthRecord['scanStatus']> } | null }
const recOf = (r: RecDto): HealthRecord => ({ id: r.id, memberId: memberIds.toUi(r.memberId), title: r.title, dateLabel: day(r.recordedAt), provider: r.providerName ?? '', kind: r.type === 'other' ? 'upload' : r.type, origin: r.origin, summary: r.summary ?? '', ...(r.file ? { scanStatus: r.file.scanStatus } : {}), verified: r.verification === 'verified' })

/** PUT the bytes straight to object storage with the exact headers the ticket demands; progress is only measurable client-side (XHR). */
function putFile(url: string, headers: Record<string, string>, file: File, onProgress?: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('PUT', url)
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v)
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)) }
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new ApiError(x.status, 'UPLOAD_FAILED', 'Tải tệp lên kho lưu trữ không thành công. Hãy thử lại.')))
    x.onerror = () => reject(new NetworkError())
    x.send(file)
  })
}

export const record: Partial<Services['record']> = {
  async list(m) { return (await api.get<Page<RecDto>>(`/members/${memberIds.toApi(m)}/records`, { limit: 100 })).items.map(recOf) },
  async get(id) { return recOf(await api.get<RecDto>(`/records/${id}`)) },
  async uploadFile({ memberId, title, type, file, onProgress }) {
    const t = await api.post<{ fileId: string; uploadUrl: string; headers: Record<string, string> }>(`/members/${memberIds.toApi(memberId)}/records/uploads`, { fileName: file.name, mime: /\.zip$/i.test(file.name) ? 'application/zip' : file.type, size: file.size }, { idempotencyKey: crypto.randomUUID() })
    await putFile(t.uploadUrl, t.headers, file, onProgress)
    return recOf(await api.postKeyed<RecDto>(`/members/${memberIds.toApi(memberId)}/records`, { fileId: t.fileId, type, title }))
  },
  async fileLink(id) { const r = await api.get<{ url: string; expiresAt: string }>(`/records/${id}/file`); return { url: r.url, expiresLabel: clock(r.expiresAt) } },
}

/* ───────── reports ───────── */
interface RepDto { id: string; kind: 'personal' | 'family'; generatedAt: string; period: { from: string; to: string }; sections: { code: string; title: string; memberId?: string; scope?: string; data: unknown }[]; excluded: { memberId: string; scope: string }[]; snapshot?: boolean }
const bullet = (data: unknown): string[] => {
  if (data == null) return []
  if (Array.isArray(data)) return data.length ? data.map((x) => (typeof x === 'object' ? Object.values(x as object).filter((v) => typeof v !== 'object').join(' • ') : String(x))) : ['Không có dữ liệu trong kỳ này.']
  if (typeof data === 'object') return Object.entries(data as object).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => `${k}: ${String(v)}`)
  return [String(data)]
}
const reportOf = (r: RepDto): HealthReport => ({
  id: r.id, scope: r.kind, title: r.kind === 'family' ? 'Báo cáo sức khỏe gia đình' : 'Báo cáo sức khỏe cá nhân', periodLabel: `${r.period.from} → ${r.period.to}`,
  generatedFrom: r.snapshot ? `Bản chụp lúc ${day(r.generatedAt)} ${clock(r.generatedAt)} — nội dung không đổi` : `Dữ liệu hiện tại lúc ${clock(r.generatedAt)}`,
  sections: [...r.sections.map<ReportSection>((s) => ({ title: s.title, lines: bullet(s.data), ...(s.memberId ? { memberId: memberIds.toUi(s.memberId) as MemberId } : {}) })),
    ...(r.excluded.length ? [{ title: 'Không có trong báo cáo (chưa được chia sẻ)', lines: r.excluded.map((e) => `${e.scope}`) }] : [])],
})
interface ShareDto { id: string; recipientName?: string | null; recipientType: string; expiresAt: string; status: 'active' | 'revoked' | 'expired'; viewCount?: number }
interface LifeData { pillars: LifestyleReportInfo['groups'][number]['pillars']; goals: LifestyleReportInfo['groups'][number]['goals'] }
const lifestyleOf = (memberId: MemberId, r: RepDto): LifestyleReportInfo => ({
  memberId, period: r.period, generatedAt: r.generatedAt,
  groups: r.sections.filter((s) => s.code === 'lifestyle' || s.code === 'lifestyle_sensitive').map((s) => ({ group: s.code as 'lifestyle' | 'lifestyle_sensitive', pillars: (s.data as LifeData).pillars, goals: (s.data as LifeData).goals })),
  excluded: r.excluded.map((e) => e.scope).filter((x): x is 'lifestyle' | 'lifestyle_sensitive' => x === 'lifestyle' || x === 'lifestyle_sensitive'),
})
const range = () => { const to = new Date(); const from = new Date(to.getTime() - 30 * 86_400_000); const d = (x: Date) => x.toISOString().slice(0, 10); return { from: d(from), to: d(to) } }

export const report: Partial<Services['report']> = {
  async get(scope) { return reportOf(await api.get<RepDto>(`/reports/${scope}`, range())) },
  /** Freezes a snapshot of the personal report, then issues a link. The URL exists only in this response — the server never shows it again. */
  async share(scope, _recipient, days) {
    if (scope === 'family') throw new ApiError(422, 'UNSUPPORTED', 'Chỉ báo cáo cá nhân có thể chia sẻ bằng liên kết.')
    const snap = await api.postKeyed<RepDto>('/reports', { kind: 'personal', ...range() })
    const s = await api.post<{ url?: string | null }>(`/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + days * 86_400_000).toISOString() }, { idempotencyKey: crypto.randomUUID() })
    return { url: s.url ?? undefined }
  },
  async shares() { return (await api.get<Page<ShareDto>>('/reports/shares')).items.map((s) => ({ id: s.id, recipient: s.recipientName ?? 'Liên kết', scope: s.recipientType === 'link' ? 'Liên kết chia sẻ' : s.recipientType, expiry: day(s.expiresAt), status: s.status, views: s.viewCount ?? 0 })) },
  async revokeShare(id) { await api.del(`/reports/shares/${id}`) },
  /** Phase 37. Self → the personal report; a relative → the family report restricted to that member. Opt-in sections; the server decides what the viewer may see RIGHT NOW. */
  async lifestyle(memberId, days = 30) {
    const self = memberId === 'self' || memberIds.toApi(memberId) === 'me'
    const r = await api.get<RepDto>(`/reports/${self ? 'personal' : 'family'}`, { days, sections: 'lifestyle,lifestyle_sensitive', ...(self ? {} : { memberIds: memberIds.toApi(memberId) }) })
    return lifestyleOf(memberId, r)
  },
  /** A link carries only the non-private pillars; the snapshot is frozen with just that section. */
  async shareLifestyle(days) {
    const to = new Date(); const from = new Date(to.getTime() - 29 * 86_400_000); const d = (x: Date) => new Intl.DateTimeFormat('en-CA').format(x) // the person's own local date, not UTC
    const snap = await api.postKeyed<RepDto>('/reports', { kind: 'personal', from: d(from), to: d(to), sections: ['lifestyle'] })
    const s = await api.post<{ url?: string | null }>(`/reports/${snap.id}/shares`, { recipientType: 'link', expiresAt: new Date(Date.now() + days * 86_400_000).toISOString() }, { idempotencyKey: crypto.randomUUID() })
    return { url: s.url ?? undefined }
  },
}
