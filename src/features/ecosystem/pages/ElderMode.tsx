import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { services } from '@/services'
import { eco } from '@/services/http/companion'
import { Err, LIVE, Loading, NoServer, useAct, useLive } from '@/features/plus/live'
import { defaultScript, medKey, useVoice } from '../store'
import { PillArt } from '../components/PillArt'
import { stepOf } from './CareLoop'
import { makeRecognizer, isYes, playReminder } from '../voice'

const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })

/** Chế độ chữ lớn cho chính người uống thuốc: một thẻ lớn vào giờ uống, một nút xanh, giọng con cháu. Cữ thuốc đọc từ máy chủ. */
export default function ElderMode() {
  const q = useLive(['careloop', 'self'], () => eco.careloop('me'))
  const v = useVoice()
  const take = useAct((id: string) => services.medication.setDose(id, 'taken'), [['careloop']])
  const [cheer, setCheer] = useState(false); const [listening, setListening] = useState(false); const [heard, setHeard] = useState('')
  const rec = makeRecognizer()
  const doses = q.data ? q.data.doses.map((d) => ({ d, st: stepOf(d, q.data.settings) })) : []
  const due = doses.find((x) => ['band', 'phone', 'family', 'late'].includes(x.st))?.d
  const next = doses.find((x) => x.st === 'upcoming')?.d
  const voice = due ? v.voices[medKey(due.medication)] : undefined
  const script = due ? voice?.script ?? defaultScript(due.medication) : ''
  useEffect(() => { if (due && doses.find((x) => x.d.id === due.id)?.st === 'phone') void playReminder(medKey(due.medication), script) }, [due?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = async () => { if (!due) return; if (await take.run(due.id).then(() => true).catch(() => false)) setCheer(true) }
  const listen = () => {
    if (!rec) return
    setListening(true); setHeard('')
    rec.onresult = (e) => { const t = Array.from(e.results[0]).map((a) => a.transcript).join(' / '); setHeard(t); if (isYes(t)) void done() }
    rec.onerror = () => setListening(false); rec.onend = () => setListening(false); rec.start()
  }
  const taken = doses.filter((x) => x.st === 'taken').length
  return (
    <div className="min-h-screen bg-[#FDFCF7] flex flex-col">
      <div className="px-4 pt-4 flex items-center justify-between gap-2 no-print">
        <Link to="/careloop" className="inline-flex items-center gap-1 min-h-[48px] px-3 rounded-full bg-card-surface border border-border-subtle font-label text-label-lg"><Icon name="arrow_back" />Thoát</Link>
        <Link to="/emergency" className="inline-flex items-center gap-2 min-h-[56px] px-5 rounded-full bg-urgent text-white font-title text-title-lg"><Icon name="sos" filled />SOS</Link>
      </div>
      <main className="flex-1 px-4 py-4 flex flex-col gap-4">
        {!LIVE ? <NoServer /> : q.isLoading ? <Loading /> : q.error ? <Err e={q.error} /> : cheer ? (
          <section className="flex-1 flex flex-col items-center justify-center text-center gap-4 bg-stable-surface rounded-[28px] p-6" aria-live="assertive">
            <Icon name="celebration" filled className="text-[5rem] text-stable" />
            <h1 className="font-headline text-[2.5rem] leading-tight text-on-stable-surface">Hoan hô!</h1>
            <p className="font-body text-[1.5rem] leading-snug text-dark-ink">Đã ghi là uống thuốc rồi. Người nhà được phép xem sẽ thấy ngay.</p>
            <button type="button" onClick={() => setCheer(false)} className="min-h-[64px] px-8 rounded-full bg-primary-deep-teal text-white font-title text-[1.375rem]">Về màn hình chính</button>
          </section>
        ) : due ? (
          <section className="flex-1 flex flex-col gap-4 bg-card-surface rounded-[28px] p-5 border-4 border-primary-deep-teal" aria-live="assertive">
            <p className="font-title text-[1.5rem] text-primary-dark">Đến giờ uống thuốc {hm(due.scheduledFor)}</p>
            <PillArt name={due.medication} dose={due.doseText ?? ''} shape="round" tint="#F3F6FF" photo={v.pillPhoto[medKey(due.medication)]} size="xl" />
            <h1 className="font-headline text-[2.25rem] leading-tight">{due.medication}{due.doseText ? ` ${due.doseText}` : ''}</h1>
            <button type="button" onClick={() => void playReminder(medKey(due.medication), script)} className="min-h-[64px] rounded-2xl bg-soft-mint text-primary-dark font-title text-[1.25rem] flex items-center justify-center gap-3"><Icon name="volume_up" filled className="text-[2rem]" />Nghe lời nhắc{voice?.recorded ? ` của ${voice.by}` : ''}</button>
            <button type="button" disabled={take.busy} onClick={() => void done()} className="min-h-[120px] rounded-[28px] bg-stable text-white font-headline text-[2.5rem] flex items-center justify-center gap-3 shadow-lg active:scale-[0.99]"><Icon name="check_circle" filled className="text-[3rem]" />ĐÃ UỐNG</button>
            {rec && <button type="button" onClick={listen} disabled={listening} className="min-h-[64px] rounded-2xl bg-card-surface border-2 border-primary-deep-teal text-primary-dark font-title text-[1.25rem] flex items-center justify-center gap-3"><Icon name="mic" filled className="text-[2rem]" />{listening ? 'Đang nghe… nói "rồi"' : 'Hoặc bấm vào đây và nói "rồi"'}</button>}
            {heard && <p className="font-label text-label-lg text-secondary-text text-center">Nghe được: "{heard}"{isYes(heard) ? '' : '. Chưa rõ, bấm nút xanh nhé.'}</p>}
            {take.error && <p className="font-label text-label-lg text-on-urgent-surface" role="alert">{take.error}</p>}
          </section>
        ) : (
          <section className="flex-1 flex flex-col items-center justify-center text-center gap-4 bg-card-surface rounded-[28px] p-6 border border-border-subtle">
            <Icon name="medication" className="text-[4.5rem] text-primary-deep-teal" />
            <h1 className="font-headline text-[2.25rem] leading-tight">{doses.length ? `Hôm nay đã uống ${taken} cữ` : 'Hôm nay không có cữ thuốc'}</h1>
            {next && <p className="font-body text-[1.5rem]">Cữ tiếp theo lúc {hm(next.scheduledFor)}: {next.medication}</p>}
          </section>
        )}
        <Link to="/health/manual?metric=bloodPressure" className="min-h-[64px] rounded-2xl bg-attention-surface text-on-attention-surface font-title text-[1.25rem] flex items-center justify-center gap-3"><Icon name="monitor_heart" className="text-[2rem]" />Thấy mệt: đo và ghi huyết áp</Link>
        <p className="font-label text-label-lg text-on-urgent-surface bg-urgent-surface rounded-xl p-3">Méo mặt, yếu tay chân, nói khó, đau ngực: gọi <a href="tel:115" className="underline font-bold">115</a> ngay.</p>
      </main>
    </div>
  )
}

