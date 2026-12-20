import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'

/** Lối vào Hệ sinh thái PUSO đặt ở Trang chủ, Gia đình, Thuốc. */
export function EcoEntry({ to = '/eco', title = 'Hệ sinh thái PUSO', body = 'Thuốc, bữa ăn, tập luyện, hội đồng AI có bác sĩ: một app cho cả nhà' }: { to?: string; title?: string; body?: string }) {
  return (
    <Link to={to} className="rounded-2xl p-4 flex items-center gap-3 bg-primary-deep-teal text-white min-h-[72px]">
      <span className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center shrink-0"><Icon name="hub" /></span>
      <span className="flex-1 min-w-0"><span className="block font-title text-title-md">{title}</span><span className="block font-label text-label-md text-white/85">{body}</span></span>
      <Icon name="chevron_right" />
    </Link>
  )
}
