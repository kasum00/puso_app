import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { apiMode } from '@/services'
import { LivePlan } from '../LivePrevention'

const routine = [
  { id: 'r1', icon: 'monitor_heart', title: 'Đo huyết áp buổi sáng', meta: 'Đã ghi nhận 128/82 mmHg lúc 07:15', done: true },
  { id: 'r2', icon: 'water_drop', title: 'Uống đủ 1,8 lít nước', meta: 'Đã đạt 1,5 / 1,8 lít', done: true },
  { id: 'r3', icon: 'directions_walk', title: 'Đi bộ nhẹ thêm 6 phút', meta: 'Gợi ý trước 19:30', done: false },
  { id: 'r4', icon: 'bedtime', title: 'Ngủ trước 22:30', meta: 'Mục tiêu 7,5 giờ nghỉ ngơi', done: false },
]
function MockHealthPlan() {
  const q = useSvc(['program'], () => services.risk.getPrograms()); const adv = useAct(services.risk.advanceGoal, { success: 'Đã cập nhật tiến độ mục tiêu' })
  return (
    <>
      <SubHeader title="Kế hoạch sức khỏe" back="/care" right={<LinkButton to="/plan/goals" variant="soft" icon="tune" className="px-3">Sửa</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{({ goals }) => {
          const g = goals.find((x) => x.id === 'g-walk') ?? goals[0]
          if (!g) return <EmptyState icon="flag" title="Chưa có mục tiêu sức khỏe" body="Hãy thêm mục tiêu đầu tiên của bạn để theo dõi tiến độ mỗi ngày." action={<LinkButton to="/plan/goals" variant="soft">Thêm mục tiêu</LinkButton>} />
          const pct = Math.round((g.progress / g.target) * 100); const C = 2 * Math.PI * 34
          return (<>
            <Card tone="mint" className="flex flex-col gap-3"><p className="font-label text-label-sm text-primary-dark">Mục tiêu chính • Tuần này</p><div className="flex items-center gap-4">
              <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label={`Hoàn thành ${pct}% mục tiêu hôm nay`}><circle cx="44" cy="44" r="34" fill="none" stroke="#d6e8e4" strokeWidth="9" /><circle cx="44" cy="44" r="34" fill="none" stroke="#0e6b63" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} transform="rotate(-90 44 44)" /><text x="44" y="50" textAnchor="middle" className="font-title" fontSize="18" fill="#0c3c38">{pct}%</text></svg>
              <div><h2 className="font-title text-title-md">{g.label} mỗi ngày</h2><p className="font-label text-label-md text-secondary-text">Hỗ trợ ổn định huyết áp và cải thiện nhịp tim nghỉ ngơi.</p></div></div>
              <p className="font-label text-label-md tabular-nums">Hôm nay: {g.progress} / {g.target} phút • 5/7 ngày đạt mục tiêu</p>
              <button type="button" disabled={g.done} onClick={() => void adv.run(g.id)} className="min-h-[48px] rounded-full bg-card-surface border border-primary-deep-teal text-primary-dark font-label text-label-lg disabled:opacity-50">{g.done ? 'Đã hoàn thành mục tiêu' : 'Ghi thêm 1 phút vận động'}</button></Card>
            <Section title="Nhịp sinh hoạt hôm nay" action={<span className="font-label text-label-md text-secondary-text">{routine.filter((r) => r.done).length}/{routine.length} hoàn thành</span>}>
              <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{routine.map((r) => <li key={r.id} className="p-4 flex gap-3 items-center"><Icon name={r.done ? 'check_circle' : r.icon} filled={r.done} className={r.done ? 'text-primary-deep-teal' : 'text-secondary-text'} /><div><p className="font-title text-title-md">{r.title}</p><p className="font-label text-label-md text-secondary-text">{r.meta}{r.done ? '' : ' • Chưa hoàn thành'}</p></div></li>)}</ul></Section>
            <Link to="/plan/weekly" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[64px]"><Icon name="insights" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-title text-title-md">Xem tiến độ tuần này</p><p className="font-label text-label-md text-secondary-text">Tổng hợp vận động & huyết áp 7 ngày</p></div><Icon name="chevron_right" /></Link></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}

export default function HealthPlan() { return apiMode === 'http' ? <LivePlan /> : <MockHealthPlan /> }
