/** L1 — Lối sống: 6 trụ cột. Chỉ dữ liệu tự khai; không điểm, không màu đánh giá, không so sánh. Trụ cột chưa phát hành nói rõ "Chưa khả dụng". */
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary, NoticeBanner } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { PillarState } from '@/types/domain'
import { PILLARS, fmtDate, isSensitive } from '../shared'

function PillarCard({ s }: { s: PillarState }) {
  const p = PILLARS.find((x) => x.id === s.pillar)
  if (!p) return null
  const body = s.status === 'not_available' ? 'Chưa khả dụng — sẽ có ở phiên bản sau'
    : s.status === 'no_data' ? 'Chưa có ghi nhận trong 7 ngày qua'
    : `${s.daysWithData7d ?? 0}/7 ngày có ghi nhận${s.lastRecordedAt ? ` • Gần nhất ${fmtDate(s.lastRecordedAt)}` : ''}`
  const inner = (
    <Card className="flex items-center gap-3 min-h-[72px]" data-testid={`pillar-${s.pillar}`}>
      <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-mint text-on-soft-mint"><Icon name={p.icon} /></span>
      <div className="min-w-0 flex-1">
        <h2 className="font-title text-title-md text-dark-ink">{p.label}</h2>
        <p className="font-body text-body-md text-secondary-text text-pretty">{body}</p>
        {isSensitive(s.pillar) && s.status !== 'not_available' && <span className="inline-flex mt-1 mr-1 font-label text-label-sm text-secondary-text border border-border-subtle rounded-full px-2 py-0.5">Riêng tư</span>}
        {s.status === 'available' && <span className="inline-flex mt-1 font-label text-label-sm text-secondary-text border border-border-subtle rounded-full px-2 py-0.5">Tự khai</span>}
      </div>
      {s.status !== 'not_available' && <Icon name="chevron_right" className="text-secondary-text" />}
    </Card>
  )
  return s.status === 'not_available' ? <div aria-disabled="true" className="opacity-80">{inner}</div> : <Link to={`/lifestyle/${s.pillar}`} aria-label={`${p.label}: ${body}`} className="block">{inner}</Link>
}

export default function LifestyleDashboard() {
  const q = useSvc(['lifestyle', 'overview', 'self'], () => services.lifestyle.overview('self'))
  return (
    <>
      <SubHeader title="Lối sống" back="/health" />
      <main className="px-page-margin flex flex-col gap-section">
        <NoticeBanner tone="missing" icon="edit_note" title="Dữ liệu do bạn tự ghi" body="PUSO chỉ tổng hợp những gì bạn nhập. Không có điểm số hay nhận định tốt/xấu, và chưa có số liệu từ đồng hồ hay AI." />
        <QueryBoundary q={q}>{(states) => <div className="flex flex-col gap-3">{states.map((s) => <PillarCard key={s.pillar} s={s} />)}</div>}</QueryBoundary>
        <LinkButton to="/lifestyle/reminders" icon="notifications" variant="outline" full>Nhắc nhở lối sống</LinkButton>
      </main>
    </>
  )
}
