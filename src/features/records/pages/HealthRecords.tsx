import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { PersonSwitcher, useActiveMember } from '@/components/health/PersonSwitcher'
import { LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import type { HealthRecord } from '@/types/domain'

export const originLabel: Record<HealthRecord['origin'], string> = { verified_record: 'Xác thực từ bệnh viện', user_upload: 'Người dùng tải lên', device: 'Dữ liệu thiết bị PUSO' }
export const scanLabel = { pending: 'Đang quét an toàn', clean: 'Đã quét: an toàn', infected: 'Tệp bị chặn (phát hiện mã độc)', failed: 'Quét thất bại' } as const
const tabs = [{ id: 'all', label: 'Tất cả' }, { id: 'lab', label: 'Xét nghiệm' }, { id: 'prescription', label: 'Đơn thuốc' }, { id: 'device', label: 'Thiết bị đo' }]
export default function HealthRecords() {
  const { id } = useActiveMember(); const [tab, setTab] = useState('all'); const [text, setText] = useState('')
  const q = useSvc(['records', id], () => services.record.list(id)); const perm = useSvc(['perm', id], () => services.family.getPermissions(id))
  const blocked = id !== 'self' && perm.data && !perm.data.scopes.find((s) => s.id === 'records')?.granted
  return (
    <>
      <SubHeader title="Hồ sơ y tế" back="/profile" right={<LinkButton to="/records/upload" variant="soft" icon="upload_file" className="px-3">Tải lên</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <PersonSwitcher />
        {blocked ? <NoticeBanner tone="missing" icon="lock" title="Bạn chưa được cấp quyền xem hồ sơ bệnh án" body="Thành viên này chưa chia sẻ hồ sơ bệnh án chi tiết. Hãy nhờ họ cấp quyền trong Quyền riêng tư." /> : <>
          <label className="relative block"><span className="sr-only">Tìm trong hồ sơ</span><Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-secondary-text" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tìm hồ sơ, bác sĩ, cơ sở y tế" className="w-full min-h-[48px] pl-12 pr-4 rounded-full border border-border-subtle bg-card-surface font-body text-body-md outline-none focus:border-primary-deep-teal" /></label>
          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Lọc loại hồ sơ">{tabs.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={cn('min-h-[48px] px-4 rounded-full border whitespace-nowrap font-label text-label-lg', tab === t.id ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}>{t.label}</button>)}</div>
          <h2 className="font-title text-title-lg">Dòng thời gian sức khỏe</h2>
          <QueryBoundary q={q}>{(all) => {
            const list = all.filter((r) => tab === 'all' || (tab === 'device' ? r.origin === 'device' : r.kind === tab)).filter((r) => (r.title + r.provider).toLowerCase().includes(text.trim().toLowerCase()))
            if (!list.length) return <EmptyState icon="folder_open" title="Chưa có hồ sơ phù hợp" body="Tải lên tài liệu hoặc liên kết cơ sở y tế để hợp nhất hồ sơ." action={<LinkButton to="/records/upload" variant="soft">Tải lên tài liệu</LinkButton>} />
            return <ul className="flex flex-col gap-3">{list.map((r) => <li key={r.id}><Link to={`/records/${r.id}`} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[80px]"><div className="flex-1 min-w-0"><span className={cn('inline-block px-2 py-0.5 rounded-full font-label text-label-sm mb-1', r.origin === 'verified_record' ? 'bg-stable-surface text-on-stable-surface' : 'bg-missing-surface text-on-missing-surface')}>{originLabel[r.origin]}</span><p className="font-label text-label-sm text-secondary-text tabular-nums">{r.dateLabel}</p><h3 className="font-title text-title-md">{r.title}</h3><p className="font-label text-label-md text-secondary-text">{r.provider}</p>{r.scanStatus && <p className="font-label text-label-sm text-secondary-text">{scanLabel[r.scanStatus]}</p>}</div><Icon name="chevron_right" className="text-secondary-text" /></Link></li>)}</ul>
          }}</QueryBoundary></>}
      </main>
    </>
  )
}
