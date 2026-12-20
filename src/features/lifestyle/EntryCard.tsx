import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'

/** Lối vào Lối sống (Phase 32) từ Trang chủ và Sức khỏe. Chỉ cho hồ sơ của chính mình; không số liệu, không nhận định. */
export function LifestyleEntryCard() {
  return (
    <Link to="/lifestyle" className="block" aria-label="Lối sống: vận động, giấc ngủ và các trụ cột khác — dữ liệu bạn tự ghi">
      <Card className="flex items-center gap-3 min-h-[72px]" data-testid="lifestyle-entry-card">
        <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-mint text-on-soft-mint"><Icon name="spa" /></span>
        <div className="min-w-0 flex-1"><h2 className="font-title text-title-md text-dark-ink">Lối sống</h2><p className="font-body text-body-md text-secondary-text text-pretty">Ghi nhận vận động, giấc ngủ và thói quen của bạn</p></div>
        <Icon name="chevron_right" className="text-secondary-text" />
      </Card>
    </Link>
  )
}
