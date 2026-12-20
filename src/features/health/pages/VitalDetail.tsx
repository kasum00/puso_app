import { useState } from 'react'
import { USER } from '@/constants/seed'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { useActiveMember } from '@/components/health/PersonSwitcher'
import { AIInsightCard, sourceLabel } from '@/components/health/HealthCards'
import { TrendChart } from '@/components/charts/TrendChart'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { SegmentedControl } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, ErrorState, NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { useUi } from '@/stores/ui'
import { fmtSleep } from '@/utils/format'
import { ReadAloudButton } from '@/components/a11y/ReadAloudButton'
import { fmtManualValue, fmtMeasuredAt, isManualMetric, unitOf } from '@/utils/manualMetrics'
import type { HealthProfile, MetricKey, Range } from '@/types/domain'
import type { LatestVitals } from '@/constants/seed'

type Cfg = { title: string; unit: string; hero: (l: LatestVitals) => string; sub: (l: LatestVitals, p: HealthProfile) => string; status: (l: LatestVitals) => { s: 'stable' | 'attention'; label: string }; band?: (p: HealthProfile) => [number, number]; explain: (l: LatestVitals, p: HealthProfile) => string; source: string; secondary?: boolean; fmt?: (v: number) => string }
const CFG: Record<string, Cfg> = {
  bloodPressure: { title: 'Huyết áp', unit: 'mmHg', hero: (l) => `${l.sys}/${l.dia}`, sub: (_l, p) => `Mức nền cá nhân: ${p.baselineBp.sys}/${p.baselineBp.dia} mmHg`, source: 'Máy đo chuẩn', secondary: true,
    status: (l) => (l.sys >= 130 || l.dia >= 85 ? { s: 'attention', label: 'Cao hơn nhẹ' } : { s: 'stable', label: 'Ổn định' }), band: (p) => [p.baselineBp.sys - 4, p.baselineBp.sys + 4],
    explain: (l, p) => `Huyết áp buổi sáng ${l.sys - p.baselineBp.sys >= 0 ? 'tăng' : 'giảm'} ${Math.abs(l.sys - p.baselineBp.sys)} mmHg so với mức nền ${p.baselineBp.sys}/${p.baselineBp.dia} mmHg trong 3 ngày qua, trùng thời điểm số bước đi bộ giảm. Gợi ý: nghỉ ngơi 5 phút trước khi đo lại vào chiều nay và duy trì đi bộ nhẹ.` },
  heartRate: { title: 'Nhịp tim', unit: 'bpm', hero: (l) => String(l.hr), sub: (_l, p) => `Nền nghỉ: ${p.baselineHr - 4}–${p.baselineHr + 2} bpm`, source: 'PUSO Watch', status: () => ({ s: 'stable', label: 'Ổn định' }), band: (p) => [p.baselineHr - 4, p.baselineHr + 2],
    explain: () => 'Nhịp tim nghỉ duy trì đều đặn quanh 68–72 bpm, không ghi nhận nhịp nhanh bất thường khi nghỉ ngơi.' },
  hrv: { title: 'Biến thiên nhịp tim (HRV)', unit: 'ms', hero: (l) => String(l.hrv), sub: () => 'Nền 45 ms • Đêm qua', source: 'PUSO Watch', status: (l) => (l.hrv < 38 ? { s: 'attention', label: 'Thấp hơn nền' } : { s: 'stable', label: 'Trong ngưỡng' }), band: () => [40, 50],
    explain: (l) => `HRV đêm qua là ${l.hrv} ms, ${l.hrv < 45 ? 'hơi thấp hơn' : 'gần'} mức nền 45 ms. HRV dao động theo giấc ngủ, căng thẳng và vận động nên cần theo dõi nhiều ngày.` },
  spo2: { title: 'Nồng độ oxy (SpO₂)', unit: '%', hero: (l) => String(l.spo2), sub: () => 'Nền 97–99%', source: 'PUSO Watch', status: () => ({ s: 'stable', label: 'Ổn định' }), band: () => [97, 99],
    explain: () => 'SpO₂ duy trì trong khoảng nền cá nhân. Số đo từ đồng hồ có thể nhiễu khi cử động; đây không phải thiết bị y tế đã được xác nhận lâm sàng.' },
  sleep: { title: 'Phân tích giấc ngủ', unit: 'phút', hero: (l) => fmtSleep(l.sleepMin), sub: (_l, p) => `Nền: ${fmtSleep(p.baselineSleepMin)} • Mục tiêu 7–8 giờ`, source: 'PUSO Watch', status: () => ({ s: 'stable', label: 'Chất lượng tốt' }), band: (p) => [p.baselineSleepMin - 20, p.baselineSleepMin + 20],
    explain: (l) => `Thời gian ngủ sâu đạt ${fmtSleep(l.deepSleepMin)}, giúp cơ thể phục hồi tốt. Giữ giờ đi ngủ ổn định trước 23:00 sẽ hỗ trợ ổn định huyết áp.`, fmt: fmtSleep },
  activity: { title: 'Vận động', unit: 'bước', hero: (l) => l.steps.toLocaleString('vi-VN'), sub: () => 'Mục tiêu: 7.000 bước', source: 'PUSO Watch', status: (l) => (l.stepsDeltaPct < 0 ? { s: 'attention', label: 'Giảm nhẹ' } : { s: 'stable', label: 'Đạt xu hướng' }), band: () => [6500, 7500],
    explain: () => 'Số bước trung bình giảm từ 6.400 xuống 5.100 bước/ngày trong 5 ngày qua. Đi bộ 20–30 phút buổi chiều giúp hỗ trợ tuần hoàn và huyết áp.' },
}
const LIVE = apiMode === 'http'
const HAVE_KEY: Record<string, 'bp' | 'hr' | 'hrv' | 'spo2' | 'sleep' | 'steps'> = { bloodPressure: 'bp', heartRate: 'hr', hrv: 'hrv', spo2: 'spo2', sleep: 'sleep', activity: 'steps' }
const ranges: { id: Range; label: string }[] = [{ id: '1d', label: 'Hôm nay' }, { id: '7d', label: '7 ngày' }, { id: '30d', label: '30 ngày' }, { id: '90d', label: '3 tháng' }]
const LABEL: Record<string, string> = { bloodPressure: 'huyết áp', heartRate: 'nhịp tim', hrv: 'HRV', spo2: 'SpO₂', sleep: 'giấc ngủ', activity: 'vận động' }

