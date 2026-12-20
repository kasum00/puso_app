import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { makeRecognizer } from '@/features/ecosystem/voice'
import { companion, type EmEvent } from '@/services/http/companion'
import { Note } from '../components/Bits'
import { FormError, LIVE, Live, useAct, useLive, when } from '../live'

/** Ca khẩn cấp hai tầng do MÁY CHỦ quản lý: té từ vòng tay = NGHI NGỜ (báo người thân, 30 giây sau thành KHẨN); SOS bấm hoặc nói = KHẨN ngay. */
const TEXT: Record<string, string> = {
  created: 'Mở ca', activated: 'Đã kích hoạt, đang báo người thân', contact_notified: 'Đã báo một người thân trong ứng dụng', contact_notify_failed: 'Không nhắn được tới liên hệ ngoài PUSO (chưa có SMS)',
  location_shared: 'Đã ghi vị trí', cancelled: 'Đã hủy', resolved: 'Đã kết thúc', contact_acknowledged: 'Người thân xác nhận đã nhận tin',
  dispatch_not_supported: 'PUSO không tự gọi cấp cứu: hãy gọi 115 nếu cần', escalated: 'Chuyển sang tầng KHẨN',
}
/** Câu kích hoạt SOS giọng nói còn chờ chốt; tạm dùng "cứu tôi" / "cứu với" / "PUSO ơi". */
const TRIGGER = /(cứu tôi|cứu với|cứu|puso ơi)/i

function Open({ e }: { e: EmEvent }) {
  const urgent = e.tier === 'urgent'
  const cancel = useAct(() => companion.emCancel(e.id), [['em']]); const esc = useAct(() => companion.emEscalate(e.id), [['em']]); const done = useAct(() => companion.emResolve(e.id), [['em']])
  const err = cancel.error ?? esc.error ?? done.error
  return (
    <>
      <section className={`rounded-2xl p-4 flex flex-col gap-2 ${urgent ? 'bg-urgent-surface' : 'bg-attention-surface'}`}>
        <p className="font-title text-title-lg">{urgent ? 'KHẨN' : 'NGHI NGỜ: đang xác minh'}</p>
        <p className="font-body text-body-md">{urgent ? 'Gọi 115 ngay nếu có dấu hiệu nguy hiểm. Người thân đã được báo trong ứng dụng.' : `Người thân đã được báo. Nếu không ai hủy, ca thành khẩn lúc ${when(e.escalateAt)}.`}</p>
        <a href="tel:115" className="rounded-xl bg-urgent text-white font-title text-title-md min-h-[56px] flex items-center justify-center gap-2"><Icon name="call" />Gọi 115</a>
        <div className="flex flex-wrap gap-2">
          {!urgent && <Button variant="outline" icon="priority_high" disabled={esc.busy} onClick={() => void esc.run()}>Chuyển khẩn ngay</Button>}
          <Button variant="outline" icon="check" disabled={cancel.busy} onClick={() => void cancel.run()}>Tôi ổn, hủy</Button>
          <Button variant="ghost" disabled={done.busy} onClick={() => void done.run()}>Đã an toàn, kết thúc</Button>
        </div>
        <FormError text={err} />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-title text-title-lg">Diễn biến (từ máy chủ)</h2>
        <ol className="flex flex-col gap-1">{e.timeline.map((t, i) => <li key={i} className="font-body text-body-md"><span className="font-label text-label-md text-secondary-text tabular-nums">{when(t.at)}</span> {TEXT[t.type] ?? t.type}</li>)}</ol>
        {e.recipients.length > 0 && <Note>Người nhận: {e.recipients.map((r) => `${r.name} (${r.deliveryStatus === 'sent' ? 'đã gửi' : r.deliveryStatus === 'failed' ? 'không gửi được' : 'đang gửi'})`).join(', ')}</Note>}
      </section>
    </>
  )
}

export default function EmergencyCase() {
  const q = useLive(['em'], companion.emCurrent)
  const start = useAct((t: 'manual' | 'voice') => companion.emStart(t), [['em']])
  const [undo, setUndo] = useState<number | null>(null); const [heard, setHeard] = useState(''); const timer = useRef(0)
  useEffect(() => () => window.clearInterval(timer.current), [])
  useEffect(() => { if (!q.data || q.data.tier !== 'suspect') return; const t = window.setInterval(() => void q.refetch(), 5000); return () => window.clearInterval(t) }, [q])
  const startUndo = (t: 'manual' | 'voice') => {
    let n = 5; setUndo(n); window.clearInterval(timer.current)
    timer.current = window.setInterval(() => { n--; if (n <= 0) { window.clearInterval(timer.current); setUndo(null); void start.run(t) } else setUndo(n) }, 1000)
  }
  const listen = () => {
    const r = makeRecognizer(); if (!r) { setHeard('Trình duyệt này chưa nghe được giọng nói. Dùng nút SOS.'); return }
    setHeard('Đang nghe…')
    r.onresult = (e) => { const all = Array.from(e.results).flatMap((x) => Array.from(x).map((a) => a.transcript)).join(' | '); setHeard(all); if (TRIGGER.test(all)) startUndo('voice') }
    r.onerror = () => setHeard('Không nghe được (micro bị chặn hoặc không có mạng).'); r.onend = () => undefined; r.start()
  }
  return (
    <>
      <SubHeader title="Ca khẩn cấp" subtitle="Hai tầng: nghi ngờ và khẩn" back="/emergency" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={q} isEmpty={(d) => d === null} empty="Không có ca khẩn cấp nào đang mở.">{(e) => e && <Open e={e} />}</Live>
        {LIVE && !q.isLoading && !q.data && (
          undo !== null ? (
            <section className="rounded-2xl bg-urgent-surface p-4 flex flex-col items-center gap-3 text-center">
              <p className="font-title text-title-lg">Đang mở ca khẩn cấp</p><p className="font-metric text-metric-lg text-urgent tabular-nums">{undo}</p>
              <Button variant="outline" onClick={() => { window.clearInterval(timer.current); setUndo(null) }}>Hoàn tác</Button>
            </section>
          ) : (
            <section className="flex flex-col gap-3">
              <Button icon="sos" className="bg-urgent text-white" onClick={() => startUndo('manual')}>SOS: báo người thân ngay</Button>
              <Button variant="outline" icon="mic" onClick={listen}>SOS bằng giọng nói ("cứu tôi")</Button>
              {heard && <Note>Nghe được: {heard}</Note>}
              <FormError text={start.error} />
            </section>))}
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-md">Báo thay cho người khác</h2>
          <p className="font-body text-body-md">Thấy người khác méo mặt, yếu tay chân, nói khó hoặc bất tỉnh: gọi <a className="underline font-bold" href="tel:115">115</a> ngay, nói địa chỉ và giờ bắt đầu.</p>
          <Link to="/emergency/medical-card" className="font-label text-label-lg text-primary-dark underline min-h-[48px] inline-flex items-center">Thẻ y tế khẩn cấp của tôi</Link>
        </section>
      </main>
    </>
  )
}
