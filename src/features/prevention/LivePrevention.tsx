/** Màn 16–17b ở chế độ máy chủ: chỉ dữ liệu thật từ API, không văn bản/số liệu minh họa. Chương trình rỗng cho tới khi có nội dung được duyệt lâm sàng. */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Input } from '@/components/ui/Controls'
import { EmptyState, QueryBoundary, NoticeBanner } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { GoalInfo } from '@/types/domain'

const pct = (p: number) => Math.round(Math.min(1, Math.max(0, p)) * 100)
const Bar = ({ p, label }: { p: number; label: string }) => <div role="progressbar" aria-valuenow={pct(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-3 rounded-full bg-soft-mint overflow-hidden"><div className="h-full bg-primary-deep-teal" style={{ width: `${pct(p)}%` }} /></div>
const periodText = (g: GoalInfo) => `${g.target} ${g.unit} / ${g.period === 'day' ? 'ngày' : 'tuần'}`

function GoalCard({ g, onChanged }: { g: GoalInfo; onChanged: () => void }) {
  const [v, setV] = useState(''); const checkIn = useAct(services.program.checkIn); const status = useAct(services.program.setGoalStatus)
  return (
    <Card className="flex flex-col gap-2" data-testid="goal-card">
      <h3 className="font-title text-title-md">{g.title}</h3><p className="font-label text-label-md text-secondary-text">Mục tiêu: {periodText(g)} • {g.status === 'achieved' ? 'Đã đạt' : g.status === 'archived' ? 'Đã lưu trữ' : 'Đang theo dõi'}</p>
      <Bar p={g.progress} label={`Tiến độ ${g.title}`} /><p className="font-label text-label-sm text-secondary-text">Tiến độ {pct(g.progress)}% (máy chủ tính từ số đo và lượt ghi nhận)</p>
      {g.status === 'active' && <div className="flex gap-2 items-end"><div className="flex-1"><Input label={`Ghi nhận (${g.unit})`} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></div>
        <Button disabled={!v || checkIn.pending} onClick={async () => { if (await checkIn.attempt(g.id, Number(v))) { setV(''); onChanged() } }}>Ghi nhận</Button></div>}
      {g.status === 'active' && <div className="flex gap-2"><Button variant="soft" onClick={async () => { if (await status.attempt(g.id, 'achieved')) onChanged() }}>Đánh dấu đã đạt</Button><Button variant="outline" onClick={async () => { if (await status.attempt(g.id, 'archived')) onChanged() }}>Lưu trữ</Button></div>}
    </Card>
  )
}

export function LivePlan() {
  const qc = useQueryClient(); const q = useSvc(['goals', 'self'], () => services.program.listGoals('self'))
  return (
    <>
      <SubHeader title="Kế hoạch sức khỏe" back="/care" right={<LinkButton to="/plan/goals" variant="soft" icon="add" className="px-3">Thêm</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(gs) => gs.length === 0 ? <EmptyState icon="flag" title="Chưa có mục tiêu" body="Đặt một mục tiêu để theo dõi tiến độ. PUSO không tự gợi ý mức mục tiêu." action={<LinkButton to="/plan/goals" variant="soft">Đặt mục tiêu</LinkButton>} /> : (
          <div className="flex flex-col gap-3">{gs.map((g) => <GoalCard key={g.id} g={g} onChanged={() => void qc.invalidateQueries({ queryKey: ['goals'] })} />)}<LinkButton to="/plan/weekly" variant="outline">Xem tiến độ tuần này</LinkButton></div>)}</QueryBoundary>
      </main>
    </>
  )
}

export function LiveGoalSetup() {
  const nav = useNavigate(); const add = useAct(services.program.createGoal, { success: 'Đã lưu mục tiêu' })
  const [title, setTitle] = useState(''); const [target, setTarget] = useState(''); const [unit, setUnit] = useState(''); const [period, setPeriod] = useState<'day' | 'week'>('day'); const [tried, setTried] = useState(false)
  const bad = !title.trim() || !(Number(target) > 0) || !unit.trim()
  return (
    <>
      <SubHeader title="Thiết lập mục tiêu" back="/plan" />
      <main className="px-page-margin flex flex-col gap-section">
        <Input label="Tên mục tiêu" value={title} onChange={(e) => setTitle(e.target.value)} error={tried && !title.trim() ? 'Vui lòng nhập tên mục tiêu' : undefined} />
        <Input label="Mức mục tiêu" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} error={tried && !(Number(target) > 0) ? 'Nhập một số lớn hơn 0' : undefined} />
        <Input label="Đơn vị (ví dụ: phút, bước, lần)" value={unit} onChange={(e) => setUnit(e.target.value)} error={tried && !unit.trim() ? 'Vui lòng nhập đơn vị' : undefined} />
        <div role="radiogroup" aria-label="Chu kỳ" className="flex gap-2">{(['day', 'week'] as const).map((p) => <button key={p} type="button" role="radio" aria-checked={period === p} onClick={() => setPeriod(p)} className={`min-h-[48px] px-4 rounded-full border font-label text-label-lg ${period === p ? 'bg-soft-mint border-primary-deep-teal' : 'bg-card-surface border-border-subtle'}`}>{p === 'day' ? 'Mỗi ngày' : 'Mỗi tuần'}</button>)}</div>
        <p className="font-label text-label-md text-secondary-text">Mức mục tiêu do bạn đặt; PUSO không đề xuất mức phù hợp. Hãy hỏi bác sĩ nếu bạn cần định hướng.</p>
        <Button full disabled={add.pending} onClick={async () => { setTried(true); if (bad) return; if (await add.attempt({ title: title.trim(), target: Number(target), unit: unit.trim(), period })) nav('/plan') }}>Lưu mục tiêu</Button>
      </main>
    </>
  )
}

export function LiveWeekly() {
  const q = useSvc(['weekly', 'self'], () => services.program.weeklySummary('self'))
  return (
    <>
      <SubHeader title="Tiến độ tuần" subtitle={q.data?.weekStart ? `Tuần bắt đầu ${q.data.weekStart}` : ''} back="/plan" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(w) => w.goals.length === 0 ? <EmptyState icon="insights" title="Chưa có dữ liệu tuần" body="Đặt mục tiêu và ghi nhận để xem tiến độ theo tuần." /> : (
          <ul className="flex flex-col gap-3">{w.goals.map((g) => <li key={g.goalId}><Card className="flex flex-col gap-2"><h3 className="font-title text-title-md">{g.title}</h3><Bar p={g.progress} label={`Tiến độ tuần ${g.title}`} /><p className="font-label text-label-sm text-secondary-text">{pct(g.progress)}% mục tiêu tuần</p></Card></li>)}</ul>)}</QueryBoundary>
      </main>
    </>
  )
}

