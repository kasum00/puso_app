import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'

const kindOf = (who: string) => (who.startsWith('BS') || who.startsWith('BV') ? 'doctor' : who.startsWith('Bạn') ? 'self' : 'family')
const label = { doctor: 'Bác sĩ', family: 'Gia đình', self: 'Cá nhân' } as const
export default function AccessHistory() {
  const [f, setF] = useState<'all' | 'doctor' | 'family'>('all'); const q = useSvc(['accessLog'], () => services.consent.accessLog()); const toast = useUi((s) => s.showToast)
  return (
    <>
      <SubHeader title="Lịch sử truy cập" back="/settings/privacy" right={<Button variant="soft" icon="download" onClick={() => toast('Đã xuất tệp (mô phỏng)', 'info')}>Xuất tệp</Button>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const list = all.filter((e) => f === 'all' || kindOf(e.who) === f)
          return (<>
            <div className="flex gap-2" role="group" aria-label="Lọc">{([['all', `Tất cả (${all.length})`], ['doctor', 'Bác sĩ'], ['family', 'Gia đình']] as const).map(([id, l]) => <button key={id} type="button" aria-pressed={f === id} onClick={() => setF(id)} className={cn('min-h-[48px] px-4 rounded-full border font-label text-label-lg', f === id ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}>{l}</button>)}</div>
            <h2 className="font-title text-title-md">Hoạt động trong 30 ngày qua</h2>
            {list.length ? <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{list.map((e) => <li key={e.id} className="p-4 flex justify-between gap-3"><div><p className="font-title text-title-md">{e.who}</p><p className="font-label text-label-md text-secondary-text">{e.what}</p><p className="font-label text-label-sm text-secondary-text tabular-nums">{e.whenLabel}</p></div><span className="self-start px-2 py-0.5 rounded-full bg-soft-mint font-label text-label-sm">{label[kindOf(e.who)]}</span></li>)}</ul> : <EmptyState icon="history" title="Chưa có hoạt động" body="Chưa có ai xem dữ liệu của bạn trong nhóm này." />}
            <div className="bg-stable-surface rounded-lg p-3 flex gap-2"><Icon name="verified_user" className="text-on-stable-surface" /><p className="font-label text-label-md text-on-stable-surface">Không phát hiện truy cập bất thường nào ngoài danh sách bạn đã cấp quyền.</p></div></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
