import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Card } from '@/components/ui/Card'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { useState } from 'react'
import { useUi } from '@/stores/ui'

const rows = [['share_reviews', 'Quản lý chia sẻ dữ liệu', 'Gia đình, bác sĩ & PUSO AI', '/settings/privacy/sharing'], ['history', 'Lịch sử truy cập dữ liệu', 'Kiểm tra ai đã xem hồ sơ gần đây', '/settings/privacy/history']] as const
export default function PrivacyCenter() {
  const [dlg, setDlg] = useState<'copy' | 'delete' | null>(null); const toast = useUi((s) => s.showToast)
  return (
    <>
      <SubHeader title="Quyền riêng tư" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <Card tone="mint" className="flex gap-3"><Icon name="shield_lock" className="text-primary-deep-teal text-[2rem]" /><div><h2 className="font-title text-title-md">Dữ liệu y tế thuộc quyền sở hữu của bạn</h2><p className="font-label text-label-md text-on-soft-mint">PUSO không bán hoặc chia sẻ dữ liệu sức khỏe cho bên thứ ba nếu chưa có sự đồng ý rõ ràng từ bạn.</p></div></Card>
        <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{rows.map(([i, t, s, to]) => <Link key={to} to={to} className="p-4 flex items-center gap-3 min-h-[72px]"><Icon name={i} className="text-primary-deep-teal" /><div className="flex-1"><p className="font-title text-title-md">{t}</p><p className="font-label text-label-md text-secondary-text">{s}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>)}</div>
        <h2 className="font-title text-title-md">Dữ liệu tài khoản</h2>
        <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
          <button type="button" onClick={() => setDlg('copy')} className="w-full p-4 flex justify-between items-center min-h-[56px] font-label text-label-lg text-left">Yêu cầu bản sao dữ liệu cá nhân<Icon name="chevron_right" /></button>
          <button type="button" onClick={() => setDlg('delete')} className="w-full p-4 flex justify-between items-center min-h-[56px] font-label text-label-lg text-on-urgent-surface text-left">Xóa vĩnh viễn tài khoản & dữ liệu<Icon name="chevron_right" /></button></div>
        <ConfirmDialog open={dlg === 'copy'} title="Yêu cầu bản sao dữ liệu?" message="Trong sản phẩm thật, bản sao sẽ được gửi qua email đã xác minh. Đây là mô phỏng." confirmLabel="Gửi yêu cầu" onCancel={() => setDlg(null)} onConfirm={() => { setDlg(null); toast('Đã ghi nhận yêu cầu (mô phỏng)') }} />
        <ConfirmDialog open={dlg === 'delete'} danger title="Xóa vĩnh viễn tài khoản?" message="Bản prototype không xóa dữ liệu thật. Trong sản phẩm thật, thao tác này không thể hoàn tác." confirmLabel="Hiểu rồi" cancelLabel="Quay lại" onCancel={() => setDlg(null)} onConfirm={() => { setDlg(null); toast('Prototype: không có dữ liệu nào bị xóa') }} />
      </main>
    </>
  )
}
