/** Lối sống tự khai (Phase 32). Chỉ dữ liệu thật từ API; không dữ liệu minh họa. Số bước/phút/giờ ngủ do máy chủ lưu như số đo nhập tay. */
import type { Services } from '../interfaces'
import type { LifestyleEntryInfo, LifestyleGoalInfo, LifestylePillar, LifestyleReminderInfo, LifestyleSummaryInfo, PillarState } from '@/types/domain'
import { api, memberIds } from './client'

interface EntryDto {
  id: string; pillar: LifestylePillar; localDate: string; occurredAt: string; source: 'self_report'
  steps: number | null; activeMinutes: number | null; workoutType: string | null; sleepMinutes: number | null; bedtime: string | null; wakeTime: string | null; awakenings: number | null; note: string | null
  kind: LifestyleEntryInfo['kind']; mealType: string | null; foodGroups: string[]; description: string | null; portion: string | null
  vegetableTimes: number | null; fruitTimes: number | null; sugaryDrinkTimes: number | null; saltyFoodTimes: number | null
  stressLevel: number | null; mood: number | null; triggers: string[]; relaxationType: string | null; relaxationMinutes: number | null; substance: string | null; substanceCount: number | null
  socialType: string | null; socialWith: string | null; socialMinutes: number | null; supportLevel: number | null
}
const entry = (e: EntryDto): LifestyleEntryInfo => ({ id: e.id, pillar: e.pillar, localDate: e.localDate, occurredAt: e.occurredAt, source: 'self_report', steps: e.steps, activeMinutes: e.activeMinutes, workoutType: e.workoutType, sleepMinutes: e.sleepMinutes, bedtime: e.bedtime, wakeTime: e.wakeTime, awakenings: e.awakenings, note: e.note, kind: e.kind, mealType: e.mealType, foodGroups: e.foodGroups, description: e.description, portion: e.portion, vegetableTimes: e.vegetableTimes, fruitTimes: e.fruitTimes, sugaryDrinkTimes: e.sugaryDrinkTimes, saltyFoodTimes: e.saltyFoodTimes, stressLevel: e.stressLevel, mood: e.mood, triggers: e.triggers, relaxationType: e.relaxationType, relaxationMinutes: e.relaxationMinutes, substance: e.substance, substanceCount: e.substanceCount, socialType: e.socialType, socialWith: e.socialWith, socialMinutes: e.socialMinutes, supportLevel: e.supportLevel })
interface GoalDto { id: string; pillar: LifestylePillar; measure: string; direction: 'at_least' | 'at_most'; target: number; period: 'day' | 'week'; status: LifestyleGoalInfo['status']; dueDate: string | null; periodStart: string; periodEnd: string; progress: LifestyleGoalInfo['progress'] }
const goal = (g: GoalDto): LifestyleGoalInfo => ({ id: g.id, pillar: g.pillar, measure: g.measure, direction: g.direction, target: g.target, period: g.period, status: g.status, dueDate: g.dueDate, periodStart: g.periodStart, periodEnd: g.periodEnd, progress: { value: g.progress.value, state: g.progress.state, fraction: g.progress.fraction } })
interface ReminderDto { id: string; pillar: LifestylePillar; localTime: string; weekdays: number[]; enabled: boolean; nextDueAt: string | null }
const reminder = (r: ReminderDto): LifestyleReminderInfo => ({ id: r.id, pillar: r.pillar, localTime: r.localTime, weekdays: r.weekdays, enabled: r.enabled, nextDueAt: r.nextDueAt })
const M = memberIds.toApi
const PURPOSE = 'lifestyle_self_report'

