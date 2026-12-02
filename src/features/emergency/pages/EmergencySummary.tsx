import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function EmergencySummary() {
  const nav = useNavigate(); const q = useSvc(['emergency'], () => services.emergency.getEvent())
  return (
    <>
      <SubHeader title="Tóm tắt sự kiện SOS" onBack={() => nav('/emergency/tracking')} />
      <main className="px-page-margin flex flex-col gap-section">
        <section aria-label="Trạng thái kết thúc" className="bg-stable-surface rounded-xl p-5 flex gap-3"><Icon name="check_circle" filled className="text-stable text-[2rem]" /><div><h2 className="font-title text-title-md text-on-stable-surface">Sự kiện SOS đã đóng — Người dùng an toàn</h2><p className="font-label text-label-md text-on-stable-surface tabular-nums">02/12/2026 • 08:36 – 08:44 (8 phút)</p></div></section>
        <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Diễn biến đã ghi nhận</h2>
          <QueryBoundary q={q}>{(e) => <ol className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{[...e.timeline, { time: '08:44', text: 'Đóng sự kiện (Minh họa nguyên mẫu)' }].map((t, i) => <li key={i} className="p-4 flex justify-between gap-3"><span className="font-body text-body-md">{t.text}</span><span className="font-label text-label-md text-secondary-text tabular-nums">{t.time}</span></li>)}</ol>}</QueryBoundary></section>
        <p className="font-label text-label-sm text-secondary-text">Đây là sự kiện mô phỏng. Không có cuộc gọi hay yêu cầu cấp cứu thật nào đã được thực hiện.</p>
        <Button full onClick={async () => { await services.emergency.reset(); nav('/home') }}>Về Trang chủ</Button>
      </main>
    </>
  )
}
