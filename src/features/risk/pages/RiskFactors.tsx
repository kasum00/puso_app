import { SubHeader } from '@/components/layout/AppHeader'
import { useActiveMember } from '@/components/health/PersonSwitcher'
import { AIInsightCard } from '@/components/health/HealthCards'
import { Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function RiskFactors() {
  const { id } = useActiveMember(); const q = useSvc(['risk', id], () => services.risk.get(id))
  return (
    <>
      <SubHeader title="Phân tích yếu tố nguy cơ" subtitle={`${id === 'self' ? 'Của tôi' : id === 'father' ? 'Bố' : 'Mẹ'} • Đánh giá 30 ngày`} back="/health/risk" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(r) => {
          // Không có đánh giá thật (chưa có mô hình thẩm định, thiếu dữ liệu, chưa đồng ý…): nói đúng như vậy, không dựng "giải thích AI" nào.
          if (r.status !== undefined && r.status !== 'available') return <NoticeBanner tone="missing" icon="query_stats" title={r.levelLabel} body={r.summary} />
          const risks = r.factors.filter((f) => f.kind === 'risk'); const prot = r.factors.filter((f) => f.kind === 'protective'); const unk = r.factors.filter((f) => f.kind === 'unknown')
          return (
            <>
              <AIInsightCard title="Giải thích từ PUSO AI" body={r.summary}><p className="font-label text-label-sm text-secondary-text">Phân tích dựa trên 28/30 ngày dữ liệu đồng bộ</p></AIInsightCard>
              <Section title="Yếu tố tác động chính">
                <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{risks.map((f, i) => (
                  <div key={f.id} className="p-4 flex flex-col gap-1"><div className="flex justify-between gap-2"><p className="font-title text-title-md">{i + 1}. {f.label}</p><StatusPill status="attention" label="Lưu ý nhẹ" /></div><p className="font-body text-body-md text-secondary-text">{f.detail}</p></div>))}</div>
              </Section>
              <Section title="Yếu tố bảo vệ đang duy trì tốt">
                <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{prot.map((f) => <div key={f.id} className="p-4 flex items-center gap-3"><Icon name="verified_user" className="text-stable text-[1.5rem]" /><div><p className="font-title text-title-md">{f.label}</p><p className="font-label text-label-md text-stable">{f.detail}</p></div></div>)}</div>
              </Section>
              {unk.length > 0 && <Section title="Chưa đủ dữ liệu"><div className="bg-missing-surface rounded-xl divide-y divide-border-subtle">{unk.map((f) => <div key={f.id} className="p-4 flex gap-3"><Icon name="help" className="text-on-missing-surface" /><div><p className="font-title text-title-md text-on-missing-surface">{f.label}</p><p className="font-label text-label-md text-on-missing-surface">{f.detail}</p></div></div>)}</div></Section>}
              <p className="font-label text-label-sm text-secondary-text">Giải thích được tạo bởi PUSO AI từ dữ liệu thiết bị đeo, không thay thế đánh giá lâm sàng của bác sĩ.</p>
            </>) }}</QueryBoundary>
      </main>
    </>
  )
}
