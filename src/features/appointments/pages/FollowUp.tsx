import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { patientLabel } from '@/utils/appointments'

export default function FollowUp() {
  const { appointmentId = '' } = useParams(); const q = useSvc(['appointment', appointmentId], () => services.appointment.getAppointment(appointmentId))
  const fu = useSvc(['followup', appointmentId], () => services.appointment.followUp(appointmentId)); const docs = useSvc(['doctors'], () => services.appointment.doctors()); const hs = useSvc(['providers'], () => services.appointment.providers()); const all = useSvc(['appointments'], () => services.appointment.list())
  return (
    <>
      <SubHeader title="Theo dõi sau khám" subtitle={q.data ? `Khám ngày ${q.data.dateLabel} • ${patientLabel(q.data.patientId)}` : ''} back="/appointments" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(a) => {
          const d = docs.data?.find((x) => x.id === a.doctorId); const next = all.data?.find((x) => x.patientId === a.patientId && (x.status === 'upcoming' || x.status === 'pending'))
          return (<>
            <Card className="flex flex-col gap-1"><h2 className="font-title text-title-md">{d?.name} • {d?.specialty}</h2><p className="font-label text-label-md text-secondary-text">{hs.data?.find((h) => h.id === a.hospitalId)?.name}</p></Card>
            {apiMode === 'http' ? (
              <Section title="Hướng dẫn cần thực hiện">{fu.data && fu.data.items.length > 0 ? <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{fu.data.items.map((x) => <li key={x.text} className="p-4"><p className="font-title text-title-md">{x.text}</p>{x.dueLabel && <p className="font-label text-label-md text-secondary-text">{x.dueLabel}</p>}</li>)}</ul> : <p className="font-body text-body-md text-secondary-text">Cơ sở chưa gửi hướng dẫn sau khám. PUSO không tự tạo hướng dẫn.</p>}</Section>
            ) : (<Section title="Hướng dẫn cần thực hiện"><ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
              {[{ i: 'check_circle', t: 'Duy trì Amlodipine 5mg buổi sáng', s: 'Đã đồng bộ vào Trung tâm quản lý thuốc' }, { i: 'monitor_heart', t: 'Đo huyết áp sáng & tối hằng ngày', s: 'Ghi lại để bác sĩ xem khi tái khám' }].map((x) => <li key={x.t} className="p-4 flex gap-3"><Icon name={x.i} className="text-primary-deep-teal text-[1.5rem]" /><div><p className="font-title text-title-md">{x.t}</p><p className="font-label text-label-md text-secondary-text">{x.s}</p></div></li>)}</ul></Section>)}
            <p className="font-label text-label-sm text-secondary-text">Hướng dẫn do bác sĩ đưa ra. PUSO không tự thay đổi liều thuốc; hãy hỏi bác sĩ hoặc dược sĩ nếu có thắc mắc.</p>
            <Section title="Lịch tái khám kế tiếp">{next ? <Card tone="mint" className="flex items-center justify-between gap-3"><span className="font-title text-title-md text-primary-dark tabular-nums">{next.dateLabel} • {next.time}</span><LinkButton to="/appointments" variant="outline">Xem lịch</LinkButton></Card> : <p className="font-body text-body-md text-secondary-text">Chưa có lịch tái khám.</p>}</Section></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
