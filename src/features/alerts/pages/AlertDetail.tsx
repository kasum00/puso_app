import { useParams, useNavigate, Link } from 'react-router-dom'
import { useEffect } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { Sparkline } from '@/components/charts/TrendChart'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

const stateLabel = { new: 'Chưa xác nhận', acknowledged: 'Đã xác nhận', followUp: 'Đang theo dõi', resolved: 'Đã xử lý' }
export default function AlertDetail() {
  const { alertId = '' } = useParams(); const nav = useNavigate()
  const q = useSvc(['alert', alertId], () => services.alert.get(alertId)); const prof = useSvc(['profile', q.data?.memberId ?? 'self'], () => services.user.getProfile(q.data?.memberId ?? 'self'))
  const series = useSvc(['series', q.data?.memberId ?? 'self', 'bloodPressure', '7d'], () => services.health.getSeries(q.data?.memberId ?? 'self', 'bloodPressure', '7d'))
  const mark = useAct(services.alert.markRead); const set = useAct(services.alert.setState, { success: 'Đã cập nhật trạng thái cảnh báo' })
  const markRun = mark.run; const needsMark = !!q.data && !q.data.read
  useEffect(() => { if (needsMark) void markRun(alertId) }, [needsMark, alertId]) // eslint-disable-line react-hooks/exhaustive-deps -- markRun không ổn định; chỉ chạy khi trạng thái đọc đổi
  const isBp = q.data?.title.includes('Huyết áp')
  return (
    <>
      <SubHeader title="Chi tiết cảnh báo" subtitle={q.data ? (q.data.memberId === 'self' ? 'Của tôi' : q.data.memberId === 'father' ? 'Bố — Nguyễn Văn Minh' : 'Mẹ — Trần Thị Lan') : ''} back="/alerts" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(a) => {
          const who = a.memberId === 'father' ? 'bố' : a.memberId === 'mother' ? 'mẹ' : 'bạn'
          const base = prof.data ? `${prof.data.baselineBp.sys}/${prof.data.baselineBp.dia}` : '—'
          return (
            <>
              <Card className="flex flex-col gap-3">
                <div className="flex justify-between items-center gap-2"><StatusPill status={a.state === 'resolved' ? 'stable' : 'attention'} label={a.state === 'resolved' ? 'Đã xử lý' : a.title.includes('kết nối') ? 'Thiếu dữ liệu' : 'Nên kiểm tra'} /><span className="font-label text-label-sm text-secondary-text">{stateLabel[a.state]}</span></div>
                <h2 className="font-title text-title-lg">{a.title}</h2><p className="font-label text-label-sm text-secondary-text tabular-nums">Cập nhật: {a.timeLabel}{isBp ? ' • Độ tin cậy cao' : ''}</p>
                {a.readingLabel && <div className="flex items-end justify-between"><div><p className="font-metric text-metric-lg-mobile tabular-nums">{a.readingLabel}</p><p className="font-label text-label-sm text-secondary-text">Nền: {base} mmHg</p></div>{series.data && <Sparkline data={series.data.map((d) => d.value)} label="Xu hướng 7 ngày" />}</div>}
              </Card>
              {isBp ? (
                <div className="flex flex-col gap-4">{[
                  ['1. Điều gì đã xảy ra?', `Huyết áp buổi sáng của ${who} tăng từ mức nền ${base} lên ${a.readingLabel?.replace(' mmHg', '')} mmHg trong 3 ngày liên tiếp.`],
                  ['2. Vì sao PUSO nhận thấy điều này?', 'Chuỗi đo từ máy đo chuẩn và PUSO Watch cho thấy mức tâm thu tăng đều vào buổi sáng, kèm giấc ngủ ngắn hơn bình thường.'],
                  ['3. Bạn nên làm gì?', `Nhắc ${who} ngồi nghỉ yên 5 phút rồi đo lại huyết áp bằng máy đo chuẩn, đồng thời xác nhận ${who} đã uống thuốc sáng đúng giờ.`],
                  ['4. Khi nào cần hỗ trợ y tế?', `Liên hệ cơ sở y tế ngay nếu huyết áp vượt 160/100 mmHg hoặc ${who} có dấu hiệu đau đầu, chóng mặt, tê yếu tay chân.`]].map(([h, t]) => <section key={h}><h3 className="font-title text-title-md">{h}</h3><p className="font-body text-body-md text-secondary-text text-pretty">{t}</p></section>)}</div>
              ) : <p className="font-body text-body-md text-secondary-text">{a.detail}</p>}
              <Section title="Theo dõi xử lý">
                <div className="grid grid-cols-3 gap-2">
                  <Button variant={a.state === 'acknowledged' ? 'primary' : 'outline'} className="px-1 text-label-md" onClick={() => void set.run(a.id, 'acknowledged')}>Đã xem</Button>
                  <Button variant={a.state === 'followUp' ? 'primary' : 'outline'} className="px-1 text-label-md" onClick={() => void set.run(a.id, 'followUp')}>Theo dõi</Button>
                  <Button variant={a.state === 'resolved' ? 'primary' : 'outline'} className="px-1 text-label-md" onClick={() => void set.run(a.id, 'resolved')}>Đã xử lý</Button></div>
              </Section>
              <div className="flex flex-col gap-3">
                {isBp && <Button icon="monitor_heart" full onClick={() => nav('/health/manual')}>Kiểm tra lại huyết áp</Button>}
                {a.memberId !== 'self' && <LinkButton to={`/family/${a.memberId}`} variant="soft" icon="call" full>Liên hệ {who}</LinkButton>}
                <LinkButton to={`/care/doctors`} variant="outline" icon="calendar_month" full>Đặt lịch khám</LinkButton>
                <Link to="/emergency" className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-md bg-urgent-surface text-on-urgent-surface border border-urgent/20 font-label text-label-lg"><Icon name="local_hospital" className="text-[20px]" />Liên hệ cơ sở y tế</Link>
              </div>
              <p className="font-label text-label-sm text-secondary-text">Cảnh báo dựa trên xu hướng dữ liệu, không phải chẩn đoán y khoa.</p>
            </>) }}</QueryBoundary>
      </main>
    </>
  )
}
