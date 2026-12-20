/** L3 — Ghi nhận vận động / giấc ngủ (tự khai). Cần đồng thuận `lifestyle_self_report`. Số liệu do bạn nhập; PUSO không gợi ý mức "đúng". */
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Controls'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import type { LifestyleEntryInfo } from '@/types/domain'
import { FOOD_GROUPS, HABITS, MEAL_TYPES, PORTIONS, RELAXATIONS, SCALE, SOCIAL_TYPES, SOCIAL_WITH, SUBSTANCES, TRIGGERS, WORKOUTS, fmtMinutes, isLogPillar, isSensitive, pillarOf } from '../shared'

const posInt = (v: string, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= max

function ConsentGate({ onDone }: { onDone: () => void }) {
  const grant = useAct(services.lifestyle.grantConsent, { success: 'Đã ghi nhận đồng ý' })
  return (
    <Card className="flex flex-col gap-3" data-testid="lifestyle-consent">
      <h2 className="font-title text-title-md">Ghi nhận lối sống của bạn</h2>
      <p className="font-body text-body-md text-secondary-text text-pretty">PUSO sẽ lưu những gì bạn tự nhập (bữa ăn, bước, phút vận động, giờ ngủ, căng thẳng, thuốc lá/rượu bia). Chỉ bạn xem được, trừ khi bạn cấp quyền “Lối sống tự khai” cho người thân. Bạn có thể xóa từng ghi nhận và rút lại đồng ý bất cứ lúc nào. PUSO không đọc tin nhắn, danh bạ hay vị trí của bạn.</p>
      <Button full disabled={grant.pending} onClick={async () => { if (await grant.attempt()) onDone() }}>Đồng ý và tiếp tục</Button>
    </Card>
  )
}

function ActivityForm() {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addActivity, { success: 'Đã lưu ghi nhận' })
  const [steps, setSteps] = useState(''); const [mins, setMins] = useState(''); const [type, setType] = useState<string | null>(null); const [note, setNote] = useState(''); const [tried, setTried] = useState(false)
  const sOk = steps.trim() === '' || posInt(steps, 100_000); const mOk = mins.trim() === '' || posInt(mins, 1440); const some = steps.trim() !== '' || mins.trim() !== ''
  return (
    <div className="flex flex-col gap-section">
      <Input label="Số bước" inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} error={tried && !sOk ? 'Nhập số nguyên từ 1 đến 100.000' : undefined} />
      <Input label="Số phút vận động" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} error={tried && !mOk ? 'Nhập số nguyên từ 1 đến 1.440' : undefined} />
      <div role="radiogroup" aria-label="Loại vận động" className="flex flex-wrap gap-2">{WORKOUTS.map((w) => <button key={w.id} type="button" role="radio" aria-checked={type === w.id} onClick={() => setType(type === w.id ? null : w.id)} className={cn('min-h-[48px] min-w-[48px] rounded-full border px-4 font-label text-label-lg', type === w.id ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{w.label}</button>)}</div>
      <Input label="Ghi chú (không bắt buộc)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      {tried && !some && <p role="alert" className="font-label text-label-md text-needs-attention">Nhập số bước hoặc số phút vận động.</p>}
      <Button full disabled={add.pending} onClick={async () => { setTried(true); if (!some || !sOk || !mOk) return
        if (await add.attempt({ ...(steps.trim() ? { steps: Number(steps) } : {}), ...(mins.trim() ? { activeMinutes: Number(mins) } : {}), ...(type ? { workoutType: type } : {}), ...(note.trim() ? { note: note.trim() } : {}) })) nav('/lifestyle/activity') }}>Lưu ghi nhận</Button>
    </div>
  )
}

