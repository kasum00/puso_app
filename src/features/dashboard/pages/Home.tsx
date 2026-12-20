import { Link } from 'react-router-dom'
import { NotificationBell, SOSPill } from '@/components/layout/AppHeader'
import { PersonSwitcher, useActiveMember } from '@/components/health/PersonSwitcher'
import { AIInsightCard, CareTaskRow, FamilyMemberRow, VitalMetricCard } from '@/components/health/HealthCards'
import { Card, ListCard, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { Avatar } from '@/components/ui/Avatar'
import { QueryBoundary, NoticeBanner, SkeletonList } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import type { CareTask } from '@/types/domain'
import { apiMode, services } from '@/services'
import { useUi } from '@/stores/ui'
import { fmtSleep, fmtSync } from '@/utils/format'
import { USER } from '@/constants/seed'
import { useSimpleMode } from '@/hooks/useSimpleMode'
import { ReadAloudButton } from '@/components/a11y/ReadAloudButton'
import { LifestyleEntryCard } from '@/features/lifestyle/EntryCard'
import { EcoEntry } from '@/features/ecosystem/components/EcoEntry'
import { AiEntryCard } from '@/features/ai/components/AiEntry'
import { QuickGrid } from '@/features/plus/components/QuickGrid'

const LIVE = apiMode === 'http'
const dateLabel = LIVE ? new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: 'long' }).format(new Date()) : 'Thứ Tư, 02 tháng 12'

