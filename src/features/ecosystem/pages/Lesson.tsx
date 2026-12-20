import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { COURSES } from '../data'
import { say } from '../voice'

export default function Lesson() {
  const { courseId } = useParams(); const c = COURSES.find((x) => x.id === courseId) ?? COURSES[0]
  const [i, setI] = useState(0); const [ans, setAns] = useState<number | null>(null)
  const onCards = i < c.cards.length; const q = c.quiz[0]
  return (
    <>
      <SubHeader title={c.title} subtitle={`${Math.min(i + 1, c.cards.length + 1)}/${c.cards.length + 1}`} back="/learn" />
      <main className="px-page-margin flex flex-col gap-4">
        <div className="h-2 rounded-full bg-missing-surface overflow-hidden"><div className="h-full bg-primary-deep-teal" style={{ width: `${((i + 1) / (c.cards.length + 1)) * 100}%` }} /></div>
        {onCards ? (
          <article className="bg-card-surface border border-border-subtle rounded-2xl p-5 min-h-[260px] flex flex-col gap-3">
            <h1 className="font-headline text-headline-lg">{c.cards[i].h}</h1><p className="font-body text-body-lg">{c.cards[i].b}</p>
            <Button variant="outline" icon="volume_up" className="self-start mt-auto" onClick={() => say(`${c.cards[i].h}. ${c.cards[i].b}`)}>Đọc to</Button>
          </article>
        ) : (
          <article className="bg-card-surface border border-border-subtle rounded-2xl p-5 flex flex-col gap-3">
            <h1 className="font-title text-title-lg">{q.q}</h1>
            {q.options.map((o, k) => <button key={o} type="button" onClick={() => setAns(k)} className={`min-h-[56px] rounded-xl border px-4 text-left font-body text-body-lg ${ans === null ? 'border-border-subtle' : k === q.answer ? 'bg-stable-surface border-stable' : ans === k ? 'bg-urgent-surface border-urgent' : 'border-border-subtle'}`}>{o}</button>)}
            {ans !== null && <p className="font-body text-body-md">{ans === q.answer ? 'Đúng rồi. ' : 'Chưa đúng. '}{q.why}</p>}
            {ans === q.answer && <LinkButton to="/learn" icon="school" variant="soft">Học bài khác</LinkButton>}
          </article>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={i === 0} onClick={() => setI(i - 1)} icon="arrow_back">Trước</Button>
          <Button disabled={!onCards} onClick={() => setI(i + 1)} trailingIcon="arrow_forward">{i === c.cards.length - 1 ? 'Làm câu hỏi' : 'Tiếp'}</Button>
        </div>
      </main>
    </>
  )
}