export default function VitalDetail() {
  const metric = useLocation().pathname.split('/').pop() ?? 'bloodPressure'; const nav = useNavigate()
  const cfg = CFG[metric]; const { id, member } = useActiveMember(); const [range, setRange] = useState<Range>('7d')
  const demo = useUi((s) => s.demoState)
  const l = useSvc(['latest', id], () => services.health.getLatest(id)); const p = useSvc(['profile', id], () => services.user.getProfile(id))
  const series = useSvc(['series', id, metric, range], () => services.health.getSeries(id, metric as MetricKey, range))
  const mm = isManualMetric(metric) ? metric : null
  const manual = useSvc(['manual', id, mm], () => (mm ? services.health.listManual(id, mm) : Promise.resolve([])))
  const week = useSvc(['series', id, metric, '7d'], () => services.health.getSeries(id, metric as MetricKey, '7d'))
  if (!cfg) return <ErrorState message="Chỉ số không tồn tại." onRetry={() => nav('/health')} />
  const who = id === 'self' ? `Của tôi${LIVE ? '' : ` • ${USER.fullName}`}` : `${member?.relationLabel ?? ''} • ${member?.fullName ?? ''}`
  return (
    <>
      <SubHeader title={cfg.title} subtitle={who} back="/health" right={mm ? <Button variant="ghost" icon="add" className="px-3" onClick={() => nav(`/health/manual?type=${mm}`)}>Nhập số đo</Button> : undefined} />
      <main className="px-page-margin flex flex-col gap-section">
        {demo === 'insufficientData' && <NoticeBanner tone="missing" icon="query_stats" title="Chưa đủ dữ liệu" body="Cần thêm dữ liệu để so sánh với mức nền. Giá trị hiển thị chỉ mang tính tham khảo." />}
        {demo === 'outdatedData' && <NoticeBanner tone="attention" icon="schedule" title="Dữ liệu đã cũ" body="Số đo gần nhất cách đây hơn 6 giờ." />}
        {demo === 'poorSensor' && <NoticeBanner tone="attention" icon="sensors_off" title="Chất lượng tín hiệu thấp" body="Số đo có thể kém tin cậy. Hãy đo lại sau khi siết dây đeo." />}
        <QueryBoundary q={l}>{(lv) => {
          const pr = p.data; if (!pr) return <div className="skeleton h-40" />
          const st = cfg.status(lv); const poor = demo === 'poorSensor'; const has = lv.have ? lv.have[HAVE_KEY[metric] ?? 'hr'] === true : true; const subText = LIVE ? (pr.hasBaseline ? cfg.sub(lv, pr) : 'Chưa đủ dữ liệu để có mức nền') : has ? cfg.sub(lv, pr) : 'Hãy nhập số đo đầu tiên của bạn'
          return (
            <Card className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-baseline gap-1"><span className="font-metric text-metric-lg tabular-nums">{has ? cfg.hero(lv) : '—'}</span>{has && metric !== 'sleep' && <span className="font-label text-label-md text-secondary-text">{metric === 'activity' ? 'bước' : cfg.unit}</span>}</div>
                {LIVE ? (has ? null : <StatusPill status="missing" label="Chưa có số đo" />) : !has ? <StatusPill status="missing" label="Chưa có số đo" /> : demo === 'insufficientData' || demo === 'deviceDisconnected' ? <StatusPill status="missing" label="Chưa đủ dữ liệu" /> : <StatusPill status={st.s} label={st.label} />}</div>
              <p className="font-label text-label-md text-secondary-text">{subText}</p>
              <ReadAloudButton text={has ? `${cfg.title}: ${cfg.hero(lv).replace('/', ' trên ')} ${metric === 'sleep' ? '' : cfg.unit === 'mmHg' ? 'mi-li-mét thủy ngân' : cfg.unit}. ${LIVE ? '' : `${st.label}. `}${subText}.` : `${cfg.title}: chưa có số đo.`} />
              <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-border-subtle font-label text-label-sm text-secondary-text">
                <span>{has ? `Cập nhật: ${metric === 'bloodPressure' ? `${lv.bpTime}${LIVE ? '' : ' hôm nay'}` : `${lv.freshnessMin} phút trước`}` : 'Chưa có số đo'}</span><span>Nguồn: {metric === 'bloodPressure' ? sourceLabel[lv.bpSource] : lv.sources?.[metric as 'heartRate'] ? 'Người dùng nhập' : cfg.source}</span>
                {!LIVE && has && <span className="inline-flex items-center gap-1"><Icon name={poor ? 'warning' : 'verified'} className="text-[1rem]" />{poor ? 'Độ tin cậy thấp' : 'Độ tin cậy cao'}</span>}</div>
            </Card>)
        }}</QueryBoundary>
        <SegmentedControl label="Chọn khoảng thời gian" value={range} onChange={setRange} options={ranges} className="[&_button]:px-1" />
        <Card>
          <QueryBoundary q={series} skeleton={<div className="skeleton h-48" />}>{(data) => data.length < 2 ? <EmptyState title="Chưa đủ dữ liệu" body="Cần thêm số đo để hiển thị xu hướng." /> : (
            <TrendChart data={data} unit={metric === 'sleep' ? '' : cfg.unit} secondary={cfg.secondary} band={p.data && cfg.band && (!LIVE || p.data.hasBaseline) ? cfg.band(p.data) : undefined} formatValue={cfg.fmt ? (pt) => cfg.fmt!(pt.value) : undefined}
              summary={`Biểu đồ ${LABEL[metric]} ${ranges.find((r) => r.id === range)?.label}: giá trị gần nhất ${data[data.length - 1].value}`} />)}</QueryBoundary>
        </Card>
        {!LIVE && l.data && p.data && <AIInsightCard title={metric === 'sleep' ? 'Nhận xét từ PUSO AI' : 'Điều gì đã thay đổi?'} body={cfg.explain(l.data, p.data)} />}
        {mm && l.data && (
          <Section title="Lịch sử đo gần đây">
            <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
              {(manual.data ?? []).slice(0, 5).map((m) => (
                <li key={m.id} className="p-4 min-h-[64px] flex justify-between items-center gap-2"><div className="min-w-0"><p className="font-title text-title-md tabular-nums">{fmtManualValue(m)} <span className="font-label text-label-sm text-secondary-text">{unitOf(m.metric)}</span></p><p className="font-label text-label-sm text-secondary-text">{fmtMeasuredAt(m.measuredAt)} • Người dùng nhập</p></div>
                  <span className="font-label text-label-sm text-on-missing-surface shrink-0">Chưa xác minh</span></li>))}
              {(week.data ?? []).filter((x) => x.source !== 'manual').slice(-3).reverse().map((x) => (
                <li key={x.label} className="p-4 min-h-[64px] flex justify-between items-center gap-2"><div><p className="font-title text-title-md tabular-nums">{cfg.fmt ? cfg.fmt(x.value) : x.value2 !== undefined ? `${x.value}/${x.value2}` : x.value} {!cfg.fmt && <span className="font-label text-label-sm text-secondary-text">{cfg.unit}</span>}</p><p className="font-label text-label-sm text-secondary-text">{x.label} • Trung bình ngày • PUSO Watch</p></div>
                  <span className="font-label text-label-sm text-secondary-text shrink-0">Thiết bị</span></li>))}
            </ul>
            <Link to={`/health/manual?type=${mm}`} className="font-label text-label-lg text-primary-dark min-h-[44px] inline-flex items-center gap-1"><Icon name="edit_note" className="text-[1.25rem]" />Quản lý số đo nhập tay</Link>
          </Section>)}
        {LIVE && (metric === 'sleep' || metric === 'activity') && id === 'self' && <Link to={`/lifestyle/${metric}/log`} className="font-label text-label-lg text-primary-dark min-h-[44px] inline-flex items-center gap-1"><Icon name="edit_note" className="text-[1.25rem]" />Ghi nhận tự khai ({metric === 'sleep' ? 'giấc ngủ' : 'vận động'})</Link>}
        {!LIVE && metric === 'heartRate' && <Section title="Phân bổ nhịp tim"><div className="grid grid-cols-2 gap-3">{[['Nhịp tim khi nghỉ', '69'], ['Nhịp tim khi đi bộ', '96']].map(([k, v]) => <Card key={k} className="p-4"><p className="font-label text-label-sm text-secondary-text">{k}</p><p className="font-metric text-metric-md tabular-nums">{v} <span className="font-label text-label-sm">bpm</span></p></Card>)}</div></Section>}
        {!LIVE && metric === 'sleep' && (
          <Section title="Chu kỳ giấc ngủ"><Card className="flex flex-col gap-3"><p className="font-label text-label-md text-secondary-text">4 chu kỳ • 22:45 – 06:09 • Hiệu suất ngủ 91%</p>
            <div role="img" aria-label="Phân bổ giai đoạn ngủ: Ngủ nông 52%, Ngủ sâu 24%, REM 19%, Thức giấc 5%" className="flex h-4 rounded-full overflow-hidden"><div className="bg-soft-mint border border-ai-border" style={{ width: '52%' }} /><div className="bg-primary-deep-teal" style={{ width: '24%' }} /><div className="bg-primary-dark" style={{ width: '19%' }} /><div className="bg-attention-surface" style={{ width: '5%' }} /></div>
            <dl className="grid grid-cols-2 gap-2 font-label text-label-md">{[['Ngủ sâu', '1g 48p'], ['Ngủ REM', '1g 24p'], ['Ngủ nông', '3g 52p'], ['Thức giấc', '20p']].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-secondary-text">{k}</dt><dd className="tabular-nums">{v}</dd></div>)}</dl></Card></Section>)}
        {!LIVE && metric === 'activity' && l.data && <Card className="grid grid-cols-3 gap-2 text-center">{[['Quãng đường', '3,4 km'], ['Vận động nhẹ', '24 phút'], ['So tuần trước', `${l.data.stepsDeltaPct}%`]].map(([k, v]) => <div key={k}><p className="font-label text-label-sm text-secondary-text">{k}</p><p className="font-title text-title-md tabular-nums">{v}</p></div>)}</Card>}
        {!LIVE && metric === 'activity' && <Link to="/plan/goals" className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-md bg-primary-deep-teal text-white font-label text-label-lg">Bắt đầu đi bộ 30 phút<Icon name="arrow_forward" className="text-[1.25rem]" /></Link>}
        <p className="font-label text-label-sm text-secondary-text">Dữ liệu từ thiết bị đeo mang tính theo dõi, không thay thế chẩn đoán của bác sĩ.</p>
      </main>
    </>
  )
}
