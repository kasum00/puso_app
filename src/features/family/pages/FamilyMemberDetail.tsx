import { Link, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { AIInsightCard } from '@/components/health/HealthCards'
import { PermissionDenied } from '@/components/access/PermissionDenied'
import { Avatar } from '@/components/ui/Avatar'
import { LinkButton } from '@/components/ui/Button'
import { Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary, ErrorState, SkeletonList } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { useAccess } from '@/hooks/useAccess'
import { apiMode, services } from '@/services'
import { fmtSync } from '@/utils/format'
import type { MemberId } from '@/types/domain'

/** Chỉ gọi service khi đã biết có quyền: tránh tải dữ liệu không được phép (service cũng tự chặn). */
function Vitals({ id }: { id: MemberId }) {
  const v = useSvc(['latest', id], () => services.health.getLatest(id))
  return (
    <QueryBoundary q={v} skeleton={<div className="skeleton h-40" />}>{(d) => (
      <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
        {[{ k: 'Huyết áp', val: d.have && !d.have.bp ? '—' : `${d.sys}/${d.dia}`, unit: d.have && !d.have.bp ? '' : 'mmHg', note: apiMode === 'http' ? (d.have?.bp ? '' : 'Chưa có số đo') : d.sys >= 130 || d.dia >= 85 ? 'Cao hơn nền' : 'Ổn định', warn: apiMode !== 'http' && (d.sys >= 130 || d.dia >= 85), src: d.bpSource === 'manual' ? 'Người dùng nhập' : undefined },
          { k: 'Nhịp tim', val: d.have && !d.have.hr ? '—' : String(d.hr), unit: d.have && !d.have.hr ? '' : 'bpm', note: apiMode === 'http' ? (d.have?.hr ? '' : 'Chưa có số đo') : d.hr > 120 || d.hr < 45 ? 'Ngoài khoảng thường gặp' : 'Trong khoảng thường gặp', warn: apiMode !== 'http' && (d.hr > 120 || d.hr < 45), src: d.sources?.heartRate ? 'Người dùng nhập' : undefined },
          { k: 'SpO₂', val: d.have && !d.have.spo2 ? '—' : `${d.spo2}`, unit: d.have && !d.have.spo2 ? '' : '%', note: apiMode === 'http' ? (d.have?.spo2 ? '' : 'Chưa có số đo') : d.spo2 < 92 ? 'Thấp hơn thường gặp' : 'Trong khoảng thường gặp', warn: apiMode !== 'http' && d.spo2 < 92, src: d.sources?.spo2 ? 'Người dùng nhập' : undefined }].map((r) => (
          <div key={r.k} className="p-4 grid grid-cols-[1fr_auto] items-center gap-x-3 min-h-[64px]">
            <span className="font-label text-label-lg text-secondary-text">{r.k}{r.src && <span className="block font-label text-label-sm">{r.src}</span>}</span>
            <span className="text-right"><span className="font-metric text-title-lg tabular-nums">{r.val}</span> <span className="font-label text-label-sm text-secondary-text">{r.unit}</span>
              <span className={r.warn ? 'block font-label text-label-sm text-on-attention-surface' : 'block font-label text-label-sm text-on-stable-surface'}>{r.note}</span></span>
          </div>))}
      </div>)}</QueryBoundary>
  )
}
function Insight({ id }: { id: MemberId }) {
  const i = useSvc(['insight', id], () => services.ai.getInsight(id))
  return <QueryBoundary q={i} skeleton={<div className="skeleton h-32" />}>{(x) => <AIInsightCard body={x.body} advice={x.advice} cta={<Link to="/health/risk" className="font-label text-label-lg text-primary-dark inline-flex items-center gap-1 min-h-[48px]">Xem đánh giá nguy cơ<Icon name="arrow_forward" className="text-[1.25rem]" /></Link>} />}</QueryBoundary>
}
function OpenAlert({ id }: { id: MemberId }) {
  const alerts = useSvc(['alerts'], () => services.alert.list())
  const a = alerts.data?.find((x) => x.memberId === id && x.state !== 'resolved')
  if (!a) return <p className="p-4 font-body text-body-md text-secondary-text">Không có cảnh báo chưa xử lý.</p>
  return <Link to={`/alerts/${a.id}`} className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="notifications_active" className="text-on-attention-surface" /><div className="flex-1 min-w-0"><p className="font-title text-title-md">{a.title}</p><p className="font-label text-label-sm text-secondary-text tabular-nums">{a.timeLabel}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>
}
function Meds({ id }: { id: MemberId }) {
  const logs = useSvc(['medlogs', id], () => services.medication.logs(id))
  const today = (logs.data ?? []).filter((l) => l.dateLabel.startsWith('Hôm nay')); const taken = today.filter((l) => l.status === 'taken').length
  return <Link to="/medications" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="medication" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-label text-label-sm text-secondary-text">Lịch uống thuốc hôm nay</p><p className="font-title text-title-md tabular-nums">{logs.isLoading ? '…' : today.length ? `Đã uống ${taken}/${today.length} liều` : 'Không có lịch hôm nay'}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>
}
function NextAppointment({ id }: { id: MemberId }) {
  const apts = useSvc(['appointments'], () => services.appointment.list())
  const apt = apts.data?.filter((a) => a.patientId === id && (a.status === 'upcoming' || a.status === 'pending')).sort((x, y) => x.dateISO.localeCompare(y.dateISO))[0]
  return apt ? <Link to="/appointments" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="calendar_month" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-title text-title-md">{apt.reason}</p><p className="font-label text-label-sm text-primary-dark tabular-nums">{apt.dateLabel.replace('/2026', '')} • {apt.time}</p></div></Link>
    : <p className="p-4 font-body text-body-md text-secondary-text">Chưa có lịch hẹn.</p>
}
const Locked = ({ text }: { text: string }) => <p className="p-4 font-label text-label-md text-on-missing-surface flex gap-2"><Icon name="lock" className="text-[1.125rem]" />{text}</p>

export default function FamilyMemberDetail() {
  const { memberId = 'father' } = useParams()
  const m = useSvc(['member', memberId], () => services.family.getMember(memberId))
  const acc = useAccess(memberId); const can = acc.can
  if (memberId === 'self') return <div className="px-page-margin pt-6"><ErrorState message="Đây là hồ sơ của bạn. Hãy mở tab Sức khỏe." /></div>
  return (
    <>
      <SubHeader title="Hồ sơ người thân" back="/family" right={<Link to={`/family/${memberId}/permissions`} aria-label="Quyền chia sẻ" className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full bg-card-surface border border-border-subtle"><Icon name="tune" className="text-[1.375rem]" /></Link>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={m}>{(mem) => acc.loading ? <SkeletonList /> : (
          <>
            <div className="flex items-center gap-4"><Avatar name={mem.fullName} src={mem.avatarUrl} size={64} />
              <div className="flex-1 min-w-0"><h2 className="font-title text-title-lg">{mem.relationLabel} — {mem.fullName}</h2>
                <p className="font-label text-label-md text-secondary-text tabular-nums">{mem.age} tuổi{can('device') ? ` • PUSO Watch • ${fmtSync(mem.lastSyncMin)}` : ''}</p></div></div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusPill status={mem.status} label={mem.status === 'attention' ? 'Cần theo dõi huyết áp' : mem.statusLabel} />
              {mem.phone ? <a href={`tel:${mem.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-md bg-primary-deep-teal text-white font-label text-label-lg"><Icon name="call" className="text-[1.25rem]" />Gọi điện</a>
                : <span className="font-label text-label-md text-on-missing-surface inline-flex items-center gap-1"><Icon name="lock" className="text-[1rem]" />Không chia sẻ số điện thoại</span>}
            </div>
            <Section title="Chỉ số được chia sẻ">{can('vitals') ? <Vitals id={memberId} /> : <PermissionDenied memberId={memberId} scope="vitals" compact />}</Section>
            {can('insights') && <Insight id={memberId} />}
            <Section title="Cảnh báo"><div className="bg-card-surface border border-border-subtle rounded-xl">{can('alerts') ? <OpenAlert id={memberId} /> : <Locked text="Cảnh báo không được chia sẻ." />}</div></Section>
            <Section title="Chăm sóc & Lịch hẹn">
              <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                {can('meds') ? <Meds id={memberId} /> : <Locked text="Thuốc và lịch uống không được chia sẻ." />}
                {can('appointments') ? <NextAppointment id={memberId} /> : <Locked text="Lịch hẹn không được chia sẻ." />}
                {can('summary') && <Link to="/family/tasks" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="task_alt" className="text-primary-deep-teal" /><p className="flex-1 font-title text-title-md">Việc chăm sóc gia đình</p><Icon name="chevron_right" className="text-secondary-text" /></Link>}
              </div></Section>
            {(can('lifestyle') || can('lifestyle_sensitive')) && <LinkButton to={`/lifestyle/report?member=${memberId}`} variant="outline" icon="summarize" full>Báo cáo lối sống do {mem.relationLabel} tự khai</LinkButton>}
            {can('sos') && <LinkButton to={`/emergency/medical-card?member=${memberId}`} variant="outline" icon="medical_information" full>Thẻ y tế khẩn cấp của {mem.relationLabel}</LinkButton>}
            <p className="font-label text-label-sm text-secondary-text">Chỉ hiển thị dữ liệu được {mem.relationLabel} cho phép chia sẻ. Bạn không thấy toàn bộ dữ liệu y tế gốc của người thân.</p>
          </>)}</QueryBoundary>
      </main>
    </>
  )
}
