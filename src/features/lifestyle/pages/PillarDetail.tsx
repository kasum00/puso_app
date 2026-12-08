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
import { fmtDate, fmtDateTime, fmtMinutes, isLogPillar, isPillar, pillarOf, workoutLabel } from '../shared'

const Stat = ({ label, value }: { label: string; value: string }) => <div className="flex flex-col"><dt className="font-label text-label-md text-secondary-text">{label}</dt><dd className="font-metric text-metric-md tabular-nums">{value}</dd></div>

function Summary({ pillar, s }: { pillar: 'activity' | 'sleep'; s: LifestyleSummaryInfo }) {
  if (s.status === 'no_data') return <EmptyState icon="edit_note" title="Chưa có ghi nhận" body={`Chưa có ghi nhận nào trong ${s.days} ngày qua. Hãy ghi nhận khi bạn muốn — không bắt buộc.`} />
  const n = (v: number | null, u: string) => (v === null ? '—' : `${v.toLocaleString('vi-VN')} ${u}`.trim())
  return (
    <Card data-testid="lifestyle-summary">
      <dl className="grid grid-cols-2 gap-4">
        <Stat label="Số ngày có ghi nhận" value={`${s.daysWithData}/${s.days}`} />
        {pillar === 'activity' && s.activity && <><Stat label="Tổng số bước" value={n(s.activity.totalSteps, '')} /><Stat label="Tổng phút vận động" value={n(s.activity.totalActiveMinutes, 'phút')} /><Stat label="Số lần ghi" value={String(s.activity.workouts)} /></>}
        {pillar === 'sleep' && s.sleep && <><Stat label="Số đêm có ghi" value={String(s.sleep.nights)} /><Stat label="Trung bình mỗi đêm" value={s.sleep.averageSleepMinutes === null ? '—' : fmtMinutes(s.sleep.averageSleepMinutes)} />
          <Stat label="Lần thức giấc (TB)" value={s.sleep.averageAwakenings === null ? '—' : String(s.sleep.averageAwakenings).replace('.', ',')} /></>}
      </dl>
      <p className="font-label text-label-sm text-secondary-text pt-3">Tính từ {fmtDate(s.from)} đến {fmtDate(s.to)}, chỉ từ những gì bạn đã ghi. Không có điểm số hay so sánh.</p>
    </Card>
  )
}

function EntryRow({ e, onDelete, busy }: { e: LifestyleEntryInfo; onDelete: () => void; busy: boolean }) {
  const parts = e.pillar === 'activity'
    ? [e.steps !== null ? `${e.steps.toLocaleString('vi-VN')} bước` : '', e.activeMinutes !== null ? `${e.activeMinutes} phút` : '', workoutLabel(e.workoutType)].filter(Boolean)
    : [e.sleepMinutes !== null ? fmtMinutes(e.sleepMinutes) : '', e.awakenings !== null ? `${e.awakenings} lần thức giấc` : ''].filter(Boolean)
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="lifestyle-entry">
      <div className="min-w-0"><p className="font-body text-body-lg text-dark-ink text-pretty">{parts.join(' • ')}</p><p className="font-label text-label-sm text-secondary-text">{e.pillar === 'sleep' && e.wakeTime ? `Dậy ${fmtDateTime(e.wakeTime)}` : fmtDateTime(e.occurredAt)} • Tự khai{e.note ? ` • ${e.note}` : ''}</p></div>
      <Button variant="outline" disabled={busy} aria-label="Xóa ghi nhận này" onClick={onDelete}>Xóa</Button>
    </li>
  )
}

export default function PillarDetail() {
  const { pillar } = useParams()
  const [days, setDays] = useState<7 | 14 | 28>(7)
  const del = useAct(services.lifestyle.deleteEntry, { success: 'Đã xóa ghi nhận' })
  const ok = isPillar(pillar) && isLogPillar(pillar)
  const summary = useSvc(['lifestyle', 'summary', 'self', pillar, days], () => services.lifestyle.summary('self', pillar as 'activity' | 'sleep', days), { enabled: ok })
  const entries = useSvc(['lifestyle', 'entries', 'self', pillar], () => services.lifestyle.listEntries('self', pillar as 'activity' | 'sleep'), { enabled: ok })
  if (!isPillar(pillar)) return <><SubHeader title="Lối sống" back="/lifestyle" /><main className="px-page-margin"><EmptyState icon="link_off" title="Không có trụ cột này" body="Đường dẫn không đúng." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  const p = pillarOf(pillar)
  if (!isLogPillar(pillar)) return <><SubHeader title={p.label} back="/lifestyle" /><main className="px-page-margin"><EmptyState icon={p.icon} title="Chưa khả dụng" body="Trụ cột này sẽ có ở phiên bản sau. PUSO không hiển thị số liệu hay nhận định khi chưa có." action={<LinkButton to="/lifestyle" variant="soft">Về Lối sống</LinkButton>} /></main></>
  return (
    <>
      <SubHeader title={p.label} back="/lifestyle" right={<LinkButton to={`/lifestyle/${pillar}/log`} icon="add" variant="ghost">Ghi nhận</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <NoticeBanner tone="missing" icon="edit_note" title="Do bạn tự ghi" body="Chưa có số liệu từ đồng hồ. Biểu đồ theo thời gian nằm ở mục Sức khỏe." to={pillar === 'sleep' ? '/health/vitals/sleep' : '/health/vitals/activity'} cta="Xem biểu đồ" />
        <div role="radiogroup" aria-label="Khoảng thời gian" className="flex gap-2">
          {([7, 14, 28] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)} className={cn('min-h-[48px] flex-1 rounded-full border font-label text-label-lg', days === d ? 'bg-primary-deep-teal text-white border-transparent' : 'bg-card-surface border-border-subtle')}>{d} ngày</button>)}
        </div>
        <QueryBoundary q={summary}>{(s) => <Summary pillar={pillar} s={s} />}</QueryBoundary>
        <Section title="Các lần ghi gần đây">
          <QueryBoundary q={entries}>{(xs) => xs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Chưa có lần ghi nào.</p> : <Card><ul className="divide-y divide-border-subtle">{xs.map((e) => <EntryRow key={e.id} e={e} busy={del.pending} onDelete={() => void del.run(e.id)} />)}</ul></Card>}</QueryBoundary>
        </Section>
        <Link to={`/lifestyle/${pillar}/log`} className="inline-flex items-center justify-center min-h-[48px] rounded-md bg-primary-deep-teal text-white font-label text-label-lg">Ghi nhận {p.label.toLowerCase()}</Link>
      </main>
    </>
  )
}
