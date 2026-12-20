import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Avatar } from '@/components/ui/Avatar'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { scopeLabel } from '@/services/access/policy'

/** Báo cáo gia đình được tạo động; phần bị thu hồi quyền không có trong dữ liệu trả về (service loại trừ). */
export default function FamilyReport() {
  const q = useSvc(['report', 'family'], () => services.report.get('family'))
  return (
    <>
      <SubHeader title="Báo cáo gia đình" back="/family" right={<LinkButton to="/reports/share?scope=family" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(r) => (
          <>
            <p className="font-label text-label-md text-secondary-text">Kỳ báo cáo {r.periodLabel} • {r.generatedFrom}</p>
            {r.sections.map((s) => s.memberId ? (
              <section key={s.title} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2" data-testid={`report-${s.memberId}`}>
                <div className="flex items-center gap-3"><Avatar name={s.title} /><h2 className="flex-1 min-w-0 font-title text-title-md">{s.title}</h2>{s.status && s.status !== 'restricted' && <StatusPill status={s.status} label={s.statusLabel ?? ""} />}</div>
                {s.lines.length > 0 && <ul className="list-disc pl-5 font-label text-label-md text-secondary-text flex flex-col gap-1">{s.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
                {!!s.excluded?.length && (
                  <p className="font-label text-label-md text-on-missing-surface bg-missing-surface rounded-md p-2 flex gap-2"><Icon name="lock" className="text-[1.125rem] shrink-0" />
                    <span>Không có trong báo cáo vì chưa được chia sẻ: {s.excluded.map((x) => scopeLabel(x).toLowerCase()).join(', ')}.</span></p>)}
              </section>
            ) : <p key={s.title} className="font-label text-label-sm text-secondary-text">{s.lines.join(' ')} <Link to="/settings/privacy/sharing" className="text-primary-dark underline">Quản lý chia sẻ</Link></p>)}
          </>)}</QueryBoundary>
      </main>
    </>
  )
}
