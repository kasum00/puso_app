import { Link } from 'react-router-dom'
import { MainHeader } from '@/components/layout/AppHeader'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

const services_ = [
  { icon: 'event_available', title: 'Đặt lịch khám', body: 'Chọn chuyên khoa và giờ phù hợp', to: '/care/doctors' },
  { icon: 'stethoscope', title: 'Tìm bác sĩ', body: 'Tim mạch, Thần kinh, Nội khoa', to: '/care/doctors' },
  { icon: 'local_hospital', title: 'Tìm bệnh viện', body: 'Cơ sở y tế liên kết gần bạn', to: '/care/hospitals' },
  { icon: 'spa', title: 'Chương trình sức khỏe', body: 'Kế hoạch vận động và dinh dưỡng', to: '/plan' },
  { icon: 'home_health', title: 'Cơ sở y tế đã kết nối', body: 'Quản lý chia sẻ dữ liệu với bệnh viện', to: '/care/providers' },
]
export default function CareServices() {
  const apts = useSvc(['appointments'], () => services.appointment.list())
  const docs = useSvc(['doctors'], () => services.appointment.doctors())
  const provs = useSvc(['providers'], () => services.appointment.providers())
  return (
    <>
      <MainHeader title="Chăm sóc" subtitle="Kết nối bác sĩ và phòng ngừa chủ động." />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Lịch khám sắp tới">
          <QueryBoundary q={apts} skeleton={<div className="skeleton h-32" />}>
            {(list) => {
              const a = [...list].filter((x) => x.status === 'upcoming' || x.status === 'pending').sort((p, q) => p.dateISO.localeCompare(q.dateISO))[0]
              if (!a) return <Card tone="missing" className="text-center"><p className="font-body text-body-md mb-3">Bạn chưa có lịch khám sắp tới.</p><LinkButton to="/care/doctors" variant="soft">Đặt lịch khám</LinkButton></Card>
              const d = docs.data?.find((x) => x.id === a.doctorId); const h = provs.data?.find((x) => x.id === a.hospitalId)
              return (
                <Card tone="mint" className="flex flex-col gap-3">
                  <p className="font-label text-label-md text-primary-dark tabular-nums">{a.dateLabel} • {a.time}</p>
                  <div><h3 className="font-title text-title-md">{d?.name}</h3><p className="font-body text-body-md text-secondary-text">{d?.specialty} • {h?.name}</p></div>
                  <span className="self-start px-2.5 py-1 rounded-full bg-card-surface font-label text-label-sm">{a.patientId === 'self' ? 'Bạn' : a.patientId === 'father' ? 'Bố' : 'Mẹ'}</span>
                  <div className="grid grid-cols-2 gap-2"><LinkButton to="/appointments" variant="primary">Xem chi tiết</LinkButton><LinkButton to="/appointments" variant="outline">Đổi lịch</LinkButton></div>
                </Card>
              )
            }}
          </QueryBoundary>
        </Section>
        <Section title="Chương trình trọng tâm">
          <Link to="/prevention" className="bg-card-surface border border-border-subtle rounded-xl overflow-hidden flex flex-col hover:border-primary-deep-teal transition-colors duration-state-change">
            <div className="h-28 bg-soft-mint flex items-center justify-center text-primary-deep-teal"><Icon name="shield_with_heart" className="text-[3.5rem]" /></div>
            <div className="p-4 flex flex-col gap-1.5"><h3 className="font-title text-title-md">Phòng ngừa đột quỵ</h3><p className="font-body text-body-md text-secondary-text">Theo dõi huyết áp, nhịp tim và đánh giá nguy cơ định kỳ cùng bác sĩ chuyên khoa.</p>
              <span className="font-label text-label-lg text-primary-dark inline-flex items-center gap-1 min-h-[48px]">Tìm hiểu chương trình<Icon name="arrow_forward" className="text-[1.25rem]" /></span></div>
          </Link>
        </Section>
        <Section title="Dịch vụ y tế">
          <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden">
            {services_.map((s) => (
              <Link key={s.title} to={s.to} className="flex items-center gap-3 p-4 min-h-[72px] hover:bg-app-background transition-colors duration-state-change">
                <div className="w-11 h-11 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name={s.icon} className="text-[1.5rem]" /></div>
                <div className="flex-1 min-w-0"><p className="font-title text-title-md">{s.title}</p><p className="font-label text-label-md text-secondary-text">{s.body}</p></div>
                <Icon name="chevron_right" className="text-secondary-text" />
              </Link>))}
          </div>
        </Section>
      </main>
    </>
  )
}
