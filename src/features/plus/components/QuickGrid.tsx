import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'

const QUICK = [
  { to: '/band', icon: 'watch', label: 'Vòng tay' }, { to: '/careloop', icon: 'medication', label: 'Thuốc cả nhà' },
  { to: '/kitchen', icon: 'restaurant', label: 'Bếp PUSO' }, { to: '/coach', icon: 'sports_gymnastics', label: 'Tập luyện' },
  { to: '/emergency/case', icon: 'record_voice_over', label: 'SOS giọng nói' }, { to: '/rx', icon: 'document_scanner', label: 'Đơn thuốc' },
  { to: '/recovery', icon: 'healing', label: 'Phục hồi' }, { to: '/rewards', icon: 'toll', label: 'Xu thưởng' },
]
/** Lối tắt trên Trang chủ tới các tính năng mới, để không phải tìm sau một thẻ. */
export function QuickGrid() {
  return (
    <nav aria-label="Lối tắt tính năng" className="grid grid-cols-4 gap-2">
      {QUICK.map((q) => (
        <Link key={q.to} to={q.to} className="flex flex-col items-center gap-1 rounded-xl bg-card-surface border border-border-subtle py-3 px-1 min-h-[76px] text-center">
          <Icon name={q.icon} className="text-primary-deep-teal text-[1.5rem]" /><span className="font-label text-label-sm leading-tight">{q.label}</span>
        </Link>))}
    </nav>
  )
}
