import { Link, useNavigate } from 'react-router-dom'
import { MainHeader, SOSPill } from '@/components/layout/AppHeader'
import { IconButton, Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { Avatar } from '@/components/ui/Avatar'
import { QueryBoundary, EmptyState } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { fmtSync } from '@/utils/format'
import { useAccess } from '@/hooks/useAccess'
import type { FamilyMember } from '@/types/domain'
import { EcoEntry } from '@/features/ecosystem/components/EcoEntry'

/** Chỉ tải chỉ số khi có quyền "vitals" — không gọi service cho dữ liệu không được chia sẻ. */
function SharedVitals({ m }: { m: FamilyMember }) {
  const v = useSvc(['latest', m.id], () => services.health.getLatest(m.id))
  const p = useSvc(['profile', m.id], () => services.user.getProfile(m.id))
  const bp = v.data; if (!bp) return <div className="skeleton h-16" />
  const live = apiMode === 'http'; const hv = bp.have ?? { hr: true, bp: true }
  const delta = p.data && (!live || p.data.hasBaseline) && hv.bp ? bp.sys - p.data.baselineBp.sys : 0
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div><p className="font-label text-label-sm text-secondary-text">Nhịp tim gần đây</p><p className="font-metric text-metric-md tabular-nums">{hv.hr ? bp.hr : '—'} <span className="font-label text-label-sm text-secondary-text">{hv.hr ? 'bpm' : ''}</span></p></div>
        <div><p className="font-label text-label-sm text-secondary-text">Huyết áp gần đây</p><p className="font-metric text-metric-md tabular-nums">{hv.bp ? `${bp.sys}/${bp.dia}` : '—'} <span className="font-label text-label-sm text-secondary-text">{hv.bp ? 'mmHg' : ''}</span></p>{bp.bpSource === 'manual' && <p className="font-label text-label-sm text-secondary-text">Người dùng nhập</p>}</div>
      </div>
      {delta >= 8 ? <div className="bg-attention-surface/60 rounded-md p-3 flex gap-2"><Icon name="trending_up" className="text-on-attention-surface text-[1.25rem] shrink-0" /><p className="font-body text-body-md text-on-attention-surface">Huyết áp gần nhất cao hơn mức nền {delta} mmHg. Nên nhắc {m.relationLabel.toLowerCase()} đo lại sau khi nghỉ ngơi.</p></div>
        : live ? null : <p className="font-body text-body-md text-secondary-text">Chưa ghi nhận thay đổi lớn so với mức nền. Điều này không đảm bảo sức khỏe hoàn toàn tốt.</p>}
    </>
  )
}
function NextMed({ m }: { m: FamilyMember }) {
  const meds = useSvc(['meds', m.id], () => services.medication.list(m.id))
  const next = meds.data?.find((x) => x.active)
  return next ? <div className="flex items-center gap-2 text-secondary-text"><Icon name="medication" className="text-[1.25rem]" /><span className="font-label text-label-md">{next.name} {next.dose}</span><span className="ml-auto font-label text-label-md tabular-nums">{next.slot}</span></div> : null
}