function SleepForm() {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addSleep, { success: 'Đã lưu ghi nhận' })
  const [bed, setBed] = useState(''); const [wake, setWake] = useState(''); const [aw, setAw] = useState(''); const [note, setNote] = useState(''); const [tried, setTried] = useState(false)
  const mins = bed && wake ? Math.round((Date.parse(wake) - Date.parse(bed)) / 60_000) : null
  const timeErr = !bed || !wake ? 'Chọn giờ đi ngủ và giờ thức dậy' : mins === null || mins < 30 || mins > 960 ? 'Giờ dậy phải sau giờ ngủ (từ 30 phút đến 16 giờ)' : Date.parse(wake) > Date.now() + 5 * 60_000 ? 'Giờ dậy không thể ở tương lai' : undefined
  const awOk = aw.trim() === '' || (/^\d+$/.test(aw.trim()) && Number(aw) <= 20)
  return (
    <div className="flex flex-col gap-section">
      <Input label="Giờ đi ngủ" type="datetime-local" value={bed} onChange={(e) => setBed(e.target.value)} />
      <Input label="Giờ thức dậy" type="datetime-local" value={wake} onChange={(e) => setWake(e.target.value)} error={tried ? timeErr : undefined} />
      {!timeErr && mins !== null && <p className="font-label text-label-md text-secondary-text" aria-live="polite">Thời gian ngủ theo giờ bạn nhập: {fmtMinutes(mins)}</p>}
      <Input label="Số lần thức giấc (không bắt buộc)" inputMode="numeric" value={aw} onChange={(e) => setAw(e.target.value)} error={tried && !awOk ? 'Nhập số từ 0 đến 20' : undefined} />
      <Input label="Ghi chú (không bắt buộc)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button full disabled={add.pending} onClick={async () => { setTried(true); if (timeErr || !awOk) return
        if (await add.attempt({ bedtime: bed, wakeTime: wake, ...(aw.trim() ? { awakenings: Number(aw) } : {}), ...(note.trim() ? { note: note.trim() } : {}) })) nav('/lifestyle/sleep') }}>Lưu ghi nhận</Button>
    </div>
  )
}

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const Chip = ({ on, label, role, onClick }: { on: boolean; label: string; role: 'radio' | 'checkbox'; onClick: () => void }) => (
  <button type="button" role={role} aria-checked={on} onClick={onClick} className={cn('min-h-[48px] min-w-[48px] rounded-full border px-4 font-label text-label-lg', on ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{label}</button>)

/** Bữa ăn: nhãn bạn chọn + mô tả bạn gõ. Không kcal, không gam, không nhận diện ảnh. */
function MealForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate()
  const add = useAct(services.lifestyle.addMeal, { success: 'Đã lưu bữa ăn' }); const upd = useAct((a: { id: string; patch: Parameters<typeof services.lifestyle.updateEntry>[1] }) => services.lifestyle.updateEntry(a.id, a.patch), { success: 'Đã cập nhật bữa ăn' })
  const [type, setType] = useState<string | null>(initial?.mealType ?? null); const [groups, setGroups] = useState<string[]>(initial?.foodGroups ?? [])
  const [desc, setDesc] = useState(initial?.description ?? ''); const [portion, setPortion] = useState<string | null>(initial?.portion ?? null)
  const [at, setAt] = useState(localInput(initial ? new Date(initial.occurredAt) : new Date())); const [tried, setTried] = useState(false)
  const timeErr = !at ? 'Chọn thời điểm' : Date.parse(at) > Date.now() + 5 * 60_000 ? 'Thời điểm không thể ở tương lai' : undefined
  const contentErr = groups.length === 0 && !desc.trim() ? 'Chọn nhóm thực phẩm hoặc mô tả bữa ăn.' : undefined
  const pending = add.pending || upd.pending
  return (
    <div className="flex flex-col gap-section">
      <div role="radiogroup" aria-label="Loại bữa" className="flex flex-wrap gap-2">{MEAL_TYPES.map((m) => <Chip key={m.id} role="radio" on={type === m.id} label={m.label} onClick={() => setType(m.id)} />)}</div>
      {tried && !type && <p role="alert" className="font-label text-label-md text-needs-attention">Chọn loại bữa.</p>}
      <Input label="Thời điểm ăn" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} error={tried ? timeErr : undefined} />
      <Input label="Mô tả (không bắt buộc nếu đã chọn nhóm)" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} />
      <div role="group" aria-label="Nhóm thực phẩm" className="flex flex-wrap gap-2">{FOOD_GROUPS.map((g) => <Chip key={g.id} role="checkbox" on={groups.includes(g.id)} label={g.label} onClick={() => setGroups(groups.includes(g.id) ? groups.filter((x) => x !== g.id) : [...groups, g.id])} />)}</div>
      <div role="radiogroup" aria-label="Khẩu phần so với thường lệ" className="flex flex-wrap gap-2">{PORTIONS.map((p) => <Chip key={p.id} role="radio" on={portion === p.id} label={p.label} onClick={() => setPortion(portion === p.id ? null : p.id)} />)}</div>
      {tried && contentErr && <p role="alert" className="font-label text-label-md text-needs-attention">{contentErr}</p>}
      <Button full disabled={pending} onClick={async () => { setTried(true); if (!type || timeErr || contentErr) return
        const ok = initial
          ? await upd.attempt({ id: initial.id, patch: { occurredAt: at, mealType: type, foodGroups: groups, description: desc.trim() || null, portion } })
          : await add.attempt({ occurredAt: at, mealType: type, ...(groups.length ? { foodGroups: groups } : {}), ...(desc.trim() ? { description: desc.trim() } : {}), ...(portion ? { portion } : {}) })
        if (ok) nav('/lifestyle/nutrition') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

/** Thói quen trong ngày: để trống = bạn không khai; nhập 0 = bạn khai "không có". */
function HabitForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate()
  const add = useAct(services.lifestyle.addHabit, { success: 'Đã lưu thói quen' }); const upd = useAct((a: { id: string; patch: Parameters<typeof services.lifestyle.updateEntry>[1] }) => services.lifestyle.updateEntry(a.id, a.patch), { success: 'Đã cập nhật thói quen' })
  const [date, setDate] = useState(initial?.localDate ?? localInput(new Date()).slice(0, 10))
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(HABITS.map((h) => [h.id, initial && typeof initial[h.id] === 'number' ? String(initial[h.id]) : ''])))
  const [tried, setTried] = useState(false)
  const bad = (x: string) => x.trim() !== '' && !(/^\d+$/.test(x.trim()) && Number(x) <= 20)
  const some = HABITS.some((h) => (v[h.id] ?? '').trim() !== ''); const anyBad = HABITS.some((h) => bad(v[h.id] ?? ''))
  const dateErr = !date ? 'Chọn ngày' : date > localInput(new Date()).slice(0, 10) ? 'Ngày không thể ở tương lai' : undefined
  const pending = add.pending || upd.pending
  return (
    <div className="flex flex-col gap-section">
      <Input label="Ngày" type="date" value={date} disabled={!!initial} onChange={(e) => setDate(e.target.value)} error={tried ? dateErr : undefined} />
      {HABITS.map((h) => <Input key={h.id} label={h.label} inputMode="numeric" value={v[h.id] ?? ''} onChange={(e) => setV({ ...v, [h.id]: e.target.value })} error={tried && bad(v[h.id] ?? '') ? 'Nhập số từ 0 đến 20' : undefined} />)}
      <p className="font-label text-label-md text-secondary-text text-pretty">Để trống nếu bạn không muốn khai mục đó. Nhập 0 nếu hôm nay bạn không có lần nào.</p>
      {tried && !some && <p role="alert" className="font-label text-label-md text-needs-attention">Nhập ít nhất một mục.</p>}
      <Button full disabled={pending} onClick={async () => { setTried(true); if (!some || anyBad || dateErr) return
        const nums = Object.fromEntries(HABITS.filter((h) => (v[h.id] ?? '').trim() !== '').map((h) => [h.id, Number(v[h.id])]))
        const ok = initial
          ? await upd.attempt({ id: initial.id, patch: Object.fromEntries(HABITS.map((h) => [h.id, (v[h.id] ?? '').trim() === '' ? null : Number(v[h.id])])) })
          : await add.attempt({ date, ...nums })
        if (ok) nav('/lifestyle/nutrition') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

type PatchFn = (a: { id: string; patch: Parameters<typeof services.lifestyle.updateEntry>[1] }) => ReturnType<typeof services.lifestyle.updateEntry>
const useUpdate = () => useAct(((a) => services.lifestyle.updateEntry(a.id, a.patch)) as PatchFn, { success: 'Đã cập nhật' })
const today = () => localInput(new Date()).slice(0, 10)

/** Căng thẳng & tâm trạng: thang 1–5 do bạn chọn (bấm lại để bỏ). Không điểm, không nhận định. */
function StressForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addStress, { success: 'Đã lưu ghi nhận' }); const upd = useUpdate()
  const [level, setLevel] = useState<number | null>(initial?.stressLevel ?? null); const [mood, setMood] = useState<number | null>(initial?.mood ?? null)
  const [trig, setTrig] = useState<string[]>(initial?.triggers ?? []); const [note, setNote] = useState(initial?.note ?? '')
  const [at, setAt] = useState(localInput(initial ? new Date(initial.occurredAt) : new Date())); const [tried, setTried] = useState(false)
  const timeErr = !at ? 'Chọn thời điểm' : Date.parse(at) > Date.now() + 5 * 60_000 ? 'Thời điểm không thể ở tương lai' : undefined
  const some = level !== null || mood !== null || trig.length > 0
  const scale = (label: string, v: number | null, set: (n: number | null) => void) => (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2"><p className="font-label text-label-lg">{label}</p>
      <div className="flex gap-2">{SCALE.map((n) => <Chip key={n} role="radio" on={v === n} label={String(n)} onClick={() => set(v === n ? null : n)} />)}</div>
      <p className="font-label text-label-sm text-secondary-text">1 = thấp nhất, 5 = cao nhất (bạn tự chọn). Bỏ trống nếu bạn không muốn khai.</p></div>)
  return (
    <div className="flex flex-col gap-section">
      {scale('Mức căng thẳng', level, setLevel)}{scale('Tâm trạng', mood, setMood)}
      <div role="group" aria-label="Điều khiến bạn căng thẳng" className="flex flex-wrap gap-2">{TRIGGERS.map((t) => <Chip key={t.id} role="checkbox" on={trig.includes(t.id)} label={t.label} onClick={() => setTrig(trig.includes(t.id) ? trig.filter((x) => x !== t.id) : [...trig, t.id])} />)}</div>
      <Input label="Thời điểm" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} error={tried ? timeErr : undefined} />
      <Input label="Ghi chú (không bắt buộc)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      {tried && !some && <p role="alert" className="font-label text-label-md text-needs-attention">Chọn mức căng thẳng, tâm trạng hoặc điều khiến bạn căng thẳng.</p>}
      <Button full disabled={add.pending || upd.pending} onClick={async () => { setTried(true); if (!some || timeErr) return
        const ok = initial ? await upd.attempt({ id: initial.id, patch: { occurredAt: at, stressLevel: level, mood, triggers: trig, note: note.trim() || null } })
          : await add.attempt({ occurredAt: at, ...(level !== null ? { stressLevel: level } : {}), ...(mood !== null ? { mood } : {}), ...(trig.length ? { triggers: trig } : {}), ...(note.trim() ? { note: note.trim() } : {}) })
        if (ok) nav('/lifestyle/stress') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

function RelaxForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addRelaxation, { success: 'Đã lưu ghi nhận' }); const upd = useUpdate()
  const [type, setType] = useState<string | null>(initial?.relaxationType ?? null); const [mins, setMins] = useState(initial?.relaxationMinutes != null ? String(initial.relaxationMinutes) : '')
  const [at, setAt] = useState(localInput(initial ? new Date(initial.occurredAt) : new Date())); const [tried, setTried] = useState(false)
  const timeErr = !at ? 'Chọn thời điểm' : Date.parse(at) > Date.now() + 5 * 60_000 ? 'Thời điểm không thể ở tương lai' : undefined
  const mOk = mins.trim() === '' || posInt(mins, 240)
  return (
    <div className="flex flex-col gap-section">
      <div role="radiogroup" aria-label="Hoạt động thư giãn" className="flex flex-wrap gap-2">{RELAXATIONS.map((r) => <Chip key={r.id} role="radio" on={type === r.id} label={r.label} onClick={() => setType(r.id)} />)}</div>
      {tried && !type && <p role="alert" className="font-label text-label-md text-needs-attention">Chọn hoạt động thư giãn.</p>}
      <Input label="Số phút (không bắt buộc)" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} error={tried && !mOk ? 'Nhập số nguyên từ 1 đến 240' : undefined} />
      <Input label="Thời điểm" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} error={tried ? timeErr : undefined} />
      <Button full disabled={add.pending || upd.pending} onClick={async () => { setTried(true); if (!type || !mOk || timeErr) return
        const ok = initial ? await upd.attempt({ id: initial.id, patch: { occurredAt: at, relaxationType: type, relaxationMinutes: mins.trim() ? Number(mins) : null } })
          : await add.attempt({ occurredAt: at, relaxationType: type, ...(mins.trim() ? { relaxationMinutes: Number(mins) } : {}) })
        if (ok) nav('/lifestyle/stress') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

/** Chất có hại: bạn tự nhập số lần/đơn vị theo cách của bạn; PUSO không quy đổi và không đánh giá. 0 = bạn khai "không có"; không ghi = chưa khai. */
function SubstanceForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addSubstance, { success: 'Đã lưu ghi nhận' }); const upd = useUpdate()
  const [date, setDate] = useState(initial?.localDate ?? today()); const [sub, setSub] = useState<string | null>(initial?.substance ?? null)
  const [count, setCount] = useState(initial?.substanceCount != null ? String(initial.substanceCount) : ''); const [note, setNote] = useState(initial?.note ?? ''); const [tried, setTried] = useState(false)
  const cOk = /^\d+$/.test(count.trim()) && Number(count) <= 99; const dateErr = !date ? 'Chọn ngày' : date > today() ? 'Ngày không thể ở tương lai' : undefined
  return (
    <div className="flex flex-col gap-section">
      <div role="radiogroup" aria-label="Loại" className="flex flex-wrap gap-2">{SUBSTANCES.map((x) => <Chip key={x.id} role="radio" on={sub === x.id} label={x.label} onClick={() => setSub(x.id)} />)}</div>
      {tried && !sub && <p role="alert" className="font-label text-label-md text-needs-attention">Chọn loại.</p>}
      <Input label="Số lần / số đơn vị (bạn tự nhập)" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} error={tried && !cOk ? 'Nhập số từ 0 đến 99' : undefined} />
      <p className="font-label text-label-md text-secondary-text text-pretty">Nhập 0 nếu hôm nay bạn không có. PUSO không quy đổi đơn vị và không đưa ra nhận định.</p>
      <Input label="Ngày" type="date" value={date} disabled={!!initial} onChange={(e) => setDate(e.target.value)} error={tried ? dateErr : undefined} />
      <Input label="Ghi chú (không bắt buộc)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button full disabled={add.pending || upd.pending} onClick={async () => { setTried(true); if (!sub || !cOk || dateErr) return
        const ok = initial ? await upd.attempt({ id: initial.id, patch: { substance: sub as 'tobacco', substanceCount: Number(count), note: note.trim() || null } })
          : await add.attempt({ date, substance: sub as 'tobacco', substanceCount: Number(count), ...(note.trim() ? { note: note.trim() } : {}) })
        if (ok) nav('/lifestyle/substances') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

/** Kết nối xã hội: bạn tự chọn nhãn cho lần liên lạc bạn muốn ghi. PUSO không đọc tin nhắn, danh bạ hay vị trí và không suy ra điều gì từ việc bạn không ghi. */
function SocialForm({ initial }: { initial?: LifestyleEntryInfo }) {
  const nav = useNavigate(); const add = useAct(services.lifestyle.addSocial, { success: 'Đã lưu ghi nhận' }); const upd = useUpdate()
  const [type, setType] = useState<string | null>(initial?.socialType ?? null); const [who, setWho] = useState<string | null>(initial?.socialWith ?? null)
  const [mins, setMins] = useState(initial?.socialMinutes != null ? String(initial.socialMinutes) : ''); const [sup, setSup] = useState<number | null>(initial?.supportLevel ?? null)
  const [note, setNote] = useState(initial?.note ?? ''); const [at, setAt] = useState(localInput(initial ? new Date(initial.occurredAt) : new Date())); const [tried, setTried] = useState(false)
  const timeErr = !at ? 'Chọn thời điểm' : Date.parse(at) > Date.now() + 5 * 60_000 ? 'Thời điểm không thể ở tương lai' : undefined
  const mOk = mins.trim() === '' || posInt(mins, 600)
  return (
    <div className="flex flex-col gap-section">
      <div role="radiogroup" aria-label="Hình thức" className="flex flex-wrap gap-2">{SOCIAL_TYPES.map((x) => <Chip key={x.id} role="radio" on={type === x.id} label={x.label} onClick={() => setType(x.id)} />)}</div>
      {tried && !type && <p role="alert" className="font-label text-label-md text-needs-attention">Chọn hình thức.</p>}
      <div role="radiogroup" aria-label="Với ai (không bắt buộc)" className="flex flex-wrap gap-2">{SOCIAL_WITH.map((x) => <Chip key={x.id} role="radio" on={who === x.id} label={x.label} onClick={() => setWho(who === x.id ? null : x.id)} />)}</div>
      <Input label="Số phút (không bắt buộc)" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} error={tried && !mOk ? 'Nhập số nguyên từ 1 đến 600' : undefined} />
      <div role="radiogroup" aria-label="Cảm nhận được hỗ trợ" className="flex flex-col gap-2"><p className="font-label text-label-lg">Cảm nhận được hỗ trợ (không bắt buộc)</p>
        <div className="flex gap-2">{SCALE.map((n) => <Chip key={n} role="radio" on={sup === n} label={String(n)} onClick={() => setSup(sup === n ? null : n)} />)}</div>
        <p className="font-label text-label-sm text-secondary-text">1 = thấp nhất, 5 = cao nhất (bạn tự chọn). Bỏ trống nếu bạn không muốn khai.</p></div>
      <Input label="Thời điểm" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} error={tried ? timeErr : undefined} />
      <Input label="Ghi chú (không bắt buộc)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button full disabled={add.pending || upd.pending} onClick={async () => { setTried(true); if (!type || !mOk || timeErr) return
        const ok = initial ? await upd.attempt({ id: initial.id, patch: { occurredAt: at, socialType: type, socialWith: who, socialMinutes: mins.trim() ? Number(mins) : null, supportLevel: sup, note: note.trim() || null } })
          : await add.attempt({ occurredAt: at, socialType: type, ...(who ? { socialWith: who } : {}), ...(mins.trim() ? { socialMinutes: Number(mins) } : {}), ...(sup !== null ? { supportLevel: sup } : {}), ...(note.trim() ? { note: note.trim() } : {}) })
        if (ok) nav('/lifestyle/social') }}>{initial ? 'Lưu thay đổi' : 'Lưu ghi nhận'}</Button>
    </div>
  )
}

const TABS: Record<'nutrition' | 'stress', { id: string; label: string }[]> = { nutrition: [{ id: 'meal', label: 'Bữa ăn' }, { id: 'habit', label: 'Thói quen trong ngày' }], stress: [{ id: 'checkin', label: 'Căng thẳng & tâm trạng' }, { id: 'relax', label: 'Thư giãn' }] }

/** Dinh dưỡng, căng thẳng, chất có hại: biểu mẫu theo loại ghi nhận; `?edit=<id>` mở đúng biểu mẫu với dữ liệu sẵn có. */
function EntryForms({ pillar }: { pillar: 'nutrition' | 'stress' | 'substances' | 'social' }) {
  const [sp, setSp] = useSearchParams(); const editId = sp.get('edit')
  const entries = useSvc(['lifestyle', 'entries', 'self', pillar], () => services.lifestyle.listEntries('self', pillar), { enabled: !!editId })
  const tabs = pillar === 'substances' || pillar === 'social' ? [] : TABS[pillar]
  const [mode, setMode] = useState(tabs.find((t) => t.id === sp.get('mode'))?.id ?? tabs[0]?.id ?? '')
  if (editId) return <QueryBoundary q={entries}>{(xs) => { const e = xs.find((x) => x.id === editId)
    if (!e) return <EmptyState icon="link_off" title="Không tìm thấy ghi nhận" body="Ghi nhận này không còn nữa." action={<LinkButton to={`/lifestyle/${pillar}`} variant="soft">Quay lại</LinkButton>} />
    return e.kind === 'diet_habit' ? <HabitForm initial={e} /> : e.kind === 'meal' ? <MealForm initial={e} /> : e.kind === 'stress_checkin' ? <StressForm initial={e} /> : e.kind === 'relaxation' ? <RelaxForm initial={e} /> : e.kind === 'social_contact' ? <SocialForm initial={e} /> : <SubstanceForm initial={e} /> }}</QueryBoundary>
  return (
    <>
      {tabs.length > 0 && <div role="radiogroup" aria-label="Loại ghi nhận" className="flex gap-2">{tabs.map((t) => <button key={t.id} type="button" role="radio" aria-checked={mode === t.id} onClick={() => { setMode(t.id); setSp({ mode: t.id }, { replace: true }) }} className={cn('min-h-[48px] flex-1 rounded-full border font-label text-label-lg', mode === t.id ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{t.label}</button>)}</div>}
      {pillar === 'nutrition' ? (mode === 'habit' ? <HabitForm /> : <MealForm />) : pillar === 'stress' ? (mode === 'relax' ? <RelaxForm /> : <StressForm />) : pillar === 'social' ? <SocialForm /> : <SubstanceForm />}
    </>
  )
}

export default function LifestyleLog() {
  const { pillar } = useParams(); const [granted, setGranted] = useState(false)
  const consent = useSvc(['lifestyle', 'consent'], () => services.lifestyle.consentGranted())
  if (!isLogPillar(pillar)) return <><SubHeader title="Ghi nhận" back="/lifestyle" /><main className="px-page-margin"><EmptyState icon="construction" title="Chưa khả dụng" body="Trụ cột này chưa có ghi nhận ở phiên bản hiện tại." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  const p = pillarOf(pillar)
  return (
    <>
      <SubHeader title={`Ghi nhận ${p.label.toLowerCase()}`} back={`/lifestyle/${pillar}`} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={consent}>{(ok) => ok || granted ? (pillar === 'nutrition' || pillar === 'stress' || pillar === 'substances' || pillar === 'social' ? <EntryForms pillar={pillar} /> : pillar === 'activity' ? <ActivityForm /> : <SleepForm />) : <ConsentGate onDone={() => setGranted(true)} />}</QueryBoundary>
        {isSensitive(pillar) && <p className="font-label text-label-md text-secondary-text text-pretty" data-testid="sensitive-note">Mục riêng tư: chỉ bạn xem được. Người thân chỉ xem nếu bạn cấp riêng quyền “Lối sống nhạy cảm”; quyền “Lối sống tự khai” không bao gồm mục này.</p>}
        <p className="font-label text-label-md text-secondary-text text-pretty">Số liệu do bạn nhập và được gắn nhãn “Tự khai”. PUSO không đề xuất mức phù hợp và không tính calo; hãy hỏi bác sĩ nếu bạn cần định hướng.</p>
      </main>
    </>
  )
}
