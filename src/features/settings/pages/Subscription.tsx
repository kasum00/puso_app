import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { useUi } from '@/stores/ui'
import { apiMode } from '@/services'
import { SubHeader as LiveSubHeader } from '@/components/layout/AppHeader'
import { EmptyState as LiveEmpty } from '@/components/ui/States'

function MockSubscription() {
  const toast = useUi((s) => s.showToast); const [auto, setAuto] = useState(true); const [dlg, setDlg] = useState(false)
  return (
    <>
      <SubHeader title="Gói dịch vụ" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <Card tone="mint" className="flex flex-col gap-1"><div className="flex justify-between"><span className="px-2.5 py-1 rounded-full bg-card-surface font-label text-label-sm text-primary-dark">Đang hoạt động</span><span className="font-label text-label-md text-secondary-text">{auto ? 'Gia hạn: 01/01/2027' : 'Hết hạn: 01/01/2027'}</span></div>
          <h2 className="font-title text-title-lg">PUSO Gia đình</h2><p className="font-title text-title-lg tabular-nums">249.000đ <span className="font-label text-label-md text-secondary-text">/ tháng (tối đa 5 thành viên)</span></p></Card>
        <Section title="Quyền lợi đang có"><ul className="flex flex-col gap-2">{['Theo dõi sức khỏe từ xa cho Bố, Mẹ và 3 người thân.', 'Đánh giá nguy cơ đột quỵ & phân tích PUSO AI không giới hạn.', 'Cảnh báo SOS khẩn cấp 24/7 và lưu trữ hồ sơ y tế hợp nhất.'].map((t) => <li key={t} className="flex gap-2 font-body text-body-md"><Icon name="check_circle" filled className="text-primary-deep-teal" />{t}</li>)}</ul>
          <p className="font-label text-label-sm text-secondary-text">Dịch vụ SOS trong bản prototype chỉ là mô phỏng, không kết nối đội cấp cứu thật.</p></Section>
        <Section title="Lịch sử thanh toán"><ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{['01/12/2026', '01/11/2026'].map((d) => <li key={d} className="p-4 flex justify-between"><div><p className="font-title text-title-md tabular-nums">{d}</p><p className="font-label text-label-md text-secondary-text">Thẻ Visa •••• 4812</p></div><span className="font-title text-title-md tabular-nums">249.000đ</span></li>)}</ul></Section>
        <Button full variant="outline" onClick={() => toast('Bản prototype chưa hỗ trợ đổi gói', 'info')}>Thay đổi gói dịch vụ</Button>
        <Button full variant="dangerSoft" onClick={() => (auto ? setDlg(true) : (setAuto(true), toast('Đã bật lại tự động gia hạn')))}>{auto ? 'Hủy tự động gia hạn' : 'Bật lại tự động gia hạn'}</Button>
        <ConfirmDialog open={dlg} danger title="Hủy tự động gia hạn?" message="Gói vẫn hoạt động đến hết 01/01/2027. Sau đó bạn sẽ mất quyền lợi của gói." confirmLabel="Hủy gia hạn" cancelLabel="Giữ gia hạn" onCancel={() => setDlg(false)} onConfirm={() => { setAuto(false); setDlg(false); toast('Đã hủy tự động gia hạn (mô phỏng)') }} />
      </main>
    </>
  )
}

export default function Subscription() {
  if (apiMode !== 'http') return <MockSubscription />
  return <><LiveSubHeader title="Quản lý gói dịch vụ" back="/profile" /><main className="px-page-margin"><LiveEmpty icon="workspace_premium" title="Chưa có thanh toán" body="Thanh toán và gói dịch vụ chưa được hỗ trợ ở phiên bản này. PUSO không thu phí." /></main></>
}