function MemberCard({ m }: { m: FamilyMember }) {
  const nav = useNavigate(); const { can, loading } = useAccess(m.id)
  const nudge = useAct(services.family.sendNudge, { success: apiMode === 'http' ? `Đã gửi lời nhắc trong ứng dụng cho ${m.relationLabel}` : `Đã gửi nhắc đo cho ${m.relationLabel} (mô phỏng)` })
  return (
    <Card className="flex flex-col gap-4" data-testid={`member-card-${m.id}`}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0"><Avatar name={m.fullName} src={m.avatarUrl} size={48} />
          <div className="min-w-0"><h2 className="font-title text-title-md">{m.relationLabel} — {m.fullName}</h2>{can('device') && apiMode !== 'http' && <p className="font-label text-label-sm text-secondary-text tabular-nums"><span className="inline-block w-2 h-2 rounded-full bg-stable mr-1" />Watch • {fmtSync(m.lastSyncMin)}</p>}</div></div>
        <StatusPill status={m.status} label={m.statusLabel} />
      </header>
      {loading ? <div className="skeleton h-16" /> : can('vitals') ? <SharedVitals m={m} /> : (
        <div role="status" className="bg-missing-surface text-on-missing-surface rounded-md p-3 flex gap-2"><Icon name="lock_person" className="text-[1.25rem] shrink-0" /><p className="font-body text-body-md">{m.relationLabel} chưa chia sẻ chỉ số sinh tồn với bạn.</p></div>
      )}
      {!loading && can('meds') && <NextMed m={m} />}
      <footer className={apiMode === 'http' && !can('care_requests') ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-3 gap-2'}>
        <Button className="px-2 text-label-md whitespace-nowrap" onClick={() => nav(`/family/${m.id}`)}>Xem sức khỏe</Button>
        {m.phone ? <a href={`tel:${m.phone.replace(/\s/g, '')}`} className="inline-flex items-center justify-center gap-1 min-h-[48px] rounded-md bg-soft-mint text-on-soft-mint font-label text-label-md"><Icon name="call" className="text-[1.125rem]" />Liên hệ</a>
          : <span className="inline-flex items-center justify-center gap-1 min-h-[48px] rounded-md bg-missing-surface text-on-missing-surface font-label text-label-sm text-center px-1" title="Chưa chia sẻ số điện thoại"><Icon name="lock" className="text-[1rem]" />Ẩn SĐT</span>}
        {apiMode !== 'http' ? <Button variant="outline" className="px-2 text-label-md" onClick={() => void nudge.run(m.id)}>Nhắc đo</Button>
          : can('care_requests') ? <Button variant="outline" className="px-2 text-label-md" disabled={nudge.pending} aria-label={`Nhắc ${m.relationLabel} (trong ứng dụng)`} onClick={() => void nudge.run(m.id, 'general')}>Nhắc</Button> : null}
      </footer>
    </Card>
  )
}

export default function FamilyDashboard() {
  const q = useSvc(['members'], () => services.family.listMembers())
  const nav = useNavigate()
  return (
    <>
      <MainHeader title="Gia đình" subtitle="An tâm dù ở xa." actions={<><SOSPill /><IconButton icon="person_add" label="Thêm người thân" onClick={() => nav('/family/add')} /></>} />
      <main className="px-page-margin flex flex-col gap-section">
        <EcoEntry to="/careloop" title="CareLoop: nhắc thuốc cho người thân" body="Ai đã uống, cữ nào chưa, nhắc bằng giọng con cháu" />
        <EcoEntry to="/nudges" title="Lời nhắn gợi ý" body="PUSO thấy gì tuần này và gợi ý câu nhắn cho Bố Mẹ" />
        <QueryBoundary q={q}>
          {(all) => {
            const others = all.filter((m) => m.id !== 'self')
            if (!others.length) return <EmptyState icon="group_add" title="Chưa có người thân" body="Thêm người thân để cùng theo dõi sức khỏe, khi họ đồng ý." action={<Button onClick={() => nav('/family/add')}>Thêm người thân</Button>} />
            return (
              <>
                <div className="bg-soft-mint rounded-lg p-4 flex items-center gap-3 text-on-soft-mint"><Icon name="verified_user" filled className="text-[1.5rem]" /><span className="font-label text-label-lg">{others.length} người thân đang được theo dõi</span></div>
                {others.map((m) => <MemberCard key={m.id} m={m} />)}
                <Link to="/settings/privacy/sharing" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[72px]">
                  <Icon name="lock_person" className="text-primary-deep-teal text-[1.5rem]" />
                  <div className="flex-1"><p className="font-title text-title-md">Quyền chia sẻ được bảo vệ</p><p className="font-label text-label-md text-secondary-text">Chỉ hiển thị dữ liệu người thân đã đồng ý chia sẻ</p></div>
                  <Icon name="chevron_right" className="text-secondary-text" />
                </Link>
              </>
            )
          }}
        </QueryBoundary>
      </main>
    </>
  )
}
