import type { Appointment } from '@/types/domain'
export const isUpcoming = (a: Appointment) => a.status === 'upcoming' || a.status === 'pending'
export const byDate = (a: Appointment, b: Appointment) => a.dateISO.localeCompare(b.dateISO)
export const patientLabel = (id: string) => (id === 'self' ? 'Cá nhân' : id === 'father' ? 'Bố — Nguyễn Văn Minh' : 'Mẹ — Trần Thị Lan')
