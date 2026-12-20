import { useEffect, useRef, useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Controls'
import { companion, type EcgItem, type EcgReview } from '@/services/http/companion'
import { Note, SafetyLine } from '../components/Bits'
import { FormError, LIVE, Live, useAct, useLive, when } from '../live'

const CONCL: Record<EcgReview['conclusion'], string> = { sinus_rhythm: 'Nhịp xoang (đều)', possible_af: 'Nghi rung nhĩ, cần khám tim mạch', other_rhythm: 'Nhịp khác, cần khám', unreadable: 'Bản ghi nhiễu, cần đo lại' }

/** Vẽ đúng tín hiệu vòng tay gửi lên (µV). Không có tín hiệu thì không vẽ gì. */
function Trace({ r }: { r: EcgItem }) {
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = cv.current; const s = r.samplesUv; if (!c || !s?.length) return
    const ctx = c.getContext('2d'); if (!ctx) return
    const w = c.width, h = c.height; ctx.clearRect(0, 0, w, h)
    const mx = Math.max(...s.map(Math.abs)) || 1
    ctx.strokeStyle = '#087F75'; ctx.lineWidth = 1.2; ctx.beginPath()
    s.forEach((v, i) => { const x = (i / (s.length - 1)) * w; const y = h / 2 - (v / mx) * (h / 2 - 4); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.stroke()
  }, [r])
  return <canvas ref={cv} width={1200} height={160} className="w-full h-40 bg-white rounded-lg border border-border-subtle" aria-label={`Điện tâm đồ ${r.durationS} giây`} />
}

function Detail({ id, doctor }: { id: string; doctor: boolean }) {
  const q = useLive(['ecg', id], () => companion.ecg(id))
  const [c, setC] = useState<EcgReview['conclusion']>('sinus_rhythm'); const [note, setNote] = useState('')
  const rv = useAct((cc: EcgReview['conclusion'], n: string) => companion.review(id, cc, n || undefined), [['ecg', id], ['worklist'], ['ecgs']])
  return (
    <Live q={q}>{(r) => (
      <div className="flex flex-col gap-3">
        <Trace r={r} />
        <p className="font-label text-label-md text-secondary-text">{when(r.recordedAt)} • {r.durationS} giây • {r.sampleRateHz} mẫu/giây • {r.trigger === 'ppg_irregular' ? 'đo khi vòng thấy nhịp không đều' : 'tự đo'}</p>
        {r.review ? (
          <div className="rounded-xl bg-stable-surface p-3"><p className="font-title text-title-md">{CONCL[r.review.conclusion]}</p>
            {r.review.note && <p className="font-body text-body-md">{r.review.note}</p>}<Note>{r.review.doctorName ?? 'Bác sĩ'} • {when(r.review.reviewedAt)}</Note></div>
        ) : doctor ? (
          <div className="flex flex-col gap-2 rounded-xl border border-border-subtle p-3">
            <Select label="Kết luận của bác sĩ" value={c} onChange={(e) => setC(e.target.value as EcgReview['conclusion'])}>{Object.entries(CONCL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
            <textarea className="border border-border-subtle rounded-lg p-2 font-body" rows={2} maxLength={500} placeholder="Ghi chú cho người bệnh" value={note} onChange={(e) => setNote(e.target.value)} />
            <FormError text={rv.error} /><Button icon="draw" disabled={rv.busy} onClick={() => void rv.run(c, note)}>Ký kết luận</Button>
          </div>
        ) : <p className="font-body text-body-md rounded-xl bg-attention-surface p-3">Đang chờ bác sĩ đọc. PUSO không tự kết luận điện tâm đồ.</p>}
      </div>)}</Live>
  )
}

export default function EcgSpot() {
  const mine = useLive(['ecgs'], () => companion.ecgs())
  const work = useLive(['worklist'], companion.worklist)
  const [open, setOpen] = useState<string | null>(null)
  const doctor = (work.data?.length ?? 0) > 0
  return (
    <>
      <SubHeader title="Điện tâm đồ 30 giây" subtitle="Đo trên vòng tay, bác sĩ đọc" back="/band" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Cách đo</h2>
          <p className="font-body text-body-md">Ngồi yên, đặt ngón tay bàn tay kia lên điện cực trên mặt vòng 30 giây. Vòng ghi điện tâm đồ 1 chuyển đạo và gửi qua điện thoại lên PUSO để bác sĩ đọc.</p>
          <Note>Bản ghi chỉ có sau khi vòng tay thật gửi lên. Ứng dụng không tạo hay mô phỏng tín hiệu.</Note>
        </section>
        {LIVE && doctor && (
          <section className="flex flex-col gap-2">
            <h2 className="font-title text-title-lg">Chờ bác sĩ đọc ({work.data?.length})</h2>
            {work.data?.map((w) => (
              <div key={w.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex flex-col gap-2">
                <button className="text-left font-title text-title-md min-h-[48px]" onClick={() => setOpen(open === w.id ? null : w.id)}>{w.patientName ?? 'Người bệnh'} • {when(w.recordedAt)}{w.trigger === 'ppg_irregular' ? ' • vòng thấy nhịp không đều' : ''}</button>
                {open === w.id && <Detail id={w.id} doctor />}
              </div>))}
          </section>)}
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Bản ghi của tôi</h2>
          <Live q={mine} isEmpty={(d) => d.length === 0} empty="Chưa có bản ECG nào từ vòng tay.">
            {(d) => d.map((r) => (
              <div key={r.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex flex-col gap-2">
                <button className="text-left min-h-[48px]" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <span className="block font-title text-title-md">{when(r.recordedAt)} • {r.durationS} giây</span>
                  <span className="block font-label text-label-md text-secondary-text">{r.review ? CONCL[r.review.conclusion] : 'Đang chờ bác sĩ đọc'}</span>
                </button>
                {open === r.id && <Detail id={r.id} doctor={false} />}
              </div>))}
          </Live>
        </section>
        <SafetyLine />
      </main>
    </>
  )
}
