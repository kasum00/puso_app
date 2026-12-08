/** L3 — Ghi nhận vận động / giấc ngủ (tự khai). Cần đồng thuận `lifestyle_self_report`. Số liệu do bạn nhập; PUSO không gợi ý mức "đúng". */
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Controls'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import { WORKOUTS, fmtMinutes, isLogPillar, pillarOf } from '../shared'

const posInt = (v: string, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= max

function ConsentGate({ onDone }: { onDone: () => void }) {
  const grant = useAct(services.lifestyle.grantConsent, { success: 'Đã ghi nhận đồng ý' })
  return (
    <Card className="flex flex-col gap-3" data-testid="lifestyle-consent">
      <h2 className="font-title text-title-md">Ghi nhận lối sống của bạn</h2>
      <p className="font-body text-body-md text-secondary-text text-pretty">PUSO sẽ lưu những gì bạn tự nhập (bước, phút vận động, giờ ngủ). Chỉ bạn xem được, trừ khi bạn cấp quyền “Lối sống tự khai” cho người thân. Bạn có thể xóa từng ghi nhận và rút lại đồng ý bất cứ lúc nào. PUSO không đọc tin nhắn, danh bạ hay vị trí của bạn.</p>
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
      <div role="radiogroup" aria-label="Loại vận động" className="flex flex-wrap gap-2">{WORKOUTS.map((w) => <button key={w.id} type="button" role="radio" aria-checked={type === w.id} onClick={() => setType(type === w.id ? null : w.id)} className={cn('min-h-[48px] rounded-full border px-4 font-label text-label-lg', type === w.id ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{w.label}</button>)}</div>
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

export default function LifestyleLog() {
  const { pillar } = useParams(); const [granted, setGranted] = useState(false)
  const consent = useSvc(['lifestyle', 'consent'], () => services.lifestyle.consentGranted())
  if (!isLogPillar(pillar)) return <><SubHeader title="Ghi nhận" back="/lifestyle" /><main className="px-page-margin"><EmptyState icon="construction" title="Chưa khả dụng" body="Trụ cột này chưa có ghi nhận ở phiên bản hiện tại." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  const p = pillarOf(pillar)
  return (
    <>
      <SubHeader title={`Ghi nhận ${p.label.toLowerCase()}`} back={`/lifestyle/${pillar}`} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={consent}>{(ok) => ok || granted ? (pillar === 'activity' ? <ActivityForm /> : <SleepForm />) : <ConsentGate onDone={() => setGranted(true)} />}</QueryBoundary>
        <p className="font-label text-label-md text-secondary-text text-pretty">Số liệu do bạn nhập và được gắn nhãn “Tự khai”. PUSO không đề xuất mức phù hợp; hãy hỏi bác sĩ nếu bạn cần định hướng.</p>
      </main>
    </>
  )
}
