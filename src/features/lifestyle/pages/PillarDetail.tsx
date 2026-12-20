/** L2 — Chi tiết một trụ cột: tổng hợp tất định (đếm/tổng/trung bình) từ những gì người dùng đã ghi, và danh sách ghi nhận. Không điểm, không ngưỡng. */
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { EmptyState, NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { LifestyleEntryInfo, LifestyleSummaryInfo } from '@/types/domain'
import { cn } from '@/utils/format'
import { GoalsSection } from '../GoalsSection'
import { HABITS, SUBSTANCES, socialTypeLabel, socialWithLabel, fmtDate, isSensitive, relaxLabel, substanceLabel, triggerLabel, fmtDateTime, fmtMinutes, groupLabel, isLogPillar, isPillar, mealTypeLabel, pillarOf, portionLabel, workoutLabel, type LogPillar } from '../shared'

const Stat = ({ label, value }: { label: string; value: string }) => <div className="flex flex-col"><dt className="font-label text-label-md text-secondary-text">{label}</dt><dd className="font-metric text-metric-md tabular-nums">{value}</dd></div>

function Summary({ pillar, s }: { pillar: LogPillar; s: LifestyleSummaryInfo }) {
  if (s.status === 'no_data') return <EmptyState icon="edit_note" title="Chưa có ghi nhận" body={`Chưa có ghi nhận nào trong ${s.days} ngày qua. Hãy ghi nhận khi bạn muốn — không bắt buộc.`} />
  const n = (v: number | null, u: string) => (v === null ? '—' : `${v.toLocaleString('vi-VN')} ${u}`.trim())
  return (
    <Card data-testid="lifestyle-summary">
      <dl className="grid grid-cols-2 gap-4">
        <Stat label="Số ngày có ghi nhận" value={`${s.daysWithData}/${s.days}`} />
        {pillar === 'nutrition' && s.nutrition && <><Stat label="Số bữa đã ghi" value={String(s.nutrition.mealsLogged)} /><Stat label="Số ngày có ghi bữa ăn" value={`${s.nutrition.daysWithMeals}/${s.days}`} />
          {Object.entries(s.nutrition.byMealType).map(([k, n]) => <Stat key={k} label={mealTypeLabel(k)} value={String(n)} />)}
          {Object.entries(s.nutrition.mealsWithGroup).map(([k, n]) => <Stat key={k} label={`Bữa có: ${groupLabel(k)}`} value={String(n)} />)}</>}
        {pillar === 'stress' && s.stress && <>
          <Stat label="Số lần ghi căng thẳng/tâm trạng" value={String(s.stress.checkins)} />
          <Stat label="Mức căng thẳng (TB, thang 1–5)" value={s.stress.stressLevel.average === null ? 'chưa khai' : `${String(s.stress.stressLevel.average).replace('.', ',')} (${s.stress.stressLevel.reports} lần khai)`} />
          <Stat label="Tâm trạng (TB, thang 1–5)" value={s.stress.mood.average === null ? 'chưa khai' : `${String(s.stress.mood.average).replace('.', ',')} (${s.stress.mood.reports} lần khai)`} />
          {Object.entries(s.stress.triggerCounts).map(([k, n]) => <Stat key={k} label={`Điều bạn chọn: ${triggerLabel(k)}`} value={String(n)} />)}
          <Stat label="Số lần thư giãn" value={String(s.stress.relaxation.sessions)} />
          <Stat label="Tổng phút thư giãn đã khai" value={s.stress.relaxation.totalMinutes === null ? 'chưa khai' : `${s.stress.relaxation.totalMinutes} phút`} />
          {Object.entries(s.stress.relaxation.byType).map(([k, n]) => <Stat key={k} label={relaxLabel(k)} value={String(n)} />)}</>}
        {pillar === 'social' && s.social && <>
          <Stat label="Số lần liên lạc đã ghi" value={String(s.social.contacts)} /><Stat label="Số ngày có ghi" value={`${s.social.daysWithContact}/${s.days}`} />
          {Object.entries(s.social.byType).map(([k, n]) => <Stat key={k} label={socialTypeLabel(k)} value={String(n)} />)}
          {Object.entries(s.social.byWith).map(([k, n]) => <Stat key={k} label={`Với: ${socialWithLabel(k)}`} value={String(n)} />)}
          <Stat label="Tổng phút đã khai" value={s.social.totalMinutes === null ? 'chưa khai' : `${s.social.totalMinutes} phút`} />
          <Stat label="Cảm nhận được hỗ trợ (TB, thang 1–5)" value={s.social.support.average === null ? 'chưa khai' : `${String(s.social.support.average).replace('.', ',')} (${s.social.support.reports} lần khai)`} /></>}
        {pillar === 'activity' && s.activity && <><Stat label="Tổng số bước" value={n(s.activity.totalSteps, '')} /><Stat label="Tổng phút vận động" value={n(s.activity.totalActiveMinutes, 'phút')} /><Stat label="Số lần ghi" value={String(s.activity.workouts)} /></>}
        {pillar === 'sleep' && s.sleep && <><Stat label="Số đêm có ghi" value={String(s.sleep.nights)} /><Stat label="Trung bình mỗi đêm" value={s.sleep.averageSleepMinutes === null ? '—' : fmtMinutes(s.sleep.averageSleepMinutes)} />
          <Stat label="Lần thức giấc (TB)" value={s.sleep.averageAwakenings === null ? '—' : String(s.sleep.averageAwakenings).replace('.', ',')} /></>}
      </dl>
      {pillar === 'substances' && s.substances && (
        <div className="pt-3" data-testid="substance-summary">
          <ul className="font-body text-body-md">{SUBSTANCES.map((h) => { const x = s.substances?.bySubstance[h.id]; return <li key={h.id}>{h.label}: {x ? `${x.total} (bạn tự nhập) trong ${x.daysReported} ngày có khai${x.daysNone ? `, ${x.daysNone} ngày khai 0` : ''}` : 'chưa khai'}</li> })}</ul>
        </div>)}
      {pillar === 'nutrition' && s.nutrition && (
        <div className="pt-3" data-testid="habit-summary">
          <h2 className="font-title text-title-sm">Thói quen trong ngày</h2>
          <ul className="font-body text-body-md">{HABITS.map((h) => { const x = s.nutrition?.habits[h.id]; return <li key={h.id}>{h.label}: {x ? `${x.total} lần trong ${x.daysReported} ngày có khai${x.daysNone ? ` (${x.daysNone} ngày khai 0)` : ''}` : 'chưa khai'}</li> })}</ul>
        </div>)}
      <p className="font-label text-label-sm text-secondary-text pt-3">Tính từ {fmtDate(s.from)} đến {fmtDate(s.to)}, chỉ từ những gì bạn đã ghi. Không có điểm số hay so sánh.</p>
    </Card>
  )
}

function EntryRow({ e, onDelete, busy }: { e: LifestyleEntryInfo; onDelete: () => void; busy: boolean }) {
  const meal = e.kind === 'meal'; const habit = e.kind === 'diet_habit'
  const stressKinds = e.kind === 'stress_checkin' || e.kind === 'relaxation' || e.kind === 'substance_log' || e.kind === 'social_contact'
  const parts = e.kind === 'stress_checkin' ? [e.stressLevel != null ? `Căng thẳng ${e.stressLevel}/5` : '', e.mood != null ? `Tâm trạng ${e.mood}/5` : '', (e.triggers ?? []).map(triggerLabel).join(', ')].filter(Boolean)
    : e.kind === 'relaxation' ? [relaxLabel(e.relaxationType), e.relaxationMinutes != null ? `${e.relaxationMinutes} phút` : ''].filter(Boolean)
    : e.kind === 'social_contact' ? [socialTypeLabel(e.socialType), socialWithLabel(e.socialWith) ? `Với ${socialWithLabel(e.socialWith)}` : '', e.socialMinutes != null ? `${e.socialMinutes} phút` : '', e.supportLevel != null ? `Hỗ trợ ${e.supportLevel}/5` : ''].filter(Boolean)
    : e.kind === 'substance_log' ? [substanceLabel(e.substance), e.substanceCount != null ? `${e.substanceCount} (bạn tự nhập)` : ''].filter(Boolean)
    : meal ? [mealTypeLabel(e.mealType), e.description ?? '', (e.foodGroups ?? []).map(groupLabel).join(', '), portionLabel(e.portion)].filter(Boolean)
    : habit ? HABITS.filter((h) => typeof e[h.id] === 'number').map((h) => `${h.label}: ${e[h.id]}`)
    : e.pillar === 'activity'
    ? [e.steps !== null ? `${e.steps.toLocaleString('vi-VN')} bước` : '', e.activeMinutes !== null ? `${e.activeMinutes} phút` : '', workoutLabel(e.workoutType)].filter(Boolean)
    : [e.sleepMinutes !== null ? fmtMinutes(e.sleepMinutes) : '', e.awakenings !== null ? `${e.awakenings} lần thức giấc` : ''].filter(Boolean)
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="lifestyle-entry">
      <div className="min-w-0"><p className="font-body text-body-lg text-dark-ink text-pretty">{parts.join(' • ')}</p><p className="font-label text-label-sm text-secondary-text">{e.pillar === 'sleep' && e.wakeTime ? `Dậy ${fmtDateTime(e.wakeTime)}` : habit || e.kind === 'substance_log' ? `Ngày ${fmtDate(e.localDate)}` : fmtDateTime(e.occurredAt)} • Tự khai{e.note ? ` • ${e.note}` : ''}</p></div>
      <div className="flex gap-2">{stressKinds || e.pillar === 'nutrition' ? <Link to={`/lifestyle/${e.pillar}/log?edit=${e.id}`} aria-label="Sửa ghi nhận này" className="inline-flex items-center justify-center min-h-[48px] rounded-md border border-border-subtle px-4 font-label text-label-lg">Sửa</Link> : null}<Button variant="outline" disabled={busy} aria-label="Xóa ghi nhận này" onClick={onDelete}>Xóa</Button></div>
    </li>
  )
}

