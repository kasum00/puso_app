/** Directory, appointments, provider data requests and programs/goals (FRONTEND_API_MAPPING Phase 26). A request is never shown as confirmed until the provider says so. */
import type { Services } from '../interfaces'
import type { Appointment, AppointmentStatus, DataRequest, Doctor, EnrollmentInfo, GoalInfo, HealthcareProvider, MemberId, AccessScope } from '@/types/domain'
import { SCOPES } from '@/services/access/policy'
import { api, memberIds } from './client'

interface Page<T> { items: T[] }
const TZ = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), hourCycle: 'h23', ...o }).format(d)
const dateISO = (d: Date) => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' })
const hhmm = (d: Date) => fmt(d, { hour: '2-digit', minute: '2-digit' })
const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const dateLabel = (d: Date) => { const [y, m, dd] = dateISO(d).split('-'); return `${WD[new Date(`${y}-${m}-${dd}T12:00:00`).getDay()]}, ${dd}/${m}/${y}` }
/** A local calendar date + wall-clock time (what the pickers hold) → the instant the API wants. */
const instant = (iso: string, time: string) => new Date(`${iso}T${time}:00`).toISOString()

interface ProviderDto { id: string; name: string; address?: string | null; phone?: string | null; departments?: string[]; distanceKm?: number | null }
interface DoctorDto { id: string; name: string; title?: string | null; providerId: string; specialty: string; yearsExperience?: number | null; rating?: number | null; languages?: string[]; bio?: string | null }
interface AptDto { id: string; memberId: string; providerId: string; doctorId?: string | null; startsAt: string; status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'completed' | 'no_show'; reason?: string | null }
interface ReqDto { id: string; providerId: string; providerName: string; scopes: AccessScope[]; purpose: string; status: 'pending' | 'approved' | 'partially_approved' | 'declined' | 'expired'; windowDays?: number }
const APT_STATUS: Record<AptDto['status'], AppointmentStatus> = { pending: 'pending', confirmed: 'upcoming', completed: 'completed', cancelled: 'cancelled', declined: 'cancelled', no_show: 'cancelled' }
const aptOf = (a: AptDto): Appointment => { const d = new Date(a.startsAt); return { id: a.id, patientId: memberIds.toUi(a.memberId), doctorId: a.doctorId ?? '', hospitalId: a.providerId, dateISO: dateISO(d), dateLabel: dateLabel(d), time: hhmm(d), status: APT_STATUS[a.status], reason: a.reason ?? '' } }

export const appointment: Partial<Services['appointment']> = {
  async providers() {
    const [r, c] = await Promise.all([api.get<Page<ProviderDto>>('/providers', { limit: 100 }), api.get<Page<{ providerId: string }>>('/me/provider-connections')])
    const linked = new Set(c.items.map((x) => x.providerId))
    return r.items.map<HealthcareProvider>((p) => ({ id: p.id, name: p.name, address: p.address ?? '', distanceKm: p.distanceKm ?? 0, specialties: p.departments ?? [], hours: '', phone: p.phone ?? '', connected: linked.has(p.id), tagline: '' }))
  },
  async doctors() {
    const r = await api.get<Page<DoctorDto>>('/doctors', { limit: 100 })
    return r.items.map<Doctor>((d) => ({ id: d.id, name: [d.title, d.name].filter(Boolean).join(' '), specialty: d.specialty, hospitalId: d.providerId, experienceYears: d.yearsExperience ?? 0, rating: d.rating ?? 0, languages: d.languages ?? [], bio: d.bio ?? '', feeVnd: 0, nextSlot: '' }))
  },
  async list() { return (await api.get<Page<AptDto>>('/appointments', { limit: 100 })).items.map(aptOf) },
  async getAppointment(id) { return aptOf(await api.get<AptDto>(`/appointments/${id}`)) },
  async book(i) {
    const d = await api.get<DoctorDto>(`/doctors/${i.doctorId}`)
    const a = await api.postKeyed<AptDto>('/appointments', { memberId: memberIds.toApi(i.patientId), providerId: d.providerId, doctorId: i.doctorId, startsAt: instant(i.dateISO, i.time), ...(i.reason ? { reason: i.reason } : {}) })
    return aptOf(a)
  },
  async cancel(id) { await api.post(`/appointments/${id}/cancel`, {}) },
  async reschedule(id, iso, _label, time) { await api.patch(`/appointments/${id}`, { startsAt: instant(iso, time) }) },
  async availability(doctorId, from, to) {
    const r = await api.get<{ source: 'partner' | 'manual_schedule' | 'none'; slots: { startsAt: string; available: boolean }[] }>(`/doctors/${doctorId}/availability`, { from, to })
    return { source: r.source, slots: r.slots.filter((s) => s.available).map((s) => { const d = new Date(s.startsAt); return { startsAt: s.startsAt, time: hhmm(d), dateISO: dateISO(d) } }) }
  },
  async followUp(id) {
    const r = await api.get<{ source: 'provider' | 'user_entered' | 'none'; items: { kind: string; text: string; dueAt?: string | null }[] }>(`/appointments/${id}/follow-up`)
    return { source: r.source, items: r.items.map((x) => ({ kind: x.kind, text: x.text, dueLabel: x.dueAt ? `${dateISO(new Date(x.dueAt))}` : '' })) }
  },
  async dataRequests() {
    const r = await api.get<Page<ReqDto>>('/me/data-requests')
    return r.items.map<DataRequest>((x) => ({ id: x.id, providerId: x.providerId, providerName: x.providerName, doctorId: '', memberId: 'self', days: x.windowDays ?? 0, status: x.status === 'pending' ? 'pending' : x.status === 'declined' || x.status === 'expired' ? 'declined' : 'accepted',
      scopes: x.scopes.map((s) => ({ id: s, label: SCOPES.find((c) => c.id === s)?.label ?? s, granted: x.status !== 'pending' && x.status !== 'declined' })) }))
  },
  async respondDataRequest(id, accept, scopeIds) { await api.post(`/data-requests/${id}/respond`, accept ? { decision: 'approve', scopes: scopeIds } : { decision: 'decline' }) },
}

