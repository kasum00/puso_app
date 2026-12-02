import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { ConsentControl } from '@/components/health/ConsentControl'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function FamilyPermissions() {
  const { memberId = 'father' } = useParams(); const q = useSvc(['perm', memberId], () => services.family.getPermissions(memberId))
  const m = useSvc(['member', memberId], () => services.family.getMember(memberId))
  const set = useAct(services.family.setPermission, { success: 'Đã cập nhật quyền chia sẻ' })
  const [revoke, setRevoke] = useState<{ id: string; label: string } | null>(null)
  const who = m.data?.relationLabel ?? ''
  return (
    <>
      <SubHeader title="Quyền chia sẻ gia đình" subtitle={m.data ? `${who} — ${m.data.fullName}` : ''} back={`/family/${memberId}`} />
      <main className="px-page-margin flex flex-col gap-section">
        <div className="bg-soft-mint rounded-lg p-4 flex gap-3"><Icon name="shield_person" className="text-primary-deep-teal text-[24px]" /><p className="font-label text-label-md text-on-soft-mint">Các quyền dưới đây do {who} quyết định. Khi quyền bị tắt, các màn hình của bạn sẽ ngừng hiển thị dữ liệu đó ngay.</p></div>
        <QueryBoundary q={q}>{(p) => (
          <div className="flex flex-col gap-3">{p.scopes.map((s) => (
            <ConsentControl key={s.id} label={s.label} description={s.description ?? ''} checked={s.granted} expiry={s.granted ? 'Cho đến khi thu hồi' : undefined}
              onChange={(v) => (v ? void set.run(memberId, s.id, true) : setRevoke({ id: s.id, label: s.label }))} />))}</div>)}</QueryBoundary>
        <p className="font-label text-label-sm text-secondary-text">Lưu ý: kiểm soát quyền trong bản prototype chỉ là mô phỏng ở giao diện. Hệ thống thật phải kiểm tra quyền ở phía máy chủ.</p>
        <ConfirmDialog open={!!revoke} title="Tắt quyền chia sẻ?" message={`"${revoke?.label}" sẽ ngừng hiển thị trên các màn hình liên quan.`} confirmLabel="Tắt quyền" danger onCancel={() => setRevoke(null)} onConfirm={() => { if (revoke) void set.run(memberId, revoke.id, false); setRevoke(null) }} />
      </main>
    </>
  )
}
