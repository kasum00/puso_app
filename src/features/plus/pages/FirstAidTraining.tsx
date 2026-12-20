import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { companion, type QuizResult } from '@/services/http/companion'
import { Note, SafetyLine } from '../components/Bits'
import { FormError, Live, useAct, useLive } from '../live'

/** Sơ cứu đột quỵ 4 cấp: đề và đáp án ở máy chủ; máy chủ chấm và cộng xu (lần đầu mỗi cấp). */
export default function FirstAidTraining() {
  const q = useLive(['quiz'], companion.quiz)
  const [lv, setLv] = useState<number | null>(null); const [ans, setAns] = useState<number[]>([]); const [res, setRes] = useState<QuizResult | null>(null)
  const submit = useAct((level: number, a: number[]) => companion.attempt(level, a), [['quiz'], ['wallet']])
  return (
    <>
      <SubHeader title="Sơ cứu đột quỵ" subtitle="4 cấp, máy chủ chấm điểm" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={q}>{(d) => {
          const level = d.levels.find((l) => l.level === lv)
          if (!level) return (
            <section className="flex flex-col gap-3">
              {d.levels.map((l) => (
                <button key={l.level} className="text-left bg-card-surface border border-border-subtle rounded-xl p-4 min-h-[72px]" onClick={() => { setLv(l.level); setAns([]); setRes(null) }}>
                  <span className="block font-title text-title-md">Cấp {l.level}: {l.name}</span>
                  <span className="block font-label text-label-md text-secondary-text">{l.topic}{l.myBest !== null ? ` • tốt nhất ${l.myBest}/${l.questions.length}` : ''}{l.xuPaid ? ' • đã nhận xu' : ''}</span>
                </button>))}
              <Note>{d.source} Mỗi câu đúng {d.xuPerCorrect} xu, chỉ lần đầu làm mỗi cấp.</Note>
            </section>)
          return (
            <section className="flex flex-col gap-4">
              <h2 className="font-title text-title-lg">Cấp {level.level}: {level.name}</h2>
              {level.questions.map((qq, i) => (
                <fieldset key={i} className="flex flex-col gap-2">
                  <legend className="font-title text-title-md mb-1">{i + 1}. {qq.q}</legend>
                  {qq.options.map((o, j) => {
                    const r = res?.review[i]; const mark = r ? (j === r.answer ? 'border-stable bg-stable-surface' : ans[i] === j ? 'border-urgent bg-urgent-surface' : 'border-border-subtle') : ans[i] === j ? 'border-primary-deep-teal bg-soft-mint' : 'border-border-subtle'
                    return <button key={j} disabled={!!res} className={`text-left rounded-xl border p-3 min-h-[48px] font-body text-body-md ${mark}`} onClick={() => setAns((a) => { const n = [...a]; n[i] = j; return n })}>{o}</button>
                  })}
                  {res?.review[i] && <p className="font-label text-label-md text-secondary-text"><Icon name={res.review[i].correct ? 'check_circle' : 'info'} className="align-middle" /> {res.review[i].why}</p>}
                </fieldset>))}
              <FormError text={submit.error} />
              {res ? (
                <div className="rounded-xl bg-stable-surface p-4 flex flex-col gap-2">
                  <p className="font-title text-title-md">Đúng {res.score}/{res.total}. {res.awardedXu > 0 ? `+${res.awardedXu} xu (ví: ${res.balance} xu)` : 'Cấp này đã nhận xu trước đó.'}</p>
                  <Button variant="outline" onClick={() => setLv(null)}>Chọn cấp khác</Button>
                </div>
              ) : <Button icon="send" disabled={submit.busy || ans.filter((x) => x !== undefined).length < level.questions.length} onClick={() => void submit.run(level.level, ans).then(setRes)}>Nộp bài</Button>}
            </section>)
        }}</Live>
        <SafetyLine />
      </main>
    </>
  )
}