/* ───────── programs & goals ───────── */
interface ProgramDto { id: string; title: string; summary?: string; weeks: number; contentStatus: 'approved' | 'draft' }
interface EnrDto { id: string; programId: string; programTitle?: string; memberId: string; status: EnrollmentInfo['status']; currentWeek: number; progress?: number; actions?: { id: string; week?: number; title: string; done: boolean }[] }
interface GoalDto { id: string; memberId: string; title: string; target: { value: number; unit: string; period?: 'day' | 'week' }; progress: number; status: GoalInfo['status'] }
export const program: Services['program'] = {
  async listPrograms() { return (await api.get<Page<ProgramDto>>('/programs')).items.map((p) => ({ id: p.id, title: p.title, summary: p.summary ?? '', weeks: p.weeks, approved: p.contentStatus === 'approved' })) },
  async listEnrollments() { return (await api.get<Page<EnrDto>>('/program-enrollments')).items.map((e) => ({ id: e.id, programId: e.programId, title: e.programTitle ?? '', memberId: memberIds.toUi(e.memberId) as MemberId, status: e.status, currentWeek: e.currentWeek, progress: e.progress ?? 0, actions: (e.actions ?? []).map((a) => ({ id: a.id, title: a.title, done: a.done, week: a.week ?? 0 })) })) },
  async enrollIn(programId) { await api.postKeyed(`/programs/${programId}/enrollments`, { memberId: 'me', consentConfirmed: true }) },
  async setAction(enrollmentId, actionId, done) { await api.patch(`/program-enrollments/${enrollmentId}/actions/${actionId}`, { done }) },
  async listGoals(m) { return (await api.get<Page<GoalDto>>(`/members/${memberIds.toApi(m)}/goals`)).items.map((g) => ({ id: g.id, memberId: memberIds.toUi(g.memberId) as MemberId, title: g.title, target: g.target.value, unit: g.target.unit, period: g.target.period ?? 'day', progress: g.progress, status: g.status })) },
  async createGoal(g) { await api.postKeyed('/members/me/goals', { title: g.title, target: { value: g.target, unit: g.unit, period: g.period } }) },
  async checkIn(goalId, value) { await api.postKeyed(`/goals/${goalId}/check-ins`, { value }) },
  async weeklySummary(m) { const r = await api.get<{ weekStart: string; goals: { goalId: string; title?: string; progress: number }[] }>(`/members/${memberIds.toApi(m)}/goals/weekly-summary`); return { weekStart: r.weekStart, goals: r.goals.map((g) => ({ goalId: g.goalId, title: g.title ?? '', progress: g.progress })) } },
  async setGoalStatus(goalId, status) { await api.patch(`/goals/${goalId}`, { status }) },
}
