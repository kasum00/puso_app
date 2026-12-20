import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function DoctorDiscovery() {
  const [text, setText] = useState(''); const q = useSvc(['doctors'], () => services.appointment.doctors()); const hs = useSvc(['providers'], () => services.appointment.providers())
  return (
    <>
      <SubHeader title="Tìm bác sĩ" back="/care" />
      <main className="px-page-margin flex flex-col gap-section">
        <label className="relative block"><span className="sr-only">Tìm bác sĩ theo tên hoặc chuyên khoa</span><Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-secondary-text" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tên bác sĩ, chuyên khoa..." className="w-full min-h-[48px] pl-12 pr-4 rounded-full border border-border-subtle bg-card-surface font-body text-body-md outline-none focus:border-primary-deep-teal" /></label>
        <QueryBoundary q={q}>{(all) => {
          const list = all.filter((d) => d.id !== 'doc-thuha').filter((d) => (d.name + d.specialty).toLowerCase().includes(text.trim().toLowerCase()))
          if (!list.length) return <EmptyState icon="person_search" title="Không tìm thấy bác sĩ" body="Hãy thử tên hoặc chuyên khoa khác." />
          return <div className="flex flex-col gap-3">{list.map((d) => (
            <Link key={d.id} to={`/care/doctors/${d.id}`} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3 items-center hover:border-primary-deep-teal transition-colors duration-state-change">
              <div className="w-14 h-14 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name="person" className="text-[1.75rem]" /></div>
              <div className="flex-1 min-w-0"><h2 className="font-title text-title-md">{d.name}</h2><p className="font-label text-label-md text-secondary-text">{d.specialty} • {hs.data?.find((h) => h.id === d.hospitalId)?.name.replace('TP.HCM', '').trim()}</p>{d.nextSlot && <p className="font-label text-label-sm text-primary-dark tabular-nums">Lịch trống gần nhất: {d.nextSlot}</p>}</div><Icon name="chevron_right" className="text-secondary-text" /></Link>))}</div>
        }}</QueryBoundary>
      </main>
    </>
  )
}
