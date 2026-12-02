import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Avatar } from '@/components/ui/Avatar'
import { QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function FamilyReport() {
  const q = useSvc(['report', 'family'], () => services.report.get('family')); const perms = useSvc(['perm', 'father'], () => services.family.getPermissions('father'))
  const fatherOk = perms.data?.scopes.find((s) => s.id === 'vitals')?.granted ?? true
  return (
    <>
      <SubHeader title="Báo cáo gia đình" back="/family" right={<LinkButton to="/reports/share" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2"><div className="flex items-center gap-3"><Avatar name="Bố" /><div className="flex-1"><h2 className="font-title text-title-md">Bố — Nguyễn Văn Minh (68 tuổi)</h2></div>{fatherOk && <StatusPill status="attention" label="Cần chú ý" />}</div>
          {fatherOk ? <ul className="font-label text-label-md text-secondary-text"><li>Huyết áp TB 7 ngày: 128/80 mmHg</li><li>Tuân thủ thuốc: 93%</li><li>Tái khám: Thứ 7, 05/12</li></ul> : <p className="font-label text-label-md text-on-missing-surface bg-missing-surface rounded-md p-2">Bố đã thu hồi quyền xem chỉ số. Báo cáo không hiển thị dữ liệu này.</p>}</section>
        <section className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2"><div className="flex items-center gap-3"><Avatar name="Mẹ" /><div className="flex-1"><h2 className="font-title text-title-md">Mẹ — Trần Thị Lan (64 tuổi)</h2></div><StatusPill status="stable" label="Ổn định" /></div>
          <ul className="font-label text-label-md text-secondary-text"><li>Huyết áp TB 7 ngày: 116/74 mmHg</li><li>Giấc ngủ TB: 7g 05p • Ngủ sâu TB: 1g 28p</li><li>Đêm qua thiếu dữ liệu giấc ngủ do đồng hồ hết pin.</li></ul></section>
        <QueryBoundary q={q}>{(r) => <p className="font-label text-label-sm text-secondary-text">{r.sections.at(-1)?.lines[0]} <Link to="/settings/privacy/sharing" className="text-primary-dark underline">Quản lý chia sẻ</Link></p>}</QueryBoundary>
      </main>
    </>
  )
}
