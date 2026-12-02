import { SubHeader } from '@/components/layout/AppHeader'
import { ConsentControl } from '@/components/health/ConsentControl'
import { Button } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function DataSharing() {
  const cons = useSvc(['consents'], () => services.consent.list()); const reqs = useSvc(['dataRequests'], () => services.appointment.dataRequests())
  const perms = useSvc(['perm', 'all'], async () => Promise.all([services.family.getPermissions('mother'), services.family.getPermissions('father')]))
  const set = useAct(services.consent.set, { success: 'Đã cập nhật đồng thuận' }); const revoke = useAct(services.appointment.respondDataRequest, { success: 'Đã thu hồi quyền truy cập của bác sĩ' })
  return (
    <>
      <SubHeader title="Quản lý chia sẻ" back="/settings/privacy" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Với người thân trong gia đình</h2>
          <QueryBoundary q={perms}>{(ps) => <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{ps.map((p) => { const on = p.scopes.filter((s) => s.granted); return <li key={p.memberId} className="p-4"><p className="font-title text-title-md">{p.memberId === 'mother' ? 'Mẹ — Trần Thị Lan' : 'Bố — Nguyễn Văn Minh'}</p><p className="font-label text-label-md text-secondary-text">{on.length ? `Đang chia sẻ: ${on.map((s) => s.label).join(', ')}` : 'Chưa chia sẻ dữ liệu nào'}</p></li> })}</ul>}</QueryBoundary></section>
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Với bác sĩ & cơ sở y tế</h2>
          <QueryBoundary q={reqs}>{(rs) => { const acc = rs.filter((r) => r.status === 'accepted'); return acc.length ? <ul className="flex flex-col gap-2">{acc.map((r) => <li key={r.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3"><div className="flex-1"><p className="font-title text-title-md">BS. CKII Lê Hoàng Nam</p><p className="font-label text-label-md text-secondary-text">Đang chia sẻ • Hết hạn sau {r.days} ngày</p></div><Button variant="dangerSoft" disabled={revoke.pending} onClick={() => void revoke.run(r.id, false, [])}>Thu hồi</Button></li>)}</ul> : <p className="font-body text-body-md text-secondary-text">Chưa chia sẻ dữ liệu với bác sĩ hay cơ sở y tế nào.</p> }}</QueryBoundary></section>
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Đồng thuận & phân tích thông minh</h2>
          <QueryBoundary q={cons}>{(cs) => <>{cs.map((c) => <ConsentControl key={c.id} label={c.label} description={c.description} expiry={c.expiry} checked={c.granted} locked={c.required} onChange={(v) => void set.run(c.id, v)} />)}</>}</QueryBoundary></section>
      </main>
    </>
  )
}