export function LivePrograms() {
  const q = useSvc(['programs'], () => services.program.listPrograms()); const en = useSvc(['enrollments'], () => services.program.listEnrollments())
  return (
    <>
      <SubHeader title="Chương trình phòng ngừa" back="/care" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(ps) => ps.length === 0 ? <EmptyState icon="shield" title="Chưa có chương trình" body="Chương trình chỉ xuất hiện khi nội dung đã được chuyên môn y khoa duyệt. Hiện chưa có chương trình nào." /> : (
          <ul className="flex flex-col gap-3">{ps.map((p) => { const enrolled = en.data?.some((e) => e.programId === p.id && e.status === 'active'); return (
            <li key={p.id}><Card className="flex flex-col gap-2"><h3 className="font-title text-title-md">{p.title}</h3><p className="font-label text-label-md text-secondary-text">{p.summary} • {p.weeks} tuần</p>
              {!p.approved ? <NoticeBanner tone="missing" icon="pending" title="Nội dung chưa được duyệt" body="Chưa thể tham gia chương trình này." /> : enrolled ? <LinkButton to="/prevention/progress">Xem tiến độ</LinkButton> : <LinkButton to={`/prevention/enroll?program=${p.id}`}>Tham gia</LinkButton>}</Card></li>) })}</ul>)}</QueryBoundary>
      </main>
    </>
  )
}

export function LiveEnroll() {
  const nav = useNavigate(); const [sp] = useSearchParams(); const programId = sp.get('program') ?? ''; const qc = useQueryClient()
  const [ok, setOk] = useState(false); const [tried, setTried] = useState(false); const enroll = useAct(services.program.enrollIn, { success: 'Đã đăng ký chương trình' })
  return (
    <>
      <SubHeader title="Đăng ký chương trình" back="/prevention" />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Đồng thuận"><label className="flex gap-3 items-start font-body text-body-md"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 w-5 h-5" />Tôi đồng ý chia sẻ dữ liệu sức khỏe của mình cho chương trình này trong thời gian tham gia.</label>
          {tried && !ok && <p role="alert" className="font-label text-label-md text-on-urgent-surface">Cần đồng ý để tham gia.</p>}</Section>
        <Button full disabled={enroll.pending || !programId} onClick={async () => { setTried(true); if (!ok) return; if (await enroll.attempt(programId)) { void qc.invalidateQueries({ queryKey: ['enrollments'] }); nav('/prevention/progress') } }}>Hoàn tất đăng ký</Button>
      </main>
    </>
  )
}

export function LiveProgress() {
  const qc = useQueryClient(); const q = useSvc(['enrollments'], () => services.program.listEnrollments()); const set = useAct(services.program.setAction)
  return (
    <>
      <SubHeader title="Tiến độ chương trình" back="/prevention" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(es) => es.length === 0 ? <EmptyState icon="shield" title="Chưa tham gia chương trình" body="Bạn chưa đăng ký chương trình nào." action={<LinkButton to="/prevention" variant="soft">Xem chương trình</LinkButton>} /> : (
          <ul className="flex flex-col gap-3">{es.map((e) => <li key={e.id}><Card className="flex flex-col gap-2"><h3 className="font-title text-title-md">{e.title}</h3><p className="font-label text-label-md text-secondary-text">Tuần {e.currentWeek}</p><Bar p={e.progress} label={`Tiến độ ${e.title}`} />
            <ul>{e.actions.map((a) => <li key={a.id}><button type="button" role="checkbox" aria-checked={a.done} onClick={async () => { if (await set.attempt(e.id, a.id, !a.done)) void qc.invalidateQueries({ queryKey: ['enrollments'] }) }} className="w-full text-left min-h-[48px] flex gap-2 items-center font-body text-body-md">{a.done ? '☑' : '☐'} {a.title}</button></li>)}</ul></Card></li>)}</ul>)}</QueryBoundary>
      </main>
    </>
  )
}
