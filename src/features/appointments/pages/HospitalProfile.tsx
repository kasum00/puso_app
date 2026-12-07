import { Link, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

const counts: Record<string, string> = { 'Tim mạch': '12 bác sĩ', 'Thần kinh': '8 bác sĩ', 'Nội khoa': '15 bác sĩ', 'Cấp cứu đột quỵ': '6 bác sĩ' }
export default function HospitalProfile() {
  const { providerId = '' } = useParams(); const q = useSvc(['providers'], () => services.appointment.providers())
  return (
    <>
      <SubHeader title="Thông tin bệnh viện" back="/care/hospitals" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const p = all.find((x) => x.id === providerId); if (!p) return <ErrorState message="Không tìm thấy cơ sở y tế." />
          return (<>
            <Card className="flex flex-col gap-3"><div className="w-full h-28 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name="local_hospital" className="text-[3.5rem]" /></div>
              <h2 className="font-title text-title-lg">{p.name}</h2><p className="font-body text-body-md text-secondary-text">{p.address}</p>
              <div className="flex flex-wrap gap-2 items-center">{p.connected && <StatusPill status="stable" label="Liên kết PUSO" />}{p.hours && <span className="font-label text-label-md text-secondary-text">{p.hours}</span>}</div>
              <a href={`tel:${p.phone.replace(/\s/g, '')}`} className="font-label text-label-lg text-primary-dark inline-flex items-center gap-1 min-h-[48px]"><Icon name="call" className="text-[1.25rem]" />{p.phone}</a></Card>
            <Section title="Chuyên khoa nổi bật"><div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{p.specialties.map((s) => <Link key={s} to="/care/doctors" className="flex items-center justify-between p-4 min-h-[56px]"><span className="font-title text-title-md">{s}</span><span className="font-label text-label-md text-primary-dark">{counts[s] ?? ''}</span></Link>)}</div></Section>
            <LinkButton to="/care/doctors" full>Chọn bác sĩ tại bệnh viện này</LinkButton></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
