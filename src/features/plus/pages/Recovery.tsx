import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { makeRecognizer } from '@/features/ecosystem/voice'
import { companion } from '@/services/http/companion'
import { ApiError } from '@/services/http/client'
import { PHQ2, PHQ_OPTS, SPEECH_LINES } from '../data'
import { Note, SafetyLine } from '../components/Bits'
import { FormError, LIVE, Live, NoServer, useAct, useLive, when } from '../live'

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[.,!?]/g, '').split(/\s+/).filter(Boolean)
/** Số từ của câu mẫu có trong lời nói nghe được. Chỉ để tự theo dõi, không phải thang điểm lời nói lâm sàng. */
const overlap = (target: string, heard: string) => { const t = norm(target); const h = new Set(norm(heard)); return { hit: t.filter((w) => h.has(w)).length, of: t.length } }
const KIND: Record<string, string> = { movement: 'Vận động', speech: 'Lời nói', cognitive: 'Nhận thức', mood: 'Tâm trạng' }
const EXER: Record<string, string> = { 'sts-otago': '/coach/sts-otago', 'arm-raise': '/coach/arm-raise', 'steadi-30s': '/coach/steadi-30s', squat: '/coach/squat' }

function Speech() {
  const [i, setI] = useState(0); const [heard, setHeard] = useState(''); const [busy, setBusy] = useState(false); const [typed, setTyped] = useState('')
  const log = useAct((h: string) => { const o = overlap(SPEECH_LINES[i] as string, h); return companion.logRecovery({ kind: 'speech', score: o.hit, maxScore: o.of, detail: `Câu ${i + 1}` }) }, [['recovery']])
  const take = (h: string) => { setHeard(h); void log.run(h) }
  const listen = () => { const r = makeRecognizer(); if (!r) { setHeard('Trình duyệt chưa nghe được giọng nói: người nhà gõ lại lời nói bên dưới.'); return } setBusy(true)
    r.onresult = (e) => take(e.results[0]?.[0]?.transcript ?? ''); r.onerror = () => setBusy(false); r.onend = () => setBusy(false); r.start() }
  const o = heard ? overlap(SPEECH_LINES[i] as string, heard) : null
  return (
    <section id="speech" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
      <h2 className="font-title text-title-lg">Luyện nói</h2>
      <p className="font-body text-body-lg">Câu {i + 1}/{SPEECH_LINES.length}: <b>“{SPEECH_LINES[i]}”</b></p>
      <Button icon="mic" disabled={busy} onClick={listen}>{busy ? 'Đang nghe…' : 'Đọc to câu này'}</Button>
      <div className="flex gap-2"><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Hoặc người nhà gõ lại lời nói" className="flex-1 min-h-[48px] rounded-md border border-border-subtle px-3 font-body" /><Button variant="outline" onClick={() => take(typed)}>Lưu</Button></div>
      {o && <p className="font-label text-label-md text-secondary-text">Nghe được: {heard} • khớp {o.hit}/{o.of} từ</p>}
      <FormError text={log.error} />
      {i < SPEECH_LINES.length - 1 && <Button variant="ghost" onClick={() => { setI(i + 1); setHeard(''); setTyped('') }}>Câu tiếp</Button>}
    </section>
  )
}

function Brain() {
  const [len, setLen] = useState(3); const [seq, setSeq] = useState(''); const [show, setShow] = useState(false); const [ans, setAns] = useState(''); const [msg, setMsg] = useState('')
  const log = useAct((n: number, ok: boolean) => companion.logRecovery({ kind: 'cognitive', score: ok ? n : 0, maxScore: n, detail: 'Nhớ dãy số' }), [['recovery']])
  const start = () => { const q = Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join(''); setSeq(q); setShow(true); setAns(''); setMsg(''); window.setTimeout(() => setShow(false), 1000 + len * 600) }
  const check = () => { const ok = ans === seq; void log.run(len, ok); setMsg(ok ? `Đúng: nhớ được ${len} số.` : `Dãy đúng là ${seq}.`); setLen(ok ? len + 1 : Math.max(3, len - 1)); setSeq('') }
  return (
    <section id="brain" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
      <h2 className="font-title text-title-lg">Trò chơi nhớ dãy số</h2>
      {show ? <p className="font-metric text-metric-lg tracking-[0.3em] text-center">{seq}</p>
        : seq ? <div className="flex gap-2"><input inputMode="numeric" value={ans} onChange={(e) => setAns(e.target.value.replace(/\D/g, ''))} aria-label="Dãy số bạn nhớ" className="flex-1 min-h-[48px] rounded-md border border-border-subtle px-3 font-metric text-title-lg tracking-[0.2em]" /><Button onClick={check}>Xong</Button></div>
        : <Button icon="psychology" onClick={start}>Bắt đầu với {len} số</Button>}
      {msg && <p className="font-body text-body-md">{msg}</p>}<FormError text={log.error} />
      <Note>Trò chơi rèn luyện, không phải công cụ sàng lọc hay chẩn đoán suy giảm nhận thức.</Note>
    </section>
  )
}

