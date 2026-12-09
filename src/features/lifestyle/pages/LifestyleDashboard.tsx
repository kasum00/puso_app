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

/** Phase 37: counts only — how many goals are in each calculated state; "đã đạt" is shown apart because only the person sets it. No score, no overall verdict. */
function GoalSummary() {
  const q = useSvc(['lifestyle', 'goals', 'self', 'all'], () => services.lifestyle.listGoals('self'))
  const goals = q.data ?? []
  if (goals.length === 0) return null
  const n = (st: string) => goals.filter((g) => g.status === 'active' && g.progress.state === st).length
  const parts = [[n('met') + n('within_limit'), 'đang đạt mức bạn đặt'], [n('in_progress'), 'đang theo dõi'], [n('over_limit'), 'vượt giới hạn bạn đặt'], [n('no_data'), 'chưa có ghi nhận']].filter(([c]) => (c as number) > 0)
  const achieved = goals.filter((g) => g.status === 'achieved').length
  return (
    <Card className="flex flex-col gap-1" data-testid="goal-summary">
      <h2 className="font-title text-title-md text-dark-ink">Mục tiêu của bạn</h2>
      <p className="font-body text-body-md text-secondary-text">{parts.map(([c, l]) => `${c} ${l}`).join(' • ') || 'Chưa có mục tiêu đang theo dõi'}</p>
      {achieved > 0 && <p className="font-label text-label-md text-secondary-text">{achieved} mục tiêu bạn đã tự đánh dấu đã đạt</p>}
    </Card>
  )
}

/** Medication adherence re-shown as-is (read-only, same figures as the medication screens). A schedule with no doses says so — it is not "0%". */
function MedicationLine() {
  const q = useSvc(['adherence', 'self'], () => services.medication.adherence('self'))
  if (!q.data) return null
  const a = q.data
  return (
    <Link to="/medications" className="block"><Card className="flex items-center gap-3 min-h-[64px]" data-testid="lifestyle-medication"><Icon name="medication" className="text-primary-deep-teal" />
      <div className="flex-1 min-w-0"><h2 className="font-title text-title-md text-dark-ink">Thuốc</h2>
        <p className="font-body text-body-md text-secondary-text">{a.totalDoses > 0 ? `Đã xác nhận ${a.takenDoses}/${a.totalDoses} liều trong ${a.windowDays} ngày` : `Chưa có liều nào được lên lịch trong ${a.windowDays} ngày`}</p></div>
      <Icon name="chevron_right" className="text-secondary-text" /></Card></Link>
  )
}

export default function LifestyleDashboard() {
  const q = useSvc(['lifestyle', 'overview', 'self'], () => services.lifestyle.overview('self'))
  return (
    <>
      <SubHeader title="Lối sống" back="/health" />
      <main className="px-page-margin flex flex-col gap-section">
        <NoticeBanner tone="missing" icon="edit_note" title="Dữ liệu do bạn tự ghi" body="PUSO chỉ tổng hợp những gì bạn nhập. Không có điểm số hay nhận định tốt/xấu, và chưa có số liệu từ đồng hồ hay AI." />
        <QueryBoundary q={q}>{(states) => <div className="flex flex-col gap-3">{states.map((s) => <PillarCard key={s.pillar} s={s} />)}</div>}</QueryBoundary>
        <GoalSummary />
        <MedicationLine />
        <LinkButton to="/lifestyle/report" icon="summarize" variant="outline" full>Báo cáo lối sống</LinkButton>
        <LinkButton to="/lifestyle/reminders" icon="notifications" variant="outline" full>Nhắc nhở lối sống</LinkButton>
      </main>
    </>
  )
}
