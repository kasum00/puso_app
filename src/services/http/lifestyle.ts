/** Lối sống tự khai (Phase 32). Chỉ dữ liệu thật từ API; không dữ liệu minh họa. Số bước/phút/giờ ngủ do máy chủ lưu như số đo nhập tay. */
import type { Services } from '../interfaces'
import type { LifestyleEntryInfo, LifestylePillar, PillarState } from '@/types/domain'
import { api, memberIds } from './client'

interface EntryDto {
  id: string; pillar: LifestylePillar; localDate: string; occurredAt: string; source: 'self_report'
  steps: number | null; activeMinutes: number | null; workoutType: string | null; sleepMinutes: number | null; bedtime: string | null; wakeTime: string | null; awakenings: number | null; note: string | null
}
const entry = (e: EntryDto): LifestyleEntryInfo => ({ id: e.id, pillar: e.pillar, localDate: e.localDate, occurredAt: e.occurredAt, source: 'self_report', steps: e.steps, activeMinutes: e.activeMinutes, workoutType: e.workoutType, sleepMinutes: e.sleepMinutes, bedtime: e.bedtime, wakeTime: e.wakeTime, awakenings: e.awakenings, note: e.note })
const M = memberIds.toApi
const PURPOSE = 'lifestyle_self_report'

export const lifestyle: Services['lifestyle'] = {
  async overview(m) { return (await api.get<{ pillars: PillarState[] }>(`/members/${M(m)}/lifestyle/overview`)).pillars },
  async summary(m, pillar, days) {
    const r = await api.get<{ status: 'available' | 'no_data'; from: string; to: string; days: number; daysWithData: number; activity: never; sleep: never }>(`/members/${M(m)}/lifestyle/summary`, { pillar, days })
    return { status: r.status, from: r.from, to: r.to, days: r.days, daysWithData: r.daysWithData, activity: r.activity, sleep: r.sleep }
  },
  async listEntries(m, pillar) { return (await api.get<{ items: EntryDto[] }>(`/members/${M(m)}/lifestyle/entries`, { pillar, limit: 50 })).items.map(entry) },
  async consentGranted() { const r = await api.get<{ items: { purpose: string; granted: boolean }[] }>('/me/consents'); return r.items.some((c) => c.purpose === PURPOSE && c.granted) },
  async grantConsent() { const r = await api.get<{ items: { purpose: string; textVersion: string }[] }>('/me/consents'); await api.put(`/me/consents/${PURPOSE}`, { granted: true, textVersion: r.items.find((c) => c.purpose === PURPOSE)?.textVersion ?? '0', source: 'settings' }) },
  async addActivity(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'activity', occurredAt: new Date().toISOString(), ...i })) },
  async addSleep(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'sleep', bedtime: new Date(i.bedtime).toISOString(), wakeTime: new Date(i.wakeTime).toISOString(), ...(i.awakenings !== undefined ? { awakenings: i.awakenings } : {}), ...(i.note ? { note: i.note } : {}) })) },
  async deleteEntry(id) { await api.del(`/lifestyle/entries/${id}`) },
}
