import { Link, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { AIInsightCard } from '@/components/health/HealthCards'
import { Avatar } from '@/components/ui/Avatar'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary, ErrorState } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { fmtSync } from '@/utils/format'

export default function FamilyMemberDetail() {
  const { memberId = 'father' } = useParams()
  const m = useSvc(['member', memberId], () => services.family.getMember(memberId)); const v = useSvc(['latest', memberId], () => services.health.getLatest(memberId))
  const perm = useSvc(['perm', memberId], () => services.family.getPermissions(memberId)); const tasks = useSvc(['tasks'], () => services.family.listTasks())
  const apts = useSvc(['appointments'], () => services.appointment.list()); const p = useSvc(['profile', memberId], () => services.user.getProfile(memberId))
  const alerts = useSvc(['alerts'], () => services.alert.list())
  const can = (id: string) => perm.data?.scopes.find((s) => s.id === id)?.granted ?? false
  if (memberId === 'self') return <ErrorState message="Đây là hồ sơ của bạn. Hãy mở tab Sức khỏe." />
  const alert = alerts.data?.find((a) => a.memberId === memberId && a.state !== 'resolved')
  const apt = apts.data?.find((a) => a.patientId === memberId && (a.status === 'upcoming' || a.status === 'pending'))
  const task = tasks.data?.find((t) => t.memberId === memberId && t.done)
  return (
    <>
      <SubHeader title="Hồ sơ người thân" back="/family" right={<Link to={`/family/${memberId}/permissions`} aria-label="Quyền chia sẻ" className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full bg-card-surface border border-border-subtle"><Icon name="tune" className="text-[22px]" /></Link>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={m}>{(mem) => (
          <>
            <div className="flex items-center gap-4"><Avatar name={mem.fullName} src={mem.avatarUrl} size={64} />
              <div className="flex-1 min-w-0"><h2 className="font-title text-title-lg">{mem.relationLabel} — {mem.fullName}</h2><p className="font-label text-label-md text-secondary-text tabular-nums">{mem.age} tuổi • PUSO Watch • {fmtSync(mem.lastSyncMin)}</p></div></div>
            <div className="flex items-center justify-between gap-2"><StatusPill status={mem.status} label={mem.status === 'attention' ? 'Cần theo dõi huyết áp' : mem.statusLabel} />
              <a href={`tel:${(mem.phone ?? '').replace(/\s/g, '')}`} className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-md bg-primary-deep-teal text-white font-label text-label-lg"><Icon name="call" className="text-[20px]" />Gọi điện</a></div>
            <Section title="Chỉ số được chia sẻ">
              {!can('vitals') ? <Card tone="missing" className="flex gap-3" role="status"><Icon name="lock_person" /><p className="font-body text-body-md">{mem.relationLabel} chưa chia sẻ chỉ số sinh tồn với bạn. Hãy hỏi {mem.relationLabel} bật quyền trong mục Quyền chia sẻ.</p></Card> : (
                <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                  {v.data && p.data && [
                    { k: 'Huyết áp', val: `${v.data.sys}/${v.data.dia}`, note: v.data.sys >= 130 ? 'Cao nhẹ' : 'Ổn định', warn: v.data.sys >= 130 },
                    { k: 'Nhịp tim', val: String(v.data.hr), note: 'Ổn định', warn: false }, { k: 'SpO₂', val: `${v.data.spo2}%`, note: 'Ổn định', warn: false }].map((r) => (
                    <div key={r.k} className="p-4 flex items-center justify-between min-h-[64px]"><span className="font-label text-label-lg text-secondary-text">{r.k}</span><span className="font-metric text-title-lg tabular-nums">{r.val}</span><span className={r.warn ? 'font-label text-label-sm text-on-attention-surface' : 'font-label text-label-sm text-on-stable-surface'}>{r.note}</span></div>))}</div>)}
            </Section>
            {can('vitals') && alert && <AIInsightCard body={`${alert.title}. ${alert.detail}`} advice="Bạn có thể gọi nhắc đo lại sau khi nghỉ ngơi." cta={<Link to={`/alerts/${alert.id}`} className="font-label text-label-lg text-primary-dark inline-flex items-center gap-1 min-h-[48px]">Xem chi tiết cảnh báo<Icon name="arrow_forward" className="text-[20px]" /></Link>} />}
            <Section title="Chăm sóc & Lịch hẹn">
              <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                <Link to="/family/tasks" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="medication" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-label text-label-sm text-secondary-text">Việc chăm sóc</p><p className="font-title text-title-md">{task ? 'Thuốc huyết áp sáng' : 'Xem việc chăm sóc'}</p>{task && <p className="font-label text-label-sm text-on-stable-surface">Đã xác nhận lúc 07:30</p>}</div>{task && <Icon name="check_circle" filled className="text-stable" />}</Link>
                {can('meds') ? (apt ? <Link to="/appointments" className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name="calendar_month" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-title text-title-md">Khám Tim mạch • BV ĐH Y Dược</p><p className="font-label text-label-sm text-primary-dark tabular-nums">{apt.dateLabel.replace('/2026', '')} • {apt.time}</p></div></Link> : <p className="p-4 font-body text-body-md text-secondary-text">Chưa có lịch hẹn.</p>) : <p className="p-4 font-label text-label-md text-on-missing-surface flex gap-2"><Icon name="lock" className="text-[18px]" />Lịch hẹn không được chia sẻ.</p>}
              </div></Section>
            <p className="font-label text-label-sm text-secondary-text">Chỉ hiển thị các chỉ số được {mem.relationLabel} cho phép chia sẻ.</p>
          </>)}</QueryBoundary>
      </main>
    </>
  )
}
