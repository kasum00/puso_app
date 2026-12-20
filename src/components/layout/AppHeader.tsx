import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { IconButton } from '@/components/ui/Button'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export function SOSPill() {
  return (
    <Link to="/emergency" aria-label="Khẩn cấp SOS" className="inline-flex items-center justify-center gap-1 min-h-[48px] px-3 rounded-full bg-urgent-surface text-on-urgent-surface border border-urgent/20 hover:bg-urgent hover:text-on-urgent transition-colors duration-state-change ease-state-change">
      <Icon name="emergency" className="text-[1.125rem]" /><span className="font-label text-label-sm">SOS</span>
    </Link>
  )
}
export function NotificationBell() {
  const q = useSvc(['notifications'], () => services.notification.list())
  const unread = q.data?.filter((n) => !n.read).length ?? 0
  return (
    <Link to="/notifications" aria-label={`Thông báo sức khỏe (${unread} chưa đọc)`} className="relative inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-full bg-card-surface text-dark-ink border border-border-subtle hover:bg-soft-mint transition-colors duration-state-change">
      <Icon name="notifications" className="text-[1.375rem]" />
      {unread > 0 && <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-needs-attention" />}
    </Link>
  )
}
/** Header của 5 màn hình chính: tiêu đề + SOS + hành động tuỳ chọn. */
export function MainHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="px-page-margin pt-6 pb-4 flex items-center justify-between gap-3">
      <div className="flex flex-col gap-0.5 min-w-0">
        {subtitle && <p className="font-label text-label-md text-secondary-text">{subtitle}</p>}
        <h1 className="font-headline text-headline-lg text-dark-ink text-balance">{title}</h1>
      </div>
      <div className="flex items-center gap-2 shrink-0">{actions ?? <><SOSPill /><NotificationBell /></>}</div>
    </header>
  )
}
/** Còn trang trước trong chính app (chỉ biết được ở router trình duyệt/hash: React Router ghi `idx` vào history.state). */
const hasAppHistory = () => typeof window !== 'undefined' && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
/**
 * Header phụ có nút quay lại 48×48. Quay lại TRANG TRƯỚC thật sự khi có (mở từ đâu thì quay về đó); `back` chỉ là điểm đến
 * dự phòng khi mở thẳng bằng liên kết hoặc tải lại trang (không có lịch sử).
 */
export function SubHeader({ title, subtitle, back, right, onBack, hideBack }: { title: string; subtitle?: string; back?: string; right?: ReactNode; onBack?: () => void; hideBack?: boolean }) {
  const nav = useNavigate()
  const goBack = () => { if (onBack) onBack(); else if (hasAppHistory()) nav(-1); else nav(back ?? '/home', { replace: true }) }
  return (
    <header className="px-page-margin pt-6 pb-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        {!hideBack && <IconButton icon="arrow_back" label="Quay lại" className="border-0 bg-transparent -ml-3" onClick={goBack} />}
        <div className="min-w-0">
          <h1 className="font-title text-title-lg text-dark-ink truncate">{title}</h1>
          {subtitle && <p className="font-label text-label-md text-secondary-text truncate">{subtitle}</p>}
        </div>
      </div>
      {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
    </header>
  )
}
