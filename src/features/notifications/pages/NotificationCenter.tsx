import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import type { Notification } from '@/types/domain'

const icons: Record<Notification['category'], string> = { alert: 'notifications_active', appointment: 'calendar_month', device: 'bluetooth_disabled', medication: 'medication', system: 'info' }
const catLabel: Record<Notification['category'], string> = { alert: 'Cảnh báo', appointment: 'Lịch khám', device: 'Thiết bị', medication: 'Thuốc', system: 'Hệ thống' }
export default function NotificationCenter() {
  const [tab, setTab] = useState('all'); const q = useSvc(['notifications'], () => services.notification.list())
  const all = useAct(services.notification.markAllRead, { success: 'Đã đánh dấu tất cả là đã đọc' }); const one = useAct(services.notification.markRead)
  return (
    <>
      <SubHeader title="Thông báo" back="/profile" right={<Button variant="soft" disabled={all.pending} onClick={() => void all.run()}>Đánh dấu đã đọc</Button>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(ns) => {
          const tabs = [['all', 'Tất cả'], ['alert', `Cảnh báo (${ns.filter((n) => n.category === 'alert' && !n.read).length})`], ['appointment', 'Lịch khám'], ['device', 'Thiết bị']]
          const list = ns.filter((n) => tab === 'all' || n.category === tab)
          return (<>
            <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Lọc thông báo">{tabs.map(([id, l]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={cn('min-h-[48px] px-4 rounded-full border whitespace-nowrap font-label text-label-lg', tab === id ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}>{l}</button>)}</div>
            {list.length === 0 ? <EmptyState icon="notifications_off" title="Không có thông báo" body="Thông báo mới sẽ xuất hiện tại đây." /> :
              <ul className="flex flex-col gap-3">{list.map((n) => (
                <li key={n.id}><Link to={n.linkTo ?? '/notifications'} onClick={() => void one.run(n.id)} className={cn('rounded-xl border p-4 flex gap-3 min-h-[80px]', n.read ? 'bg-card-surface border-border-subtle' : n.category === 'alert' ? 'bg-attention-surface border-on-attention-surface/40' : 'bg-soft-mint border-primary-deep-teal')}>
                  <Icon name={icons[n.category]} className={!n.read && n.category === 'alert' ? 'text-on-attention-surface' : 'text-primary-deep-teal'} /><div className="flex-1"><p className="font-label text-label-sm text-secondary-text">{catLabel[n.category]} • {n.timeLabel}{!n.read && <span className="ml-2 font-label text-primary-dark">• Mới</span>}</p><h3 className="font-title text-title-md">{n.title}</h3><p className="font-label text-label-md text-secondary-text">{n.body}</p></div></Link></li>))}</ul>}</>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
