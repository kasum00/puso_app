import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { SegmentedControl } from '@/components/ui/Controls'
import { useUi } from '@/stores/ui'
import { eco } from '@/services/http/companion'
import { FormError, LIVE, Live, NoServer, useAct, useLive } from '@/features/plus/live'
import { makeRecognizer } from '../voice'

type Mode = 'say' | 'pick'
/** Ghi bữa ăn của chính mình: một câu (máy chủ nhận ra món) hoặc chọn món. Máy chủ tính dinh dưỡng, app không tự cộng số. */
export default function MealLog() {
  const nav = useNavigate(); const toast = useUi((u) => u.showToast)
  const foods = useLive(['foods'], () => eco.foods())
  const [mode, setMode] = useState<Mode>('say')
  const [text, setText] = useState(''); const [voice, setVoice] = useState(false)
  const [items, setItems] = useState<{ foodId: string; qty: number }[]>([])
  const [search, setSearch] = useState(''); const [listening, setListening] = useState(false)
  const rec = makeRecognizer()
  const save = useAct((b: { sentence: string } | { items: { foodId: string; qty: number }[] }, src: 'text' | 'voice' | 'pick') => eco.addMeal(b, src), [['meals']])
  const listen = () => { if (!rec) return; setListening(true); rec.onresult = (e) => { setText(e.results[0][0].transcript); setVoice(true) }; rec.onend = () => setListening(false); rec.onerror = () => setListening(false); rec.start() }
  const add = (id: string) => setItems((xs) => (xs.some((x) => x.foodId === id) ? xs.map((x) => (x.foodId === id ? { ...x, qty: x.qty + 1 } : x)) : [...xs, { foodId: id, qty: 1 }]))
  const setQty = (id: string, q: number) => setItems((xs) => (q < 0.5 ? xs.filter((x) => x.foodId !== id) : xs.map((x) => (x.foodId === id ? { ...x, qty: q } : x))))
  const shown = useMemo(() => { const q = search.trim().toLowerCase(); const all = foods.data ?? []; return q ? all.filter((d) => [d.name, ...d.aliases].some((a) => a.toLowerCase().includes(q))) : all }, [search, foods.data])
  const submit = async () => {
    const ok = await (mode === 'say' ? save.run({ sentence: text.trim() }, voice ? 'voice' : 'text') : save.run({ items }, 'pick')).then(() => true).catch(() => false)
    if (ok) { toast('Đã lưu bữa ăn', 'success'); nav('/kitchen') }
  }
  return (
    <>
      <SubHeader title="Ghi bữa ăn" subtitle="Nói một câu hoặc chọn món" back="/kitchen" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <>
          <SegmentedControl label="Cách ghi" value={mode} onChange={setMode} options={[{ id: 'say', label: 'Nói / gõ' }, { id: 'pick', label: 'Chọn món' }]} />
          {mode === 'say' ? <section className="flex flex-col gap-2">
            <textarea rows={2} value={text} onChange={(e) => { setText(e.target.value); setVoice(false) }} className="rounded-xl border border-border-subtle p-3 text-[16px]" placeholder="Trưa nay ăn hai bát cơm, cá kho với rau muống luộc" aria-label="Mô tả bữa ăn" />
            {rec && <Button variant="soft" icon="mic" className="self-start" onClick={listen} disabled={listening}>{listening ? 'Đang nghe…' : 'Nói'}</Button>}
            <p className="font-label text-label-sm text-secondary-text">Máy chủ PUSO nhận ra món trong câu và tính theo khẩu phần thông dụng (1 bát, 1 tô, 1 đĩa).</p>
          </section> : <Live q={foods} isEmpty={(d) => d.length === 0} empty="Bảng món ăn trên máy chủ đang trống.">
            {() => <section className="flex flex-col gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm món: bún, cơm tấm…" className="min-h-[48px] rounded-full border border-border-subtle px-4 text-[16px]" aria-label="Tìm món" />
              <div className="flex flex-wrap gap-2">{shown.map((d) => <button key={d.id} type="button" onClick={() => add(d.id)} className="min-h-[44px] px-3 rounded-full bg-card-surface border border-border-subtle font-label text-label-lg">+ {d.name}</button>)}</div>
              {items.length > 0 && <ul className="flex flex-col gap-2 bg-card-surface border border-border-subtle rounded-xl p-3">{items.map((i) => { const d = foods.data?.find((x) => x.id === i.foodId); return (
                <li key={i.foodId} className="flex items-center gap-2"><span className="flex-1 font-body text-body-md">{d?.name} <span className="text-secondary-text">({d?.portion})</span></span>
                  <button type="button" aria-label={`Bớt ${d?.name}`} onClick={() => setQty(i.foodId, i.qty - 0.5)} className="w-10 h-10 rounded-full border border-border-subtle">−</button><span className="w-8 text-center tabular-nums">{i.qty}</span>
                  <button type="button" aria-label={`Thêm ${d?.name}`} onClick={() => setQty(i.foodId, i.qty + 0.5)} className="w-10 h-10 rounded-full border border-border-subtle">+</button></li>) })}</ul>}
            </section>}
          </Live>}
          <FormError text={save.error} />
          <Button onClick={() => void submit()} disabled={save.busy || (mode === 'say' ? !text.trim() : !items.length)} icon="check">Lưu bữa ăn</Button>
        </>}
      </main>
    </>
  )
}
