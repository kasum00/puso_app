import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Section } from '@/components/ui/Card'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'

const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(2026, 11, 3 + i); return d }).filter((d) => d.getDay() !== 0)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const label = (d: Date) => `${WD[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/2026`
const SLOTS = ['08:30', '09:00', '09:30', '10:00', '10:30', '11:00']
export default function DateTimePicker() {
  const { doctorId = '' } = useParams(); const [sp] = useSearchParams(); const nav = useNavigate()
  const patient = sp.get('patient') ?? 'self'; const reschedule = sp.get('reschedule')
  const doc = useSvc(['doctors'], () => services.appointment.doctors()); const apts = useSvc(['appointments'], () => services.appointment.list())
  const resch = useAct(services.appointment.reschedule, { success: 'Đã đổi lịch khám' })
  const [date, setDate] = useState(days.find((d) => d.getDate() === 5) ?? days[0]); const [time, setTime] = useState<string | null>(null)
  const taken = useMemo(() => new Set((apts.data ?? []).filter((a) => a.status !== 'cancelled' && a.status !== 'completed' && a.doctorId === doctorId && a.id !== reschedule && a.dateISO === iso(date)).map((a) => a.time)), [apts.data, date, doctorId, reschedule])
  const who = patient === 'self' ? 'Bạn' : patient === 'father' ? 'Bố' : 'Mẹ'
  const next = async () => {
    if (!time) return
    if (reschedule) { if (await resch.attempt(reschedule, iso(date), label(date), time)) nav('/appointments'); return }
    nav(`/appointments/draft/confirmation?doctor=${doctorId}&patient=${patient}&date=${iso(date)}&time=${time}`)
  }
  return (
    <>
      <SubHeader title="Chọn ngày và giờ khám" subtitle={`${doc.data?.find((d) => d.id === doctorId)?.name ?? ''} • ${who}`} onBack={() => nav(-1)} />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Tháng 12, 2026">
          <div role="listbox" aria-label="Chọn ngày khám" className="flex gap-2 overflow-x-auto pb-1">{days.map((d) => { const on = iso(d) === iso(date); return (
            <button key={iso(d)} type="button" role="option" aria-selected={on} onClick={() => { setDate(d); setTime(null) }} className={cn('min-w-[76px] min-h-[72px] rounded-lg border flex flex-col items-center justify-center cursor-pointer', on ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}>
              <span className="font-label text-label-sm">{WD[d.getDay()]}</span><span className="font-title text-title-md tabular-nums">{String(d.getDate()).padStart(2, '0')}/{String(d.getMonth() + 1).padStart(2, '0')}</span></button>) })}</div></Section>
        <QueryBoundary q={apts}>{() => (
          <Section title="Khung giờ còn trống (Buổi sáng)"><div role="listbox" aria-label="Chọn khung giờ" className="grid grid-cols-3 gap-2">{SLOTS.map((s) => { const dis = taken.has(s); const on = time === s; return (
            <button key={s} type="button" role="option" aria-selected={on} aria-disabled={dis} disabled={dis} onClick={() => setTime(s)} className={cn('min-h-[48px] rounded-md border font-label text-label-lg tabular-nums', dis ? 'bg-missing-surface text-missing-data line-through' : on ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle hover:border-primary-deep-teal')}>{s}</button>) })}</div></Section>)}</QueryBoundary>
        <Button full disabled={!time || resch.pending} onClick={() => void next()}>{reschedule ? 'Xác nhận đổi lịch' : 'Tiếp tục xác nhận'}</Button>
        {!time && <p className="font-label text-label-sm text-secondary-text text-center">Hãy chọn một khung giờ để tiếp tục.</p>}
      </main>
    </>
  )
}
