/** R1 — Hồ sơ nguy cơ dài hạn: 39 mục đầu vào theo 6 nhóm (danh mục "Nguy cơ dài hạn"). Chỉ đếm đã có/chưa có; không điểm, không đánh giá. */
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { GROUPS, varsOf } from '../labels'

export default function RiskProfile() {
  const q = useSvc(['risk-profile', 'self'], () => services.riskProfile.get('self'))
  return (
    <>
      <SubHeader title="Hồ sơ nguy cơ dài hạn" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(p) => {
          const answered = p.inputs.provided + p.inputs.unknown
          return (<>
            <Card tone="mint" className="flex flex-col gap-2" data-testid="risk-profile-summary">
              <p className="font-title text-title-md">Đã có {answered}/{p.inputs.total} mục</p>
              <div role="progressbar" aria-label="Mức hoàn thiện hồ sơ" aria-valuemin={0} aria-valuemax={p.inputs.total} aria-valuenow={answered} className="h-1.5 rounded-full bg-border-subtle overflow-hidden"><div className="h-full bg-primary-deep-teal rounded-full" style={{ width: `${(answered / p.inputs.total) * 100}%` }} /></div>
              <p className="font-body text-body-md text-secondary-text text-pretty">{p.inputs.awaitingDevice} mục sẽ có khi đeo vòng tay PUSO. Bạn có thể trả lời dần, hoặc để PUSO đọc giúp từ ảnh phiếu xét nghiệm, giấy ra viện.</p>
            </Card>
            <div className="flex flex-col gap-3">
              {GROUPS.map((g) => {
                const codes = new Set(varsOf(g.id).map((v) => v.code))
                const vs = p.vars.filter((v) => codes.has(v.code))
                const done = vs.filter((v) => v.status === 'provided' || v.status === 'unknown').length
                return (
                  <Link key={g.id} to={`/profile/risk-profile/${g.id}`} data-testid={`risk-group-${g.id}`}>
                    <Card className="flex items-center gap-3 min-h-[72px]">
                      <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-mint text-on-soft-mint"><Icon name={g.icon} /></span>
                      <div className="min-w-0 flex-1"><h2 className="font-title text-title-md text-dark-ink">{g.label}</h2><p className="font-body text-body-md text-secondary-text tabular-nums">Đã có {done}/{vs.length} mục</p></div>
                      <Icon name="chevron_right" className="text-secondary-text" />
                    </Card>
                  </Link>
                )
              })}
            </div>
            <LinkButton to="/records" variant="soft" icon="upload_file" full>Đọc từ giấy tờ y tế</LinkButton>
            <p className="font-label text-label-sm text-secondary-text text-pretty">{p.disclaimer} Mục 40–43 của danh mục là nhãn nghiên cứu, không hỏi trong ứng dụng.</p>
          </>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