export default function PillarDetail() {
  const { pillar } = useParams()
  const [days, setDays] = useState<7 | 14 | 28>(7)
  const del = useAct(services.lifestyle.deleteEntry, { success: 'Đã xóa ghi nhận' })
  const ok = isPillar(pillar) && isLogPillar(pillar)
  const summary = useSvc(['lifestyle', 'summary', 'self', pillar, days], () => services.lifestyle.summary('self', pillar as LogPillar, days), { enabled: ok })
  const entries = useSvc(['lifestyle', 'entries', 'self', pillar], () => services.lifestyle.listEntries('self', pillar as LogPillar), { enabled: ok })
  if (!isPillar(pillar)) return <><SubHeader title="Lối sống" back="/lifestyle" /><main className="px-page-margin"><EmptyState icon="link_off" title="Không có trụ cột này" body="Đường dẫn không đúng." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  const p = pillarOf(pillar)
  if (!isLogPillar(pillar)) return <><SubHeader title={p.label} back="/lifestyle" /><main className="px-page-margin"><EmptyState icon={p.icon} title="Chưa khả dụng" body="Trụ cột này sẽ có ở phiên bản sau. PUSO không hiển thị số liệu hay nhận định khi chưa có." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  return (
    <>
      <SubHeader title={p.label} back="/lifestyle" right={<LinkButton to={`/lifestyle/${pillar}/log`} icon="add" variant="ghost">Ghi nhận</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        {isSensitive(pillar) ? <NoticeBanner tone="missing" icon="lock" title="Riêng tư — do bạn tự ghi" body="Chỉ bạn xem được. Người thân chỉ xem nếu bạn cấp riêng quyền “Lối sống nhạy cảm”. PUSO không đánh giá, chẩn đoán hay suy luận từ dữ liệu này (kể cả không suy ra cô đơn từ việc bạn không ghi)." />
          : <NoticeBanner tone="missing" icon="edit_note" title="Do bạn tự ghi" body="Chưa có số liệu từ đồng hồ." {...(pillar === 'sleep' || pillar === 'activity' ? { to: pillar === 'sleep' ? '/health/vitals/sleep' : '/health/vitals/activity', cta: 'Xem biểu đồ' } : {})} />}
        <div role="radiogroup" aria-label="Khoảng thời gian" className="flex gap-2">
          {([7, 14, 28] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)} className={cn('min-h-[48px] flex-1 rounded-full border font-label text-label-lg', days === d ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{d} ngày</button>)}
        </div>
        <QueryBoundary q={summary}>{(s) => <Summary pillar={pillar} s={s} />}</QueryBoundary>
        <Section title="Các lần ghi gần đây">
          <QueryBoundary q={entries}>{(xs) => xs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Chưa có lần ghi nào.</p> : <Card><ul className="divide-y divide-border-subtle">{xs.map((e) => <EntryRow key={e.id} e={e} busy={del.pending} onDelete={() => void del.run(e.id)} />)}</ul></Card>}</QueryBoundary>
        </Section>
        <GoalsSection pillar={pillar} />
        <Link to={`/lifestyle/${pillar}/log`} className="inline-flex items-center justify-center min-h-[48px] rounded-md bg-primary-deep-teal text-white font-label text-label-lg">Ghi nhận {p.label.toLowerCase()}</Link>
      </main>
    </>
  )
}
