import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { SegmentedControl } from '@/components/ui/Controls'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'

export default function DoctorProfile() {
  const { doctorId = '' } = useParams(); const nav = useNavigate(); const active = useUi((s) => s.activeMemberId); const [patient, setPatient] = useState(active)
  const q = useSvc(['doctors'], () => services.appointment.doctors()); const hs = useSvc(['providers'], () => services.appointment.providers())
  return (
    <>
      <SubHeader title="Hồ sơ bác sĩ" back="/care/doctors" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const d = all.find((x) => x.id === doctorId); if (!d) return <ErrorState message="Không tìm thấy bác sĩ." />
          return (<>
            <Card className="flex flex-col items-center text-center gap-2"><div className="w-20 h-20 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name="person" className="text-[2.75rem]" /></div>
              <h2 className="font-title text-title-lg">{d.name}</h2><p className="font-body text-body-md text-secondary-text">Chuyên khoa {d.specialty}</p><p className="font-label text-label-md text-primary-dark">{hs.data?.find((h) => h.id === d.hospitalId)?.name}{d.experienceYears > 0 ? ` • ${d.experienceYears} năm kinh nghiệm` : ''}</p>
              {(d.rating > 0 || d.languages.length > 0) && <p className="font-label text-label-sm text-secondary-text">{d.rating > 0 ? `Đánh giá ${d.rating.toString().replace('.', ',')}/5` : ''}{d.rating > 0 && d.languages.length > 0 ? ' • ' : ''}{d.languages.join(', ')}</p>}</Card>
            {d.bio && <Section title="Chuyên môn điều trị"><p className="font-body text-body-md text-secondary-text text-pretty">{d.bio}</p></Section>}
            <Section title="Chọn người khám"><SegmentedControl label="Chọn người khám" value={patient} onChange={setPatient} options={[{ id: 'self', label: 'Của tôi' }, { id: 'father', label: 'Bố' }, { id: 'mother', label: 'Mẹ' }]} /></Section>
            <Button full onClick={() => nav(`/appointments/new/${d.id}?patient=${patient}`)}>Chọn ngày và giờ khám</Button></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