function Mood() {
  const [a, setA] = useState<number[]>([-1, -1]); const [needConsent, setNeedConsent] = useState(false)
  const save = useAct((x: [number, number]) => companion.phq2(x))
  const grant = useAct(() => companion.grant('lifestyle_self_report'))
  const submit = async () => { try { await save.run([a[0] as number, a[1] as number]) } catch (e) { if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED') setNeedConsent(true) } }
  const r = save.data
  return (
    <section id="mood" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
      <h2 className="font-title text-title-lg">Tâm trạng 2 tuần qua (PHQ-2)</h2>
      {PHQ2.map((q, qi) => (
        <fieldset key={q} className="flex flex-col gap-1"><legend className="font-body text-body-md mb-1">{q}</legend>
          <div className="grid grid-cols-2 gap-2">{PHQ_OPTS.map((o, oi) => (
            <button key={o} type="button" onClick={() => setA((x) => { const n = [...x]; n[qi] = oi; return n })} className={`rounded-lg border p-2 min-h-[48px] font-label text-label-md ${a[qi] === oi ? 'border-primary-deep-teal bg-soft-mint' : 'border-border-subtle'}`}>{o}</button>))}</div>
        </fieldset>))}
      {needConsent && !grant.data && <div className="flex flex-col gap-2 bg-attention-surface rounded-lg p-3"><p className="font-body text-body-md">Lưu câu trả lời cần bạn đồng ý “Ghi nhận lối sống tự khai”.</p><Button variant="outline" disabled={grant.busy} onClick={() => void grant.run().then(() => { setNeedConsent(false); void submit() })}>Đồng ý và lưu</Button></div>}
      <Button disabled={a.some((x) => x < 0) || save.busy} onClick={() => void submit()}>Lưu</Button>
      <FormError text={needConsent ? null : save.error} />
      {r && <p className="font-body text-body-md rounded-lg p-3 bg-soft-mint">Điểm {r.score}/6. {r.positive ? 'Kết quả sàng lọc dương tính: nên trao đổi với bác sĩ để được đánh giá thêm.' : 'Kết quả sàng lọc âm tính.'} Đây không phải chẩn đoán.</p>}
      <Note>PHQ-2 (Kroenke và cộng sự, 2003): tổng từ 3 điểm là sàng lọc dương tính. Nếu có ý nghĩ làm hại bản thân, gọi 115 hoặc tới cơ sở y tế gần nhất ngay.</Note>
    </section>
  )
}

/** PUSO Recovery: kế hoạch do bác sĩ/kỹ thuật viên giao trên máy chủ, người bệnh ghi lại từng lần tập. Chưa có kế hoạch thì không bịa ra kế hoạch. */
export default function Recovery() {
  const q = useLive(['recovery'], () => companion.recovery())
  const done = useAct((taskId: string) => companion.logRecovery({ kind: 'task', taskId }), [['recovery']])
  return (
    <>
      <SubHeader title="Phục hồi sau đột quỵ" subtitle="Theo kế hoạch bác sĩ giao" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={q}>{(d) => d.plan ? (
          <section className="flex flex-col gap-2">
            <p className="font-body text-body-md">{d.plan.condition} • bắt đầu {d.plan.startsOn} • {d.plan.clinicianName ?? 'Bác sĩ'} giao, cập nhật {when(d.plan.updatedAt)}</p>
            {d.plan.tasks.map((t) => (
              <div key={t.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex items-center gap-3">
                <Icon name="task_alt" className="text-primary-deep-teal" />
                <div className="flex-1"><p className="font-title text-title-md">{t.title}</p><p className="font-label text-label-md text-secondary-text">{KIND[t.kind]} • {t.perWeek} lần/tuần • 7 ngày qua: {t.doneLast7Days ?? '—'}</p>
                  {t.exerciseId && EXER[t.exerciseId] && <Link to={EXER[t.exerciseId] as string} className="font-label text-label-md text-primary-dark underline">Tập với camera</Link>}</div>
                <Button variant="outline" disabled={done.busy} onClick={() => void done.run(t.id)}>Đã tập</Button>
              </div>))}
            <FormError text={done.error} />
          </section>
        ) : <p className="font-body text-body-md rounded-xl bg-missing-surface p-4">Bác sĩ hoặc kỹ thuật viên phục hồi chức năng chưa giao kế hoạch. Khi cơ sở bạn chọn trong PUSO giao bài, bài sẽ hiện ở đây.</p>}</Live>
        {LIVE ? <><Speech /><Brain /><Mood /></> : <NoServer />}
        <SafetyLine />
      </main>
    </>
  )
}
