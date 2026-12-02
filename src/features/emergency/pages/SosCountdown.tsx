import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { services } from '@/services'

export default function SosCountdown() {
  const nav = useNavigate(); const [n, setN] = useState(3)
  const activate = async () => { await services.emergency.activate(); nav('/emergency/tracking', { replace: true }) }
  const cancel = async () => { await services.emergency.cancel(); nav('/emergency', { replace: true }) }
  useEffect(() => {
    if (n === 0) { void activate(); return }
    const t = setTimeout(() => setN((v) => v - 1), 1000); return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n])
  return (
    <main className="flex-1 bg-urgent-surface px-page-margin pt-16 pb-8 flex flex-col items-center text-center gap-6">
      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white text-on-urgent-surface font-label text-label-md"><Icon name="emergency" className="text-[1.125rem]" />Đang kích hoạt SOS (mô phỏng)</span>
      <h1 className="font-headline text-headline-lg text-on-urgent-surface">Gửi cảnh báo sau</h1>
      <div role="timer" aria-live="assertive" aria-label={`${n} giây`} className="w-40 h-40 rounded-full bg-white flex items-center justify-center"><span className="font-metric text-[4.5rem] leading-none text-urgent tabular-nums">{n}</span></div>
      <p className="font-body text-body-lg text-on-urgent-surface text-pretty">Hệ thống sẽ thông báo cho 2 người thân và chia sẻ vị trí hiện tại của bạn (mô phỏng).</p>
      <p className="font-label text-label-md text-on-urgent-surface flex items-center gap-1"><Icon name="location_on" className="text-[1.125rem]" />128 Nguyễn Thị Minh Khai, Q.1</p>
      <div className="mt-auto w-full flex flex-col gap-3"><Button variant="outline" full icon="close" className="min-h-[56px]" onClick={() => void cancel()}>Hủy khẩn cấp</Button>
        <button type="button" onClick={() => void activate()} className="font-label text-label-lg text-on-urgent-surface underline min-h-[48px]">Gửi ngay lập tức</button></div>
    </main>
  )
}
