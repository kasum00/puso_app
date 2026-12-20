import { SubHeader } from '@/components/layout/AppHeader'
import { ConsentControl } from '@/components/health/ConsentControl'
import { Button } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { PRESETS, scopeLabel } from '@/services/access/policy'
import { useQueryClient } from '@tanstack/react-query'
import { useUi } from '@/stores/ui'
import { onPermissionChanged } from '@/hooks/useAccess'

/** Chế độ máy chủ: chủ dữ liệu quản lý ai đang được xem dữ liệu của mình và trả lời yêu cầu truy cập (thu hồi có hiệu lực ngay ở máy chủ). */
function OwnerSharing() {
  const qc = useQueryClient(); const toast = useUi((s) => s.showToast)
  const grants = useSvc(['grants'], () => services.family.listGrants()); const incoming = useSvc(['incomingRequests'], () => services.family.listIncomingRequests())
  const refresh = () => { onPermissionChanged(qc); void qc.invalidateQueries({ queryKey: ['grants'] }); void qc.invalidateQueries({ queryKey: ['incomingRequests'] }) }
  const run = async (fn: () => Promise<void>, ok: string) => { try { await fn(); refresh(); toast(ok) } catch (e) { toast(e instanceof Error ? e.message : 'Không thể cập nhật', 'error') } }
  return (
    <>
      <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Yêu cầu xem dữ liệu của bạn</h2>
        <QueryBoundary q={incoming}>{(rs) => rs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Không có yêu cầu nào đang chờ.</p> : <ul className="flex flex-col gap-2">{rs.map((r) => (
          <li key={r.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2"><p className="font-title text-title-md">{r.requesterName} xin xem</p>
            <p className="font-label text-label-md text-secondary-text">{r.scopes.map(scopeLabel).join(', ')}</p>{r.message && <p className="font-body text-body-md">{r.message}</p>}
            <div className="flex gap-2"><Button onClick={() => void run(() => services.family.respondRequest(r.id, true), 'Đã cấp quyền')}>Cho phép</Button><Button variant="outline" onClick={() => void run(() => services.family.respondRequest(r.id, false), 'Đã từ chối yêu cầu')}>Từ chối</Button></div></li>))}</ul>}</QueryBoundary></section>
      <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Người đang được xem dữ liệu của bạn</h2>
        <QueryBoundary q={grants}>{(gs) => gs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Bạn chưa chia sẻ dữ liệu với ai.</p> : <ul className="flex flex-col gap-2">{gs.map((g) => (
          <li key={g.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2"><p className="font-title text-title-md">{g.granteeName}</p>
            <p className="font-label text-label-md text-secondary-text">{g.scopes.map(scopeLabel).join(', ') || '—'} • {g.expiryLabel}</p>
            {g.granteeType === 'user' && <div className="flex flex-wrap gap-2" role="group" aria-label={`Mức chia sẻ cho ${g.granteeName}`}>{PRESETS.map((p) => <Button key={p.id} variant="soft" className="px-3 text-label-md" onClick={() => void run(() => services.family.applyGrantPreset(g.granteeUserId, p.id), `Đã chuyển sang "${p.label}"`)}>{p.label}</Button>)}</div>}
            <Button variant="outline" onClick={() => void run(() => services.family.revokeGrant(g.id), 'Đã thu hồi quyền — hiệu lực ngay')}>Thu hồi toàn bộ quyền</Button></li>))}</ul>}</QueryBoundary></section>
    </>
  )
}

export default function DataSharing() {
  const cons = useSvc(['consents'], () => services.consent.list()); const reqs = useSvc(['dataRequests'], () => services.appointment.dataRequests())
  const perms = useSvc(['perm', 'all'], async () => (apiMode === 'http' ? [] : Promise.all([services.family.getPermissions('mother'), services.family.getPermissions('father')])))
  const set = useAct(services.consent.set, { success: 'Đã cập nhật đồng thuận' }); const revoke = useAct(services.appointment.respondDataRequest, { success: 'Đã thu hồi quyền truy cập của bác sĩ' })
  return (
    <>
      <SubHeader title="Quản lý chia sẻ" back="/settings/privacy" />
      <main className="px-page-margin flex flex-col gap-section">
        {apiMode === 'http' ? <OwnerSharing /> : <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Với người thân trong gia đình</h2>
          <QueryBoundary q={perms}>{(ps) => <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{ps.map((p) => { const on = p.scopes.filter((s) => s.granted); return <li key={p.memberId} className="p-4"><p className="font-title text-title-md">{p.memberId === 'mother' ? 'Mẹ — Trần Thị Lan' : 'Bố — Nguyễn Văn Minh'}</p><p className="font-label text-label-md text-secondary-text">{on.length ? `Đang chia sẻ: ${on.map((s) => s.label).join(', ')}` : 'Chưa chia sẻ dữ liệu nào'}</p></li> })}</ul>}</QueryBoundary></section>}
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Với bác sĩ & cơ sở y tế</h2>
          <QueryBoundary q={reqs}>{(rs) => { if (apiMode === 'http') { const pend = rs.filter((r) => r.status === 'pending'); return pend.length ? <ul className="flex flex-col gap-2">{pend.map((r) => <li key={r.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2"><p className="font-title text-title-md">{r.providerName ?? 'Cơ sở y tế'} xin xem</p><p className="font-label text-label-md text-secondary-text">{r.scopes.map((s) => s.label).join(', ')}</p><div className="flex gap-2"><Button disabled={revoke.pending} onClick={() => void revoke.run(r.id, true, r.scopes.map((s) => s.id))}>Cho phép</Button><Button variant="outline" disabled={revoke.pending} onClick={() => void revoke.run(r.id, false, [])}>Từ chối</Button></div></li>)}</ul> : <p className="font-body text-body-md text-secondary-text">Không có yêu cầu nào từ cơ sở y tế. Quyền đã cấp cho cơ sở được thu hồi ở mục phía trên.</p> } const acc = rs.filter((r) => r.status === 'accepted'); return acc.length ? <ul className="flex flex-col gap-2">{acc.map((r) => <li key={r.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3"><div className="flex-1"><p className="font-title text-title-md">BS. CKII Lê Hoàng Nam</p><p className="font-label text-label-md text-secondary-text">Đang chia sẻ • Hết hạn sau {r.days} ngày</p></div><Button variant="dangerSoft" disabled={revoke.pending} onClick={() => void revoke.run(r.id, false, [])}>Thu hồi</Button></li>)}</ul> : <p className="font-body text-body-md text-secondary-text">Chưa chia sẻ dữ liệu với bác sĩ hay cơ sở y tế nào.</p> }}</QueryBoundary></section>
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Đồng thuận & phân tích thông minh</h2>
          <QueryBoundary q={cons}>{(cs) => <>{cs.map((c) => <ConsentControl key={c.id} label={c.label} description={c.description} expiry={c.expiry} checked={c.granted} locked={c.required} onChange={(v) => void set.run(c.id, v)} />)}</>}</QueryBoundary></section>
      </main>
    </>
  )
}
