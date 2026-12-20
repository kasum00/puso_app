import { SubHeader } from '@/components/layout/AppHeader'
import { services } from '@/services'
import { Note, SafetyLine } from '../components/Bits'
import { Live, useLive } from '../live'

/** Cơ sở y tế trong danh bạ PUSO (máy chủ). Khoảng cách chỉ hiện khi danh bạ có toạ độ đã xác minh. */
export default function Nearby() {
  const q = useLive(['providers'], () => services.appointment.providers())
  return (
    <>
      <SubHeader title="Cơ sở y tế" subtitle="Danh bạ của PUSO" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <SafetyLine />
        <Live q={q} isEmpty={(d) => d.length === 0} empty="Danh bạ cơ sở y tế chưa có mục nào.">
          {(d) => <ul className="flex flex-col gap-2">{d.map((p) => (
            <li key={p.id} className="bg-card-surface border border-border-subtle rounded-xl p-3">
              <p className="font-title text-title-md">{p.name}{p.connected ? ' • đã kết nối' : ''}</p>
              {p.address && <p className="font-body text-body-md">{p.address}</p>}
              <p className="font-label text-label-md text-secondary-text">{[p.distanceKm ? `${p.distanceKm} km` : '', p.specialties.join(', ')].filter(Boolean).join(' • ')}</p>
              {p.phone && <a className="font-label text-label-lg text-primary-dark underline" href={`tel:${p.phone}`}>{p.phone}</a>}
            </li>))}</ul>}
        </Live>
        <Note>Cấp cứu: gọi 115, không tự chở người nghi đột quỵ nếu có thể chờ xe cấp cứu.</Note>
      </main>
    </>
  )
}
