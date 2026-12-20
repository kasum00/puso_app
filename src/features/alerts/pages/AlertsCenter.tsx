import { useState } from 'react'
import { SubHeader, SOSPill } from '@/components/layout/AppHeader'
import { AlertCard } from '@/components/health/HealthCards'
import { SegmentedControl } from '@/components/ui/Controls'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import type { Alert } from '@/types/domain'

type F = 'all' | 'open' | 'done'
export default function AlertsCenter() {
  const [f, setF] = useState<F>('all'); const q = useSvc(['alerts'], () => services.alert.list())
  const members = useSvc(['members'], () => services.family.listMembers())
  const who = (a: Alert) => { const m = members.data?.find((x) => x.id === a.memberId); return a.memberId === 'self' ? `Của tôi • ${m?.fullName ?? ''}` : m ? `${m.relationLabel} — ${m.fullName}` : '' }
  return (
    <>
      <SubHeader title="Cảnh báo sức khỏe" subtitle="Theo dõi cá nhân & gia đình" back="/health" right={<SOSPill />} />
      <main className="px-page-margin flex flex-col gap-section">
        <SegmentedControl label="Lọc cảnh báo" value={f} onChange={setF} options={[{ id: 'all', label: 'Tất cả' }, { id: 'open', label: 'Cần xử lý' }, { id: 'done', label: 'Đã xử lý' }]} />
        <QueryBoundary q={q}>{(all) => {
          const list = all.filter((a) => (f === 'all' ? true : f === 'open' ? a.state !== 'resolved' : a.state === 'resolved'))
          if (!list.length) return <EmptyState icon="notifications_off" title="Không có cảnh báo" body="Không có cảnh báo nào trong mục này. Điều này không đảm bảo sức khỏe hoàn toàn tốt." />
          const realNow = new Date(); const todayDm = apiMode === 'http' ? `${String(realNow.getDate()).padStart(2, '0')}/${String(realNow.getMonth() + 1).padStart(2, '0')}` : '02/12'; const todayFull = apiMode === 'http' ? realNow.toLocaleDateString('vi-VN') : '02/12/2026'
          const today = list.filter((a) => a.timeLabel.startsWith(todayDm)); const week = list.filter((a) => !a.timeLabel.startsWith(todayDm))
          return <>{[[`Hôm nay • ${todayFull}`, today], ['Tuần này', week]].map(([t, l]) => (l as Alert[]).length > 0 && <section key={t as string} className="flex flex-col gap-3"><h2 className="font-title text-title-md text-secondary-text">{t as string}</h2>{(l as Alert[]).map((a) => <AlertCard key={a.id} a={a} who={who(a)} to={`/alerts/${a.id}`} />)}</section>)}</>
        }}</QueryBoundary>
      </main>
    </>
  )
}
