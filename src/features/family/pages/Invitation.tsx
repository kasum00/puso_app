import { useNavigate, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useUi } from '@/stores/ui'
import { USER } from '@/constants/seed'
import { apiMode, services } from '@/services'
import { QueryBoundary, EmptyState } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { useQueryClient } from '@tanstack/react-query'

const STATUS: Record<string, string> = { pending: 'Đang chờ phản hồi', accepted: 'Đã chấp nhận', declined: 'Đã từ chối', expired: 'Đã hết hạn', cancelled: 'Đã hủy' }
/** Chế độ máy chủ: hộp thư lời mời thật (nhận + đã gửi). Chấp nhận/từ chối/hủy do máy chủ ghi nhận; không có màn "mô phỏng". */
function InvitationInbox() {
  const q = useSvc(['invitations'], () => services.family.listInvitations()); const qc = useQueryClient(); const toast = useUi((s) => s.showToast)
  const respond = useAct(services.family.respondInvitation); const cancel = useAct(services.family.cancelInvitation)
  const done = async (ok: boolean, msg: string) => { if (ok) { toast(msg); void qc.invalidateQueries({ queryKey: ['invitations'] }); void qc.invalidateQueries({ queryKey: ['members'] }) } }
  return (
    <>
      <SubHeader title="Lời mời gia đình" back="/family" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => all.length === 0 ? <EmptyState icon="mail" title="Chưa có lời mời" body="Lời mời bạn nhận hoặc đã gửi sẽ hiện ở đây." /> : (
          <ul className="flex flex-col gap-3">{all.map((i) => (
            <li key={i.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2">
              <p className="font-title text-title-md">{i.direction === 'received' ? `${i.counterpart || 'Một người dùng PUSO'} mời bạn kết nối` : `Bạn đã mời ${i.counterpart || 'một người thân'}`}</p>
              <p className="font-label text-label-md text-secondary-text">{i.relationLabel} • {STATUS[i.status] ?? i.status}{i.status === 'pending' && i.expiresLabel ? ` • hết hạn ${i.expiresLabel}` : ''}</p>
              {i.status === 'pending' && i.direction === 'received' && <div className="flex gap-2"><Button onClick={async () => done(await respond.attempt(i.id, true), 'Đã chấp nhận kết nối')}>Chấp nhận</Button><Button variant="outline" onClick={async () => done(await respond.attempt(i.id, false), 'Đã từ chối lời mời')}>Từ chối</Button></div>}
              {i.status === 'pending' && i.direction === 'sent' && <Button variant="outline" onClick={async () => done(await cancel.attempt(i.id), 'Đã hủy lời mời')}>Hủy lời mời</Button>}
            </li>))}</ul>)}</QueryBoundary>
      </main>
    </>
  )
}

export default function Invitation() {
  if (apiMode === 'http') return <InvitationInbox />
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const nav = useNavigate(); const [sp] = useSearchParams(); const toast = useUi((s) => s.showToast); const name = sp.get('name')
  return (
    <>
      <SubHeader title="Lời mời gia đình" onBack={() => nav('/family')} />
      <main className="px-page-margin flex flex-col gap-section">
        {name && <div role="status" className="bg-attention-surface text-on-attention-surface rounded-md p-3 font-label text-label-md">Mô phỏng: đây là màn hình {name} sẽ nhìn thấy khi nhận lời mời của bạn.</div>}
        <article className="bg-card-surface border border-border-subtle rounded-xl p-6 flex flex-col items-center text-center gap-3"><Avatar name={USER.fullName} size={72} />
          <h2 className="font-title text-title-lg">{USER.fullName} mời bạn kết nối</h2><p className="font-body text-body-md text-secondary-text">Để gia đình luôn an tâm khi ở xa và hỗ trợ kịp thời khi cần thiết.</p></article>
        <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Bạn luôn nắm quyền kiểm soát</h2>
          <ul className="flex flex-col gap-3"><li className="flex gap-2 font-body text-body-md"><Icon name="check_circle" className="text-stable shrink-0" />Chỉ chia sẻ các chỉ số bạn chọn (ví dụ: nhịp tim, huyết áp, cảnh báo).</li>
            <li className="flex gap-2 font-body text-body-md"><Icon name="lock" className="text-primary-deep-teal shrink-0" />Bạn có thể thay đổi hoặc dừng chia sẻ bất cứ lúc nào.</li></ul></section>
        <div className="flex flex-col gap-2"><Button full onClick={() => { toast('Đã chấp nhận kết nối (mô phỏng)'); nav('/family') }}>Chấp nhận kết nối</Button>
          <Button full variant="outline" onClick={() => { toast('Đã từ chối lời mời', 'info'); nav('/family') }}>Từ chối</Button></div>
      </main>
    </>
  )
}
