import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'

const chips = ['Gần bạn', 'Tim mạch', 'Thần kinh']
export default function HospitalDiscovery() {
  const [text, setText] = useState(''); const [chip, setChip] = useState('Gần bạn'); const q = useSvc(['providers'], () => services.appointment.providers())
  return (
    <>
      <SubHeader title="Tìm bệnh viện" back="/care" />
      <main className="px-page-margin flex flex-col gap-section">
        <label className="relative block"><span className="sr-only">Tìm bệnh viện hoặc phòng khám</span><Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-secondary-text" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tên bệnh viện, chuyên khoa..." className="w-full min-h-[48px] pl-12 pr-4 rounded-full border border-border-subtle bg-card-surface font-body text-body-md outline-none focus:border-primary-deep-teal" /></label>
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Bộ lọc">{chips.map((c) => <button key={c} type="button" aria-pressed={chip === c} onClick={() => setChip(c)} className={cn('min-h-[48px] px-4 rounded-full border whitespace-nowrap font-label text-label-lg', chip === c ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}>{c}</button>)}</div>
        <QueryBoundary q={q}>{(all) => {
          let list = all.filter((p) => !p.unlisted)
          if (chip !== 'Gần bạn') list = list.filter((p) => p.specialties.includes(chip))
          if (text.trim()) list = list.filter((p) => (p.name + p.address + p.specialties.join(' ')).toLowerCase().includes(text.trim().toLowerCase()))
          if (chip === 'Gần bạn') list = [...list].sort((a, b) => a.distanceKm - b.distanceKm)
          if (!list.length) return <EmptyState icon="search_off" title="Không tìm thấy cơ sở y tế" body="Hãy thử từ khóa hoặc bộ lọc khác." />
          return <div className="flex flex-col gap-3">{list.map((p) => (
            <Link key={p.id} to={`/care/hospitals/${p.id}`} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3 hover:border-primary-deep-teal transition-colors duration-state-change">
              <div className="w-14 h-14 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name="local_hospital" className="text-[1.75rem]" /></div>
              <div className="flex-1 min-w-0"><div className="flex justify-between gap-2"><h2 className="font-title text-title-md">{p.name}</h2>{p.distanceKm > 0 && <span className="font-label text-label-sm text-primary-dark tabular-nums shrink-0">{p.distanceKm.toString().replace('.', ',')} km</span>}</div>
                <p className="font-label text-label-md text-secondary-text">{p.address.split(',').slice(0, 2).join(',')} • {p.specialties.slice(0, 2).join(', ')}</p>
                <p className={cn('font-label text-label-sm mt-1', p.connected ? 'text-on-stable-surface' : 'text-primary-dark')}>{p.connected ? 'Liên kết đồng bộ hồ sơ PUSO' : p.tagline}</p></div><Icon name="chevron_right" className="text-secondary-text self-center" /></Link>))}</div>
        }}</QueryBoundary>
      </main>
    </>
  )
}