export default function Home() {
  const { id, member } = useActiveMember()
  const demo = useUi((s) => s.demoState); const simple = useSimpleMode()
  const vitals = useSvc(['latest', id], () => services.health.getLatest(id))
  const insight = useSvc(['insight', id], () => services.ai.getInsight(id))
  const members = useSvc(['members'], () => services.family.listMembers())
  const tasks = useSvc(['tasks'], () => (LIVE ? Promise.resolve([] as CareTask[]) : services.family.listTasks()))
  const apts = useSvc(['appointments'], () => services.appointment.list())
  const docs = useSvc(['doctors'], () => services.appointment.doctors())
  const toggle = useAct(services.family.toggleTask)
  const upcoming = [...(apts.data ?? [])].filter((a) => a.status === 'upcoming' || a.status === 'pending').sort((x, y) => x.dateISO.localeCompare(y.dateISO))[0]
  const myTasks = (tasks.data ?? []).filter((t) => t.memberId === id).slice(0, 3)
  const noData = demo === 'insufficientData' || demo === 'deviceDisconnected'
  const selfName = LIVE ? (members.data?.find((m) => m.id === 'self')?.fullName ?? '') : USER.fullName
  const label = id === 'self' ? 'Sức khỏe hôm nay' : `Sức khỏe của ${member?.relationLabel ?? ''}`

  return (
    <>
      <header className="px-page-margin pt-6 pb-4 flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <p className="font-label text-label-md text-secondary-text">{dateLabel}</p>
          <h1 className="font-headline text-headline-lg text-dark-ink text-balance">{LIVE ? 'Xin chào!' : 'Chào buổi sáng!'}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0"><SOSPill /><NotificationBell />
          <Link to="/profile" aria-label={`Hồ sơ cá nhân ${selfName}`} className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full"><Avatar name={selfName || 'PUSO'} size={44} /></Link></div>
      </header>
      <main className="px-page-margin flex flex-col gap-section">
        <section aria-label="Chọn hồ sơ theo dõi"><PersonSwitcher /></section>

        {demo === 'deviceDisconnected' && <NoticeBanner tone="missing" icon="watch_off" title="PUSO Watch đang ngắt kết nối" body="Chúng tôi chưa có dữ liệu mới nên không thể đánh giá tình trạng hôm nay." to="/devices" cta="Kiểm tra thiết bị" />}
        {demo === 'lowBattery' && <NoticeBanner tone="attention" icon="battery_alert" title="Pin đồng hồ còn 12%" body="Hãy sạc để không bị gián đoạn theo dõi ban đêm." to="/devices" cta="Xem thiết bị" />}
        {demo === 'outdatedData' && <NoticeBanner tone="attention" icon="schedule" title="Dữ liệu đã cũ" body="Lần đồng bộ gần nhất cách đây hơn 6 giờ." to="/devices" cta="Đồng bộ lại" />}

        <AiEntryCard />
        <EcoEntry to="/features" title="Tất cả tính năng PUSO" body="Khẩn cấp, thuốc, bữa ăn, tập luyện, phục hồi, gia đình, xu thưởng" />
        <QuickGrid />
        <section aria-labelledby="hero-health-title">
          <Card tone="mint" className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="hero-health-title" className="font-label text-label-lg text-on-soft-mint text-balance">{label}</h2>
              {noData ? <StatusPill status="missing" label="Thiếu dữ liệu" /> : LIVE ? (member?.statusLabel ? <StatusPill status={member.status} label={member.statusLabel} /> : null) : <StatusPill status={member?.status ?? 'stable'} label={member?.statusLabel ?? 'Đang ổn định'} />}
            </div>
            <p className="font-body text-body-lg text-dark-ink text-pretty">
              {noData ? 'Chưa đủ dữ liệu gần đây để đánh giá. Điều này không có nghĩa là mọi thứ đều ổn.'
                : LIVE && member?.status !== 'restricted' ? 'Xem các chỉ số gần nhất bên dưới. PUSO chưa đưa ra nhận định sức khỏe tổng quát từ các số đo.'
                : member?.status === 'restricted' ? `${member.relationLabel} chưa chia sẻ trạng thái sức khỏe với bạn.`
                : member?.status === 'attention' ? (id === 'self' ? 'Một số chỉ số gần đây khác mức nền của bạn. Hãy xem chi tiết và đo lại sau khi nghỉ ngơi.' : `Có chỉ số gần đây khác mức nền. Bạn có thể nhắc ${member.relationLabel.toLowerCase()} đo lại sau khi nghỉ ngơi.`)
                : 'Chưa ghi nhận thay đổi đáng chú ý từ dữ liệu gần đây.'}
            </p>
            <div className="pt-2 border-t border-ai-border flex items-center justify-between gap-2">
              {LIVE ? null : member?.hidden?.includes('device') ? <span className="font-label text-label-md text-on-soft-mint inline-flex items-center gap-1"><Icon name="lock" className="text-[1rem]" />Không chia sẻ trạng thái thiết bị</span> : (<>
              <div className="flex items-center gap-2"><span className={`inline-block w-2 h-2 rounded-full ${noData ? 'bg-missing-data' : 'bg-stable'}`} /><span className="font-label text-label-md text-on-soft-mint">PUSO Watch • {noData ? 'Mất kết nối' : 'Đã kết nối'}</span></div>
              <span className="font-label text-label-sm text-secondary-text tabular-nums">{fmtSync(member?.lastSyncMin ?? null)}</span></>)}
            </div>
          </Card>
        </section>

        {id === 'self' && <LifestyleEntryCard />}

        <Section title="Chỉ số nổi bật" action={<Link to="/health" className="inline-flex items-center gap-1 min-h-[48px] px-1 text-primary-dark hover:underline"><span className="font-label text-label-lg">Xem tất cả</span><Icon name="chevron_right" className="text-[1.25rem]" /></Link>}>
          <QueryBoundary q={vitals} skeleton={<div className="grid grid-cols-2 gap-3"><div className="skeleton h-28" /><div className="skeleton h-28" /><div className="skeleton h-28" /><div className="skeleton h-28" /></div>}>
            {(v) => {
              const bpHigh = !LIVE && (v.sys >= 130 || v.dia >= 85); const hv = v.have ?? { hr: true, bp: true, spo2: true, sleep: true }
              return (
                <div className={simple ? "grid grid-cols-1 gap-3" : "grid grid-cols-2 gap-3 items-stretch"}>
                  <VitalMetricCard icon="favorite" title="Nhịp tim" value={hv.hr ? String(v.hr) : '—'} unit={hv.hr ? 'bpm' : ''} note={LIVE ? (hv.hr ? `${v.freshnessMin}p trước` : 'Chưa có số đo') : `${v.hrNote} • ${v.freshnessMin}p trước`} to="/health/vitals/heartRate" />
                  <VitalMetricCard icon="monitor_heart" title="Huyết áp" value={hv.bp ? `${v.sys}/${v.dia}` : '—'} unit={hv.bp ? 'mmHg' : ''} status={LIVE ? undefined : bpHigh ? 'attention' : 'stable'} note={LIVE ? (hv.bp ? v.bpTime : 'Chưa có số đo') : `${bpHigh ? 'Theo dõi' : 'Ổn định'} • ${v.bpTime}`} to="/health/vitals/bloodPressure" />
                  {!simple && <VitalMetricCard icon="pulmonology" title="SpO₂" value={hv.spo2 ? String(v.spo2) : '—'} unit={hv.spo2 ? '%' : ''} note={LIVE ? (hv.spo2 ? `${v.freshnessMin}p trước` : 'Chưa có số đo') : `Tốt • ${v.freshnessMin}p trước`} to="/health/vitals/spo2" />}
                  {!simple && <VitalMetricCard icon="bedtime" title="Giấc ngủ" value={hv.sleep ? fmtSleep(v.sleepMin) : '—'} note={LIVE ? (hv.sleep ? '' : 'Chưa có số đo') : `Ngủ sâu ${fmtSleep(v.deepSleepMin)}`} to="/health/vitals/sleep" />}
                  <ReadAloudButton className="col-span-2" text={`${label}. ${hv.bp ? `Huyết áp ${v.sys} trên ${v.dia} mi-li-mét thủy ngân${v.bpSource === 'manual' ? ', do người dùng nhập' : ''}. ` : 'Chưa có số đo huyết áp. '}${hv.hr ? `Nhịp tim ${v.hr} nhịp mỗi phút.` : 'Chưa có số đo nhịp tim.'}`} label="Đọc to chỉ số" />
                </div>
              )
            }}
          </QueryBoundary>
        </Section>

        {simple && (
          <section aria-label="Thao tác nhanh" className="grid grid-cols-1 gap-3">
            {[['add_circle', 'Nhập số đo huyết áp', '/health/manual?type=bloodPressure'], ['medication', 'Thuốc hôm nay', '/medications'], ['medical_information', 'Thẻ y tế khẩn cấp', '/emergency/medical-card']].map(([i, t, to]) => (
              <Link key={to} to={to} className="min-h-[64px] rounded-xl bg-card-surface border border-border-subtle px-4 flex items-center gap-3 font-title text-title-lg"><Icon name={i} className="text-primary-deep-teal text-[1.75rem]" />{t}<Icon name="chevron_right" className="ml-auto text-secondary-text" /></Link>))}
          </section>)}
        {!simple && <section aria-labelledby="ai-insight-title">
          <QueryBoundary q={insight} skeleton={<div className="skeleton h-40" />}>
            {(i) => <AIInsightCard body={i.body} advice={i.advice} cta={<LinkButton to="/ai" variant="outline" trailingIcon="arrow_forward" className="self-start">Xem phân tích</LinkButton>} />}
          </QueryBoundary>
        </section>}

        {!LIVE && <Section title="Việc cần làm hôm nay">
          {tasks.isLoading ? <SkeletonList rows={2} /> : (
            myTasks.length === 0 ? <p className="font-body text-body-md text-secondary-text">Không có việc nào cho hồ sơ này.</p> : <ListCard><ul className="divide-y divide-border-subtle">
              {myTasks.map((t) => <CareTaskRow key={t.id} icon={t.icon ?? 'task_alt'} title={t.title} meta={id === 'self' ? undefined : `${t.dueLabel} • Phụ trách: ${t.assignee}`} done={t.done} onToggle={() => void toggle.run(t.id)} />)}
            </ul></ListCard>
          )}
        </Section>}

        {!simple && <Section title="Gia đình của bạn" action={<Link to="/family" className="inline-flex items-center gap-1 min-h-[48px] px-1 text-primary-dark hover:underline"><span className="font-label text-label-lg">Chi tiết</span><Icon name="chevron_right" className="text-[1.25rem]" /></Link>}>
          <ListCard>{(members.data ?? []).filter((m) => m.id !== 'self').map((m) => <FamilyMemberRow key={m.id} m={m} to="/family" />)}</ListCard>
        </Section>}

        <Section title="Lịch chăm sóc sắp tới">
          {upcoming ? (
            <Link to="/appointments" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center justify-between gap-3 hover:border-primary-deep-teal transition-colors duration-state-change">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name="calendar_month" className="text-[1.5rem]" /></div>
                <div className="flex flex-col gap-0.5"><span className="font-title text-title-md text-dark-ink">{upcoming.reason}</span><span className="font-label text-label-md text-secondary-text">{docs.data?.find((d) => d.id === upcoming.doctorId)?.name} • {upcoming.patientId === 'self' ? 'Bạn' : upcoming.patientId === 'father' ? 'Bố' : 'Mẹ'}</span><span className="font-label text-label-sm text-primary-dark tabular-nums">{upcoming.dateLabel.replace(/\/2026/, '').replace('Thứ 7, ', 'Thứ 7, ')} • {upcoming.time}</span></div>
              </div>
              <Icon name="chevron_right" className="text-secondary-text" />
            </Link>
          ) : <Card tone="missing" className="text-center"><p className="font-body text-body-md mb-3">Chưa có lịch khám sắp tới.</p><LinkButton to="/care" variant="soft">Đặt lịch khám</LinkButton></Card>}
        </Section>
      </main>
    </>
  )
}
