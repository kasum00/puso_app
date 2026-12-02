import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { SegmentedControl } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { byDate, isUpcoming, patientLabel } from '@/utils/appointments'
import type { Appointment } from '@/types/domain'

export default function AppointmentManagement() {
  const nav = useNavigate(); const [tab, setTab] = useState<'up' | 'done'>('up'); const [cancel, setCancel] = useState<Appointment | null>(null)
  const q = useSvc(['appointments'], () => services.appointment.list()); const docs = useSvc(['doctors'], () => services.appointment.doctors()); const hs = useSvc(['providers'], () => services.appointment.providers())
  const cancelAct = useAct(services.appointment.cancel, { success: 'Đã hủy lịch khám' })
  const doc = (a: Appointment) => docs.data?.find((d) => d.id === a.doctorId); const hosp = (a: Appointment) => hs.data?.find((h) => h.id === a.hospitalId)
  return (
    <>
      <SubHeader title="Quản lý lịch khám" back="/care" right={<LinkButton to="/care/hospitals" variant="soft" icon="add" className="px-3">Đặt mới</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const up = all.filter(isUpcoming).sort(byDate); const done = all.filter((a) => a.status === 'completed').sort((a, b) => b.dateISO.localeCompare(a.dateISO))
          return (<>
            <SegmentedControl label="Trạng thái lịch khám" value={tab} onChange={setTab} options={[{ id: 'up', label: `Sắp tới (${up.length})` }, { id: 'done', label: `Đã hoàn thành (${done.length})` }]} />
            {tab === 'up' ? (up.length === 0 ? <EmptyState icon="event_busy" title="Chưa có lịch hẹn" body="Đặt lịch khám để được theo dõi cùng bác sĩ." action={<LinkButton to="/care/hospitals" variant="soft">Đặt lịch khám</LinkButton>} /> : (
              <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Lịch hẹn sắp tới</h2>{up.map((a) => (
                <article key={a.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">{a.status === 'upcoming' ? <StatusPill status="stable" label="Đã xác nhận" /> : <StatusPill status="attention" label="Chờ xác nhận" />}<span className="px-2.5 py-1 rounded-full bg-missing-surface font-label text-label-sm text-on-missing-surface">{patientLabel(a.patientId)}</span></div>
                  <p className="font-label text-label-md text-primary-dark tabular-nums">{a.dateLabel} • {a.time}</p><h3 className="font-title text-title-md">{doc(a)?.name}</h3><p className="font-label text-label-md text-secondary-text">{doc(a)?.specialty} • {a.status === 'pending' ? a.reason : hosp(a)?.name}</p>
                  {a.note && <p className="font-label text-label-sm text-secondary-text flex gap-1"><Icon name="description" className="text-[16px]" />{a.note}</p>}
                  <div className="grid grid-cols-2 gap-2 pt-1"><Button variant="outline" onClick={() => nav(`/appointments/new/${a.doctorId}?patient=${a.patientId}&reschedule=${a.id}`)}>Đổi lịch</Button><Button variant="dangerSoft" onClick={() => setCancel(a)}>Hủy lịch</Button></div>
                </article>))}</section>)) : (
              <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Lịch sử gần đây</h2>{done.length === 0 ? <EmptyState title="Chưa có lịch sử" body="Các lịch đã hoàn thành sẽ xuất hiện ở đây." /> : (
                <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{done.map((a) => (
                  <Link key={a.id} to={`/appointments/${a.id}/follow-up`} className="flex items-center gap-3 p-4 min-h-[72px]"><div className="flex-1"><p className="font-label text-label-sm text-secondary-text tabular-nums">{a.dateLabel} • Đã hoàn thành</p><p className="font-title text-title-md">{a.reason === 'Khám Tim mạch' ? `${doc(a)?.name} • Tim mạch` : a.reason}</p><p className="font-label text-label-sm text-on-stable-surface">{a.note}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>))}</div>)}</section>)}
          </>)
        }}</QueryBoundary>
        <ConfirmDialog open={!!cancel} danger title="Hủy lịch khám?" message={cancel ? `${cancel.dateLabel} • ${cancel.time} với ${doc(cancel)?.name}. Hành động này sẽ hủy lịch hẹn.` : ''} confirmLabel="Hủy lịch" cancelLabel="Giữ lịch" onCancel={() => setCancel(null)} onConfirm={() => { if (cancel) void cancelAct.run(cancel.id); setCancel(null) }} />
      </main>
    </>
  )
}
