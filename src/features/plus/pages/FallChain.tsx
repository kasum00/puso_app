import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { companion } from '@/services/http/companion'
import { FormError, LIVE, NoServer, useAct } from '../live'
import { HoldButton } from '../components/HoldButton'
import { Note } from '../components/Bits'

/** Các bước đúng theo AD-36…AD-42 (AI Architecture v2.3, chương 10–11, 19). */
const STEPS = [
  { id: 'p1', who: 'IMU', icon: 'directions_walk', text: 'Pha 1 trước té: đệm 30 giây chuyển động luôn được giữ trên vòng' },
  { id: 'p2', who: 'IMU', icon: 'south', text: 'Pha 2 mất thăng bằng: gia tốc tổng dưới 0,6 g từ 150 ms. Radar được đánh thức ngay (AD-36)' },
  { id: 'r1', who: 'Radar', icon: 'radar', text: 'R1: điểm thân trên mờ dần khi người hạ thấp' },
  { id: 'p3', who: 'IMU', icon: 'bolt', text: 'Pha 3 va chạm: đỉnh gia tốc, con quay giữ hướng cơ thể' },
  { id: 'r2', who: 'Radar', icon: 'radar', text: 'R2: điểm sát sàn xuất hiện dần' },
  { id: 'p4', who: 'IMU', icon: 'airline_seat_flat', text: 'Pha 4 sau té: véc-tơ trọng lực đổi so với pha 1 (đứng → nằm)' },
  { id: 'r3', who: 'Radar', icon: 'radar', text: 'R3: cụm điểm gom lại một chỗ và nằm yên' },
]

export default function FallChain() {
  const nav = useNavigate()
  const [cd, setCd] = useState<number | null>(null); const [result, setResult] = useState<string | null>(null)
  const timer = useRef<number>(0)
  useEffect(() => () => window.clearInterval(timer.current), [])
  const report = useAct(() => companion.emStart('fall'), [['em']])
  const start = () => {
    setResult(null); window.clearInterval(timer.current)
    if ('vibrate' in navigator) navigator.vibrate?.([400, 200, 400])
    let n = 30; setCd(n)
    timer.current = window.setInterval(() => { n -= 1; if (n <= 0) { window.clearInterval(timer.current); setCd(null); void escalate() } else setCd(n) }, 1000)
  }
  const cancel = () => { window.clearInterval(timer.current); setCd(null); setResult('Đã giữ nút xanh 2 giây: hủy. Không ai bị làm phiền.') }
  const escalate = async () => { try { await report.run(); nav('/emergency/case') } catch { /* lỗi hiện ở dưới */ } }
  return (
    <>
      <SubHeader title="Khi bị té" subtitle="Vòng tay phát hiện và hỏi người đeo trước" back="/band" />
      <main className="px-page-margin flex flex-col gap-section">
        <details className="bg-card-surface border border-border-subtle rounded-xl p-3"><summary className="cursor-pointer font-title text-title-md min-h-[32px]">Vòng tay làm gì (chạy ngầm trên vòng)</summary>
        <ol className="flex flex-col gap-2 mt-2">{STEPS.map((s) => (
          <li key={s.id} className="rounded-xl p-3 flex gap-3 border bg-card-surface border-border-subtle">
            <Icon name={s.icon} className={s.who === 'Radar' ? 'text-[#0369A1]' : 'text-primary-deep-teal'} /><div><p className="font-label text-label-sm text-secondary-text">{s.who}</p><p className="font-body text-body-md">{s.text}</p></div></li>))}</ol></details>
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Sau khi vòng thấy té</h2>
          <p className="font-body text-body-md">Vòng rung 30 giây. Người đeo giữ nút xanh 2 giây nếu ổn. Hết giờ, PUSO mở ca <b>nghi ngờ</b> và báo người thân; sau 30 giây nữa không ai hủy thì ca thành <b>khẩn</b>.</p>
        </section>
        {!LIVE ? <NoServer /> : cd === null && !result && (
          <Button icon="play_arrow" variant="outline" onClick={start}>Thử luồng báo té (cần vòng đã ghép)</Button>)}
        {cd !== null && (
          <section className="rounded-2xl bg-urgent-surface border border-urgent/20 p-4 flex flex-col gap-3 items-center text-center">
            <p className="font-title text-title-lg">Vòng đang rung: bạn có ổn không?</p>
            <p className="font-metric text-metric-lg tabular-nums text-urgent">{cd}</p>
            <HoldButton label="Tôi ổn (giữ 2 giây)" onDone={cancel} />
          </section>)}
        <FormError text={report.error} />
        {result && <div className="bg-stable-surface rounded-xl p-4 flex flex-col gap-2"><p className="font-body text-body-md text-on-stable-surface">{result}</p><Button variant="outline" icon="replay" onClick={() => setResult(null)}>Thử lại</Button></div>}
        <Note>Không quét radar định kỳ; nằm yên một mình không bao giờ tự báo. Kết quả kiểm định trên người cao tuổi đeo vòng thật chưa có.</Note>
      </main>
    </>
  )
}
