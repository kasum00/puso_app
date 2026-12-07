import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { ConsentControl } from '@/components/health/ConsentControl'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { usePermissionActions } from '@/hooks/useAccess'
import { apiMode, services } from '@/services'
import { Button } from '@/components/ui/Button'
import { PRESETS, matchPreset } from '@/services/access/policy'
import { cn } from '@/utils/format'
import type { AccessScope } from '@/types/domain'

export default function FamilyPermissions() {
  const { memberId = 'father' } = useParams(); const q = useSvc(['perm', memberId], () => services.family.getPermissions(memberId))
  const m = useSvc(['member', memberId], () => services.family.getMember(memberId))
  const { setScope, applyPreset, request } = usePermissionActions(); const live = apiMode === 'http'
  const [revoke, setRevoke] = useState<{ id: AccessScope; label: string } | null>(null)
  const [preset, setPreset] = useState<(typeof PRESETS)[number] | null>(null)
  const who = m.data?.relationLabel ?? ''
  return (
    <>
      <SubHeader title="Quyền chia sẻ gia đình" subtitle={m.data ? `${who} — ${m.data.fullName}` : ''} back={`/family/${memberId}`} />
      <main className="px-page-margin flex flex-col gap-section">
        <div className="bg-soft-mint rounded-lg p-4 flex gap-3"><Icon name="shield_person" className="text-primary-deep-teal text-[1.5rem] shrink-0" /><p className="font-label text-label-md text-on-soft-mint">Các quyền dưới đây do {who} quyết định. Khi quyền bị tắt, mọi màn hình, biểu đồ và báo cáo của bạn ngừng hiển thị dữ liệu đó ngay.</p></div>
        <QueryBoundary q={q}>{(p) => {
          const granted = p.scopes.filter((s) => s.granted).map((s) => s.id as AccessScope); const current = matchPreset(granted)
          return (
            <>
              {!live && <section className="flex flex-col gap-2" aria-labelledby="preset-title">
                <h2 id="preset-title" className="font-title text-title-md">Mức chia sẻ</h2>
                <div role="radiogroup" aria-label="Mức chia sẻ" className="flex flex-col gap-2">
                  {PRESETS.map((x) => (
                    <button key={x.id} type="button" role="radio" aria-checked={current === x.id} onClick={() => current !== x.id && setPreset(x)}
                      className={cn('min-h-[56px] rounded-lg border px-4 py-3 flex items-center gap-3 text-left', current === x.id ? 'bg-soft-mint border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}>
                      <Icon name={current === x.id ? 'radio_button_checked' : 'radio_button_unchecked'} className={current === x.id ? 'text-primary-deep-teal' : 'text-secondary-text'} />
                      <span className="flex-1 min-w-0"><span className="block font-title text-title-md">{x.label}</span><span className="block font-label text-label-md text-secondary-text">{x.description}</span></span>
                    </button>))}
                  {!current && <p className="font-label text-label-md text-secondary-text">Đang dùng mức tùy chỉnh.</p>}
                </div>
              </section>}
              <section className="flex flex-col gap-3" aria-labelledby="scope-title">
                <h2 id="scope-title" className="font-title text-title-md">Chi tiết từng loại dữ liệu</h2>
                {p.scopes.map((s) => (
                  live ? (
                  <div key={s.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3"><div className="flex-1 min-w-0"><p className="font-title text-title-md">{s.label}</p><p className="font-label text-label-md text-secondary-text">{s.description}</p></div>
                    {s.granted ? <span className="font-label text-label-md text-on-stable-surface">Đã được chia sẻ</span> : <Button variant="outline" onClick={() => void request(memberId, s.id as AccessScope)}>Yêu cầu quyền</Button>}</div>
                ) : (
                  <ConsentControl key={s.id} label={s.label} description={s.description ?? ''} checked={s.granted} expiry={s.granted ? 'Cho đến khi thu hồi' : undefined}
                    onChange={(v) => (v ? void setScope(memberId, s.id as AccessScope, true) : setRevoke({ id: s.id as AccessScope, label: s.label }))} />)))}
              </section>
            </>)
        }}</QueryBoundary>
        <p className="font-label text-label-sm text-secondary-text">{live ? `Chỉ ${who || 'người thân'} mới có thể bật hoặc tắt các quyền này. Bạn có thể gửi yêu cầu; quyền được máy chủ kiểm tra ở mọi lần xem.` : `Lưu ý: trong bản demo, bạn thao tác thay cho ${who || 'người thân'} để mô phỏng lựa chọn của họ. Kiểm soát quyền ở giao diện chỉ là mô phỏng; hệ thống thật phải kiểm tra quyền ở phía máy chủ.`}</p>
        <ConfirmDialog open={!!revoke} title="Tắt quyền chia sẻ?" message={`"${revoke?.label}" sẽ ngừng hiển thị trên mọi màn hình, biểu đồ và báo cáo liên quan.`} confirmLabel="Tắt quyền" danger onCancel={() => setRevoke(null)} onConfirm={() => { if (revoke) void setScope(memberId, revoke.id, false); setRevoke(null) }} />
        <ConfirmDialog open={!!preset} title={`Chuyển sang "${preset?.label ?? ''}"?`} message={`${preset?.description ?? ''}. Các loại dữ liệu không thuộc mức này sẽ bị ẩn ngay.`} confirmLabel="Áp dụng" onCancel={() => setPreset(null)} onConfirm={() => { if (preset) void applyPreset(memberId, preset.id); setPreset(null) }} />
      </main>
    </>
  )
}