export const lifestyle: Services['lifestyle'] = {
  async overview(m) { return (await api.get<{ pillars: PillarState[] }>(`/members/${M(m)}/lifestyle/overview`)).pillars },
  async summary(m, pillar, days) {
    const r = await api.get<{ status: 'available' | 'no_data'; from: string; to: string; days: number; daysWithData: number; activity: never; sleep: never; nutrition: LifestyleSummaryInfo['nutrition']; stress: LifestyleSummaryInfo['stress']; substances: LifestyleSummaryInfo['substances']; social: LifestyleSummaryInfo['social'] }>(`/members/${M(m)}/lifestyle/summary`, { pillar, days })
    return { status: r.status, from: r.from, to: r.to, days: r.days, daysWithData: r.daysWithData, activity: r.activity, sleep: r.sleep, nutrition: r.nutrition, stress: r.stress, substances: r.substances, social: r.social }
  },
  async listEntries(m, pillar) { return (await api.get<{ items: EntryDto[] }>(`/members/${M(m)}/lifestyle/entries`, { pillar, limit: 50 })).items.map(entry) },
  async consentGranted() { const r = await api.get<{ items: { purpose: string; granted: boolean }[] }>('/me/consents'); return r.items.some((c) => c.purpose === PURPOSE && c.granted) },
  async grantConsent() { const r = await api.get<{ items: { purpose: string; textVersion: string }[] }>('/me/consents'); await api.put(`/me/consents/${PURPOSE}`, { granted: true, textVersion: r.items.find((c) => c.purpose === PURPOSE)?.textVersion ?? '0', source: 'settings' }) },
  async addActivity(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'activity', occurredAt: new Date().toISOString(), ...i })) },
  async addSleep(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'sleep', bedtime: new Date(i.bedtime).toISOString(), wakeTime: new Date(i.wakeTime).toISOString(), ...(i.awakenings !== undefined ? { awakenings: i.awakenings } : {}), ...(i.note ? { note: i.note } : {}) })) },
  async addMeal(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'nutrition', kind: 'meal', ...i, occurredAt: new Date(i.occurredAt).toISOString() })) },
  async addHabit(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'nutrition', kind: 'diet_habit', ...i })) },
  async addStress(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'stress', kind: 'stress_checkin', ...i, occurredAt: new Date(i.occurredAt).toISOString() })) },
  async addRelaxation(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'stress', kind: 'relaxation', ...i, occurredAt: new Date(i.occurredAt).toISOString() })) },
  async addSocial(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'social', kind: 'social_contact', ...i, occurredAt: new Date(i.occurredAt).toISOString() })) },
  async addSubstance(i) { return entry(await api.postKeyed<EntryDto>('/members/me/lifestyle/entries', { pillar: 'substances', kind: 'substance_log', ...i })) },
  async updateEntry(id, patch) { return entry(await api.patch<EntryDto>(`/lifestyle/entries/${id}`, { ...patch, ...(patch.occurredAt ? { occurredAt: new Date(patch.occurredAt).toISOString() } : {}) })) },
  async deleteEntry(id) { await api.del(`/lifestyle/entries/${id}`) },
  async listGoals(m, pillar) { return (await api.get<{ items: GoalDto[] }>(`/members/${M(m)}/lifestyle/goals`, pillar ? { pillar } : undefined)).items.map(goal) },
  async addGoal(i) { return goal(await api.postKeyed<GoalDto>('/members/me/lifestyle/goals', { pillar: i.pillar, measure: i.measure, direction: i.direction, target: i.target, period: i.period })) },
  async updateGoal(id, patch) { return goal(await api.patch<GoalDto>(`/lifestyle/goals/${id}`, patch)) },
  async listReminders() { return (await api.get<{ items: ReminderDto[] }>('/lifestyle/reminders')).items.map(reminder) },
  async addReminder(i) { return reminder(await api.postKeyed<ReminderDto>('/lifestyle/reminders', i)) },
  async updateReminder(id, patch) { return reminder(await api.patch<ReminderDto>(`/lifestyle/reminders/${id}`, patch)) },
  async deleteReminder(id) { await api.del(`/lifestyle/reminders/${id}`) },
}
