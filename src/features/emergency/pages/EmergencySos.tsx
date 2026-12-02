import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export const HOLD_MS = 3000
export default function EmergencySos() {
  const nav = useNavigate(); const start = useAct(services.emergency.start)
  const card = useSvc(['medicalCard', 'self'], () => services.emergency.getMedicalCard('self')); const contact = card.data?.contact
  const [pct, setPct] = useState(0); const [confirm, setConfirm] = useState(false)
  const raf = useRef<number>(0); const t0 = useRef(0)
  const go = async () => { await services.emergency.reset(); await start.run(); nav('/emergency/countdown') }
  const tick = () => { const p = Math.min(1, (performance.now() - t0.current) / HOLD_MS); setPct(p); if (p >= 1) { void go() } else raf.current = requestAnimationFrame(tick) }
  const down = () => { t0.current = performance.now(); raf.current = requestAnimationFrame(tick) }
  const up = () => { cancelAnimationFrame(raf.current); setPct(0) }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const C = 2 * Math.PI * 86
  return (
    <>
      <header className="px-page-margin pt-6 pb-2 flex items-center justify-between">
        <Link to="/home" aria-label="Đóng màn hình SOS" className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full -ml-3"><Icon name="close" className="text-[24px]" /></Link>
        <h1 className="font-title text-title-lg">Hỗ trợ khẩn cấp SOS</h1>
        <Link to="/emergency/medical-card" className="font-label text-label-lg text-primary-dark min-h-[48px] inline-flex items-center">Thẻ y tế</Link>
      </header>
      <main className="px-page-margin flex flex-col items-center gap-section">
        <div role="note" className="w-full bg-attention-surface text-on-attention-surface rounded-md p-3 font-label text-label-md flex gap-2"><Icon name="info" className="text-[20px]" />Bản mô phỏng: không gọi điện, không gửi yêu cầu cấp cứu thật. Trong tình huống thật, hãy gọi 115 trực tiếp.</div>
        <div className="relative w-[200px] h-[200px] mt-2">
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 200 200" aria-hidden><circle cx="100" cy="100" r="86" fill="none" stroke="#FFEDEC" strokeWidth="10" /><circle cx="100" cy="100" r="86" fill="none" stroke="#DC3545" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} /></svg>
          <button type="button" aria-label="Giữ 3 giây để kích hoạt SOS" onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
            className="absolute inset-3 rounded-full bg-urgent text-on-urgent flex flex-col items-center justify-center gap-1 select-none touch-none cursor-pointer"><Icon name="emergency" className="text-[56px]" /><span className="font-headline text-headline-lg">SOS</span><span className="font-label text-label-md">Giữ 3 giây</span></button>
        </div>
        <Button variant="dangerSoft" onClick={() => setConfirm(true)}>Kích hoạt bằng nút xác nhận</Button>
        <p className="font-body text-body-md text-secondary-text text-center text-pretty">Khi kích hoạt, PUSO sẽ thông báo cho người thân và hỗ trợ kết nối cấp cứu 115 kèm vị trí hiện tại (mô phỏng).</p>
        <section aria-label="Vị trí hiện tại" className="w-full bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3"><Icon name="location_on" className="text-urgent text-[24px]" /><div><p className="font-label text-label-md text-secondary-text">Vị trí mẫu (mô phỏng — chưa dùng GPS)</p><p className="font-title text-title-md">128 Nguyễn Thị Minh Khai, Quận 1, TP.HCM</p></div></section>
        <section className="w-full flex flex-col gap-3"><h2 className="font-title text-title-lg">Liên hệ khẩn cấp</h2>
          <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
            <a href="tel:115" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="local_hospital" className="text-urgent text-[24px]" /><span className="flex-1 font-title text-title-md">Gọi cấp cứu 115</span><Icon name="call" className="text-urgent" /></a>
            {contact ? <a href={`tel:${contact.phone.replace(/\s/g, '')}`} className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="person" className="text-primary-deep-teal text-[24px]" /><div className="flex-1 min-w-0"><p className="font-title text-title-md">{contact.relation} — {contact.name}</p><p className="font-label text-label-md text-secondary-text tabular-nums">{contact.phone}</p></div><Icon name="call" className="text-primary-deep-teal" /></a>
              : <Link to="/emergency/medical-card" className="flex items-center gap-3 p-4 min-h-[64px] font-label text-label-lg text-secondary-text"><Icon name="person_add" className="text-[24px]" />Chưa có người liên hệ khẩn cấp</Link>}</div></section>
        <Link to="/emergency/medical-card" className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] rounded-md bg-soft-mint text-on-soft-mint font-label text-label-lg"><Icon name="medical_information" className="text-[20px]" />Mở thẻ y tế khẩn cấp</Link>
        <ConfirmDialog open={confirm} danger title="Kích hoạt SOS (mô phỏng)?" message="PUSO sẽ bắt đầu đếm ngược 3 giây. Bạn vẫn có thể hủy. Không có yêu cầu cấp cứu thật nào được gửi." confirmLabel="Bắt đầu đếm ngược" cancelLabel="Không, quay lại" onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void go() }} />
      </main>
    </>
  )
}
