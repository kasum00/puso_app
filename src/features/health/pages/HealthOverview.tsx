import { useState } from 'react'
import { USER } from '@/constants/seed'
import { Link } from 'react-router-dom'
import { MainHeader } from '@/components/layout/AppHeader'
import { useActiveMember, PersonSwitcher } from '@/components/health/PersonSwitcher'
import { sourceLabel } from '@/components/health/HealthCards'
import { Card, Section } from '@/components/ui/Card'
import { SegmentedControl } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary, EmptyState, NoticeBanner } from '@/components/ui/States'
import { Sparkline } from '@/components/charts/TrendChart'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { useUi } from '@/stores/ui'
import { fmtSleep, cn } from '@/utils/format'
import { isAccessDenied } from '@/services/access/policy'
import { useSimpleMode } from '@/hooks/useSimpleMode'

/** Chế độ máy chủ: không có nhận định lâm sàng do giao diện tự đặt ra ("Ổn định", "Tốt"…), chỉ giá trị, nguồn và thời điểm. */
import { LifestyleEntryCard } from '@/features/lifestyle/EntryCard'
const LIVE = apiMode === 'http'
type Tab = 'overview' | 'trends' | 'records'

function Row({ icon, title, sub, value, note, tone, to }: { icon: string; title: string; sub: string; value: string; note: string; tone?: 'ok' | 'warn' | 'none'; to: string }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 p-4 min-h-[72px] hover:bg-app-background transition-colors duration-state-change">
      <div className="flex items-center gap-3 min-w-0"><Icon name={icon} className="text-primary-deep-teal text-[1.5rem]" />
        <div className="flex flex-col min-w-0"><span className="font-title text-title-md break-words">{title}</span><span className="font-label text-label-sm text-secondary-text">{sub}</span></div></div>
      <div className="flex flex-col items-end shrink-0"><span className="font-metric text-title-lg tabular-nums">{value}</span>
        <span className={cn('font-label text-label-sm', tone === 'warn' ? 'text-on-attention-surface' : tone === 'none' ? 'text-secondary-text' : 'text-stable')}>{note}</span></div>
    </Link>
  )
}

