import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { useActiveMember } from '@/components/health/PersonSwitcher'
import { Card, Section } from '@/components/ui/Card'
import { LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'

const levels = ['Thấp', 'Trung bình', 'Cần lưu ý']
export default function StrokeRisk() {
  const { id, member } = useActiveMember(); const demo = useUi((s) => s.demoState)
  const q = useSvc(['risk', id], () => services.risk.get(id)); const v = useSvc(['latest', id], () => services.health.getLatest(id)); const p = useSvc(['profile', id], () => services.user.getProfile(id))
  const idx = q.data ? (q.data.level === 'low' ? 0 : q.data.level === 'moderate' ? 1 : 2) : 0
  const demoInsufficient = demo === 'insufficientData'
  return (
    <>
      <SubHeader title="Nguy cơ đột quỵ" subtitle={id === 'self' ? `Của tôi${member ? ` • ${member.fullName}` : ''}` : `${member?.relationLabel} • ${member?.fullName}`} back="/health" right={<LinkButton to="/health/risk/factors" variant="soft" className="px-3 text-label-md">Giải thích AI</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        {demoInsufficient && <NoticeBanner tone="missing" icon="query_stats" title="Chưa đủ dữ liệu để đánh giá" body="Cần ít nhất 14 ngày dữ liệu. PUSO không hiển thị mức nguy cơ khi thiếu dữ liệu." />}
        <QueryBoundary q={q}>{(r) => {
          // Trạng thái thật từ máy chủ (not_available / insufficient_data / …) KHÔNG bao giờ được hiển thị như một mức nguy cơ.
          const insufficient = demoInsufficient || (r.status !== undefined && r.status !== 'available')
          return (
          <>
            <Card tone="mint" className="flex flex-col gap-3">
              <p className="font-label text-label-md text-on-soft-mint">Mức độ đánh giá hiện tại</p>
              {insufficient ? <h2 className="font-headline text-headline-lg">{r.status !== undefined ? r.levelLabel : 'Chưa đủ dữ liệu'}</h2> : <div className="flex items-center justify-between gap-2"><h2 className="font-headline text-headline-lg">{r.levelLabel}</h2><span className="inline-flex items-center gap-1 text-on-stable-surface font-label text-label-md"><Icon name={idx === 0 ? 'trending_flat' : 'trending_up'} className="text-[1.25rem]" />{idx === 0 ? 'Ổn định' : 'Cần theo dõi'}</span></div>}
              {!insufficient && <div role="img" aria-label={`Thang mức độ nguy cơ: đang ở mức ${levels[idx].toLowerCase()}`}><div className="grid grid-cols-3 gap-1">{levels.map((l, i) => <div key={l} className={cn('h-2 rounded-full', i === idx ? (idx === 0 ? 'bg-stable' : 'bg-needs-attention') : 'bg-white/70')} />)}</div>
                <div className="grid grid-cols-3 mt-1 font-label text-label-sm text-secondary-text">{levels.map((l) => <span key={l}>{l}</span>)}</div></div>}
              <p className="font-body text-body-md text-pretty">{r.summary}</p>
              {r.uncertainty && <p className="font-label text-label-md text-on-attention-surface flex gap-1"><Icon name="help" className="text-[1.125rem]" />{r.uncertainty}</p>}
              <dl className="pt-2 border-t border-ai-border grid grid-cols-2 gap-2 font-label text-label-sm"><div><dt className="text-secondary-text">Mức độ đầy đủ dữ liệu</dt><dd className="text-dark-ink tabular-nums">{r.status !== undefined ? (r.completeness === undefined ? 'Chưa có' : `${Math.round(r.completeness * 100)}%`) : insufficient ? '4/30 ngày (Chưa đủ)' : '28/30 ngày (Đủ)'}</dd></div><div><dt className="text-secondary-text">Cập nhật đánh giá</dt><dd className="tabular-nums">{r.status !== undefined ? (r.assessedOn || 'Chưa có') : '02/12 • 07:30'}</dd></div></dl>
            </Card>
            {!insufficient && <>
            <Section title="Những yếu tố cần quan tâm" action={<Link to="/health/risk/factors" className="font-label text-label-lg text-primary-dark inline-flex items-center min-h-[48px]">Phân tích sâu<Icon name="chevron_right" className="text-[1.25rem]" /></Link>}>
              <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                {[{ i: 'monitor_heart', t: 'Xu hướng huyết áp', s: v.data && p.data ? `${v.data.sys}/${v.data.dia} mmHg • ${v.data.sys >= p.data.baselineBp.sys ? 'Tăng' : 'Giảm'} ${Math.abs(v.data.sys - p.data.baselineBp.sys)} mmHg so với nền` : '…', to: '/health/vitals/bloodPressure' },
                  { i: 'directions_walk', t: 'Mức độ vận động', s: v.data ? `${v.data.steps.toLocaleString('vi-VN')} bước • ${v.data.stepsDeltaPct}% trong 5 ngày` : '…', to: '/health/vitals/activity' },
                  { i: 'bedtime', t: 'Chất lượng giấc ngủ', s: 'Yếu tố bảo vệ • giấc ngủ đều đặn', to: '/health/vitals/sleep' }].map((x) => (
                  <Link key={x.t} to={x.to} className="flex items-center gap-3 p-4 min-h-[64px]"><Icon name={x.i} className="text-primary-deep-teal text-[1.5rem]" /><div className="flex-1"><p className="font-title text-title-md">{x.t}</p><p className="font-label text-label-md text-secondary-text">{x.s}</p></div><Icon name="chevron_right" className="text-secondary-text" /></Link>))}
              </div>
            </Section>
            <Section title="Bạn có thể làm gì?">
              <ul className="flex flex-col gap-3">{['Đo huyết áp lại vào buổi chiều sau khi nghỉ ngơi 5 phút.', 'Duy trì đi bộ nhẹ 30 phút mỗi ngày để ổn định tuần hoàn.'].map((t) => <li key={t} className="flex gap-2 font-body text-body-md"><Icon name="check_circle" className="text-stable text-[1.375rem] shrink-0" />{t}</li>)}</ul>
              <LinkButton to="/care/doctors" icon="stethoscope" full>Tư vấn với bác sĩ chuyên khoa</LinkButton>
            </Section>
            </>}
            <div role="note" className="bg-urgent-surface text-on-urgent-surface rounded-lg p-3 font-label text-label-md flex gap-2"><Icon name="emergency" className="text-[1.25rem]" />Nếu đột ngột méo miệng, yếu liệt một bên, nói khó: hãy dùng SOS hoặc gọi cấp cứu ngay.</div>
            <p className="font-label text-label-sm text-secondary-text">Thông tin hỗ trợ đánh giá nguy cơ, không thay thế chẩn đoán của bác sĩ. PUSO là bản prototype chưa được kiểm chứng lâm sàng.</p>
          </>)}}</QueryBoundary>
      </main>
    </>
  )
}
