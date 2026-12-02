import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function ConnectedProviders() {
  const q = useSvc(['providers'], () => services.appointment.providers()); const reqs = useSvc(['dataRequests'], () => services.appointment.dataRequests())
  const pending = reqs.data?.filter((r) => r.status === 'pending') ?? []
  return (
    <>
      <SubHeader title="Cơ sở y tế kết nối" back="/care" right={<LinkButton to="/care/hospitals" variant="soft" className="px-3">Tìm thêm</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        {pending.map((r) => <Link key={r.id} to={`/care/providers/${r.providerId}/data-request`} className="bg-attention-surface rounded-xl p-4 flex items-center gap-3 min-h-[64px]"><Icon name="mark_email_unread" className="text-on-attention-surface text-[1.5rem]" /><div className="flex-1"><p className="font-label text-label-md text-on-attention-surface">1 yêu cầu mới chờ duyệt</p><p className="font-title text-title-md">BV Đại học Y Dược xin xem huyết áp 30 ngày</p></div><Icon name="chevron_right" /></Link>)}
        <QueryBoundary q={q}>{(all) => { const list = all.filter((p) => p.connected); return (
          <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Đang liên kết hồ sơ ({list.length})</h2>
            <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{list.map((p) => (
              <Link key={p.id} to={`/care/hospitals/${p.id}`} className="flex items-center gap-3 p-4 min-h-[72px]"><div className="flex-1"><div className="mb-1">{p.readOnly ? <StatusPill status="missing" label="Chỉ đọc kết quả" /> : <StatusPill status="stable" label="Đã xác thực • Đồng bộ tự động" />}</div><p className="font-title text-title-md">{p.name}</p><p className="font-label text-label-sm text-secondary-text">{p.linkedSince ? `Đã liên kết từ ${p.linkedSince}` : 'BS. CKII Lê Hoàng Nam • Tim mạch'}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>))}</div></section>) }}</QueryBoundary>
      </main>
    </>
  )
}