export default function HealthOverview() {
  const [tab, setTab] = useState<Tab>('overview')
  const { id, member } = useActiveMember()
  const demo = useUi((s) => s.demoState); const simple = useSimpleMode()
  const v = useSvc(['latest', id], () => services.health.getLatest(id))
  const profile = useSvc(['profile', id], () => services.user.getProfile(id))
  const bp = useSvc(['series', id, 'bloodPressure', '7d'], () => services.health.getSeries(id, 'bloodPressure', '7d'))
  const risk = useSvc(['risk', id], () => services.risk.get(id))
  const records = useSvc(['records', id], () => services.record.list(id))
  const name = id === 'self' ? `Hồ sơ của tôi${LIVE && member?.fullName ? ` • ${member.fullName}` : LIVE ? '' : ` • ${USER.shortName}`}` : `Hồ sơ của ${member?.relationLabel ?? ''} • ${member?.fullName ?? ''}`

  return (
    <>
      <MainHeader title="Sức khỏe" subtitle={name} />
      <main className="px-page-margin flex flex-col gap-section">
        <PersonSwitcher />
        <SegmentedControl label="Phân mục sức khỏe" value={tab} onChange={setTab} options={[{ id: 'overview', label: 'Tổng quan' }, { id: 'trends', label: 'Xu hướng' }, { id: 'records', label: 'Hồ sơ' }]} />
        {id === 'self' && <LifestyleEntryCard />}
        {demo === 'insufficientData' && <NoticeBanner tone="missing" icon="query_stats" title="Chưa đủ dữ liệu" body="Cần thêm ít nhất 3 ngày dữ liệu để so với mức nền cá nhân." />}
        {demo === 'poorSensor' && <NoticeBanner tone="attention" icon="sensors_off" title="Chất lượng cảm biến thấp" body="Hãy đeo đồng hồ sát cổ tay hơn để có số đo đáng tin cậy." to="/devices/diagnostics" cta="Chẩn đoán thiết bị" />}

        <QueryBoundary q={v}>
          {(l) => {
            const p = profile.data
            const bpHigh = !LIVE && (l.sys >= 130 || l.dia >= 85); const have = l.have ?? { hr: true, bp: true, spo2: true, hrv: true, sleep: true, steps: true, temp: true, stress: true }; const noData = 'Chưa có số đo'
            if (tab === 'trends') return (
              <Section title="Xu hướng 30 ngày">
                <Card><p className="font-body text-body-md text-secondary-text text-pretty">{LIVE ? 'Xem biểu đồ theo thời gian cho từng chỉ số. PUSO chưa đưa ra nhận định về xu hướng.' : 'Nhịp tim nghỉ và SpO₂ duy trì ổn định so với mức nền cá nhân. Mức vận động giảm nhẹ từ ngày 27/11. Đây là thông tin tham khảo, không phải chẩn đoán.'}</p></Card>
                <Link to="/health/vitals/bloodPressure" className="text-primary-dark font-label text-label-lg min-h-[48px] inline-flex items-center gap-1">Xem biểu đồ chi tiết<Icon name="chevron_right" className="text-[1.25rem]" /></Link>
              </Section>
            )
            if (tab === 'records') return (
              <Section title="Hồ sơ sức khỏe gần đây">
                <QueryBoundary q={records}>{(r) => r.length ? <Card><p className="font-body text-body-md text-secondary-text">{r[0].title} ({r[0].dateLabel}) và đơn thuốc hiện tại đã được lưu trữ.</p><Link to="/records" className="text-primary-dark font-label text-label-lg min-h-[48px] inline-flex items-center gap-1">Mở hồ sơ y tế<Icon name="chevron_right" className="text-[1.25rem]" /></Link></Card> : <EmptyState title="Chưa có hồ sơ" body="Hãy tải lên tài liệu y tế đầu tiên." />}</QueryBoundary>
              </Section>
            )
            return (
              <>
                <Section title="Ưu tiên theo dõi" action={<span className="font-label text-label-md text-secondary-text">7 ngày qua</span>}>
                  <Card className="flex flex-col gap-3">
                    <header className="flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-1"><div className="flex items-center gap-1.5 text-secondary-text"><Icon name="monitor_heart" className="text-[1.25rem]" /><h3 className="font-label text-label-lg">Huyết áp</h3></div>
                        <div className="flex items-baseline gap-1"><span className="font-metric text-metric-lg-mobile tabular-nums">{have.bp ? `${l.sys}/${l.dia}` : '—'}</span><span className="font-label text-label-sm text-secondary-text">mmHg</span></div></div>
                      {!LIVE && <StatusPill status={bpHigh ? 'attention' : 'stable'} label={bpHigh ? 'Cần theo dõi' : 'Ổn định'} />}
                    </header>
                    {bp.data && !simple && <Sparkline data={bp.data.map((d) => d.value)} width={310} height={48} label="Xu hướng huyết áp tâm thu 7 ngày" />}
                    <div className="flex justify-between font-label text-label-sm text-secondary-text tabular-nums"><span>{LIVE && !p?.hasBaseline ? 'Chưa đủ dữ liệu để có mức nền' : `Nền: ${p ? `${p.baselineBp.sys}/${p.baselineBp.dia}` : '—'} mmHg`}</span><span>{have.bp ? `${l.bpTime}${LIVE ? '' : ' hôm nay'}` : noData}</span></div>
                    <footer className="flex justify-between font-label text-label-sm text-secondary-text pt-2 border-t border-border-subtle"><span>{have.bp ? sourceLabel[l.bpSource] : ''}</span><span className={l.bpSource === 'manual' ? 'text-on-missing-surface' : 'text-stable'}>{have.bp ? (l.bpSource === 'manual' ? 'Chưa xác minh' : LIVE ? '' : 'Dữ liệu đủ') : ''}</span></footer>
                  </Card>
                  <Link to="/health/vitals/bloodPressure" className="text-primary-dark font-label text-label-lg min-h-[48px] inline-flex items-center gap-1">Xem chi tiết huyết áp<Icon name="chevron_right" className="text-[1.25rem]" /></Link>
                </Section>
                <Section title="Tim mạch & Hô hấp">
                  <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden">
                    <Row icon="favorite" title="Nhịp tim" sub={LIVE ? (p?.hasBaseline ? `Nền ${p.baselineHr} bpm` : 'Chưa có mức nền') : `Nền ${p ? p.baselineHr - 4 : 64}–${p ? p.baselineHr + 2 : 74} bpm • Watch`} value={have.hr ? `${l.hr} bpm` : '—'} note={LIVE ? (have.hr ? '' : noData) : 'Ổn định'} to="/health/vitals/heartRate" />
                    {!simple && <Row icon="ecg_heart" title="Biến thiên nhịp tim (HRV)" sub={LIVE ? 'Chỉ từ thiết bị' : 'Nền 45 ms • Đêm qua'} value={have.hrv ? `${l.hrv} ms` : '—'} note={LIVE ? (have.hrv ? '' : noData) : 'Trong ngưỡng'} to="/health/vitals/hrv" />}
                    <Row icon="pulmonology" title="Nồng độ oxy (SpO₂)" sub={LIVE ? '' : 'Nền 97–99% • 5p trước'} value={have.spo2 ? `${l.spo2}%` : '—'} note={LIVE ? (have.spo2 ? '' : noData) : 'Ổn định'} to="/health/vitals/spo2" />
                  </div>
                </Section>
                <Section title="Nhịp sống & Phục hồi">
                  <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden">
                    <Row icon="bedtime" title="Giấc ngủ" sub={LIVE ? '' : 'Đêm qua'} value={have.sleep ? fmtSleep(l.sleepMin) : '—'} note={LIVE ? (have.sleep ? '' : noData) : 'Tốt'} to="/health/vitals/sleep" />
                    <Row icon="directions_walk" title="Vận động" sub={LIVE ? '' : 'Hôm nay'} value={have.steps ? `${l.steps.toLocaleString('vi-VN')} bước` : '—'} note={LIVE ? (have.steps ? '' : noData) : `${l.stepsDeltaPct > 0 ? '+' : ''}${l.stepsDeltaPct}%`} tone={!LIVE && l.stepsDeltaPct < 0 ? 'warn' : 'ok'} to="/health/vitals/activity" />
                    <Row icon="thermostat" title="Nhiệt độ" sub={l.sources?.temperature ? `Người dùng nhập • ${l.sources.temperature.timeLabel}` : LIVE ? '' : 'Cổ tay • ước tính'} value={have.temp ? `${l.tempC.toString().replace('.', ',')} °C` : '—'} note={LIVE ? (have.temp ? '' : noData) : l.tempC >= 38 ? 'Cao hơn thường gặp' : 'Ổn định'} tone={!LIVE && l.tempC >= 38 ? 'warn' : 'ok'} to="/health/manual?type=temperature" />
                    {!simple && have.stress && <Row icon="self_improvement" title="Căng thẳng" sub="Ước tính từ HRV" value={`${l.stress}/100`} note={LIVE ? '' : 'Thấp'} to="/health/vitals/hrv" />}
                  </div>
                </Section>
                <Section title="Chỉ số nhập tay" action={<Link to="/health/manual" className="inline-flex items-center gap-1 min-h-[48px] text-primary-dark font-label text-label-lg"><Icon name="add" className="text-[1.25rem]" />Nhập số đo</Link>}>
                  <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden">
                    <Row icon="monitor_weight" title="Cân nặng" sub={l.sources?.weight ? `Người dùng nhập • ${l.sources.weight.timeLabel}` : 'Chưa có số đo'} value={l.weightKg !== undefined ? `${String(l.weightKg).replace('.', ',')} kg` : '—'} note={l.weightKg !== undefined ? 'Chưa xác minh' : 'Thêm số đo'} tone="none" to="/health/manual?type=weight" />
                    <Row icon="water_drop" title="Đường huyết" sub={l.sources?.glucose ? `Người dùng nhập • ${l.sources.glucose.timeLabel}` : 'Chưa có số đo'} value={l.glucose !== undefined ? `${String(l.glucose).replace('.', ',')} mmol/L` : '—'} note={l.glucose !== undefined ? 'Chưa xác minh' : 'Thêm số đo'} tone="none" to="/health/manual?type=glucose" />
                  </div>
                  <p className="font-label text-label-sm text-secondary-text">PUSO Watch không đo cân nặng và đường huyết. "—" nghĩa là chưa có dữ liệu, không phải bình thường.</p>
                </Section>
                <section aria-label="Đánh giá nguy cơ đột quỵ">
                  <Link to="/health/risk" className="bg-soft-mint border border-ai-border rounded-xl p-4 flex items-center justify-between gap-3 min-h-[72px]">
                    <div className="flex items-center gap-3"><Icon name="shield_with_heart" className="text-primary-deep-teal text-[1.75rem]" />
                      <div className="flex flex-col"><span className="font-title text-title-md">Nguy cơ đột quỵ</span><span className="font-label text-label-md text-on-soft-mint">{risk.data ? `${risk.data.levelLabel} • Đánh giá ${risk.data.assessedOn.slice(0, 5)}` : risk.error && isAccessDenied(risk.error) ? 'Không được chia sẻ' : risk.isError ? 'Chưa tải được' : '…'}</span></div></div>
                    <Icon name="chevron_right" className="text-primary-dark" />
                  </Link>
                </section>
              </>
            )
          }}
        </QueryBoundary>
      </main>
    </>
  )
}
