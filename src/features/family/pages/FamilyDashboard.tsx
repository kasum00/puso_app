import { Link, useNavigate } from 'react-router-dom'
import { MainHeader, SOSPill } from '@/components/layout/AppHeader'
import { IconButton, Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { Avatar } from '@/components/ui/Avatar'
import { QueryBoundary, EmptyState } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { fmtSync } from '@/utils/format'
import type { FamilyMember } from '@/types/domain'

function MemberCard({ m }: { m: FamilyMember }) {
  const nav = useNavigate()
  const v = useSvc(['latest', m.id], () => services.health.getLatest(m.id))
  const perm = useSvc(['perm', m.id], () => services.family.getPermissions(m.id))
  const meds = useSvc(['meds', m.id], () => services.medication.list(m.id))
  const nudge = useAct(services.family.sendNudge, { success: `Đã gửi nhắc đo cho ${m.relationLabel} (mô phỏng)` })
  const can = (id: string) => perm.data?.scopes.find((s) => s.id === id)?.granted ?? false
  const bp = v.data
  const bpHigh = bp ? bp.sys >= 130 || bp.dia >= 85 : false
  const p = useSvc(['profile', m.id], () => services.user.getProfile(m.id))
  return (
    <Card className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0"><Avatar name={m.fullName} src={m.avatarUrl} size={48} />
          <div className="min-w-0"><h2 className="font-title text-title-md">{m.relationLabel} — {m.fullName}</h2><p className="font-label text-label-sm text-secondary-text tabular-nums"><span className="inline-block w-2 h-2 rounded-full bg-stable mr-1" />Watch • {fmtSync(m.lastSyncMin)}</p></div></div>
        <StatusPill status={m.status} label={m.statusLabel} />
      </header>
      {bp && perm.data && can('vitals') ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            {can('vitals') && <div><p className="font-label text-label-sm text-secondary-text">Nhịp tim gần đây</p><p className="font-metric text-metric-md tabular-nums">{bp.hr} <span className="font-label text-label-sm text-secondary-text">bpm</span></p></div>}
            {can('vitals') ? <div><p className="font-label text-label-sm text-secondary-text">Huyết áp gần đây</p><p className="font-metric text-metric-md tabular-nums">{bp.sys}/{bp.dia} <span className="font-label text-label-sm text-secondary-text">mmHg</span></p></div>
              : <div><p className="font-label text-label-sm text-secondary-text">Huyết áp</p><p className="font-label text-label-md text-on-missing-surface flex items-center gap-1"><Icon name="lock" className="text-[16px]" />Không chia sẻ</p></div>}
          </div>
          {m.id === 'father' && bpHigh && can('vitals') && p.data && <div className="bg-attention-surface/60 rounded-md p-3 flex gap-2"><Icon name="trending_up" className="text-on-attention-surface text-[20px]" /><p className="font-body text-body-md text-on-attention-surface">Huyết áp sáng nay cao hơn mức nền {bp.sys - p.data.baselineBp.sys} mmHg. Nên nhắc bố đo lại sau khi nghỉ ngơi.</p></div>}
          {m.id !== 'father' && <p className="font-body text-body-md text-secondary-text">Các chỉ số tim mạch và giấc ngủ đêm qua đều ổn định, chưa có thay đổi bất thường. Điều này không đảm bảo sức khỏe hoàn toàn tốt.</p>}
          {can('meds') && meds.data?.length ? <div className="flex items-center gap-2 text-secondary-text"><Icon name="medication" className="text-[20px]" /><span className="font-label text-label-md">Nhắc uống thuốc buổi tối</span><span className="ml-auto font-label text-label-md tabular-nums">20:00</span></div> : m.id === 'mother' ? <div className="flex items-center gap-2 text-secondary-text"><Icon name="medication" className="text-[20px]" /><span className="font-label text-label-md">Nhắc uống thuốc buổi tối</span><span className="ml-auto font-label text-label-md tabular-nums">20:00</span></div> : null}
        </>
      ) : (
        <div role="status" className="bg-missing-surface text-on-missing-surface rounded-md p-3 flex gap-2"><Icon name="lock_person" className="text-[20px]" /><p className="font-body text-body-md">{m.relationLabel} chưa chia sẻ chỉ số nào với bạn.</p></div>
      )}
      <footer className="grid grid-cols-3 gap-2">
        <Button className="px-2 text-label-md whitespace-nowrap" onClick={() => nav(`/family/${m.id}`)}>Xem sức khỏe</Button>
        <a href={`tel:${(m.phone ?? '').replace(/\s/g, '')}`} className="inline-flex items-center justify-center gap-1 min-h-[48px] rounded-md bg-soft-mint text-on-soft-mint font-label text-label-md"><Icon name="call" className="text-[18px]" />Liên hệ</a>
        <Button variant="outline" className="px-2 text-label-md" onClick={() => void nudge.run(m.id)}>Nhắc đo</Button>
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
        <QueryBoundary q={q}>
          {(all) => {
            const others = all.filter((m) => m.id !== 'self')
            if (!others.length) return <EmptyState icon="group_add" title="Chưa có người thân" body="Thêm người thân để cùng theo dõi sức khỏe, khi họ đồng ý." action={<Button onClick={() => nav('/family/add')}>Thêm người thân</Button>} />
            return (
              <>
                <div className="bg-soft-mint rounded-lg p-4 flex items-center gap-3 text-on-soft-mint"><Icon name="verified_user" filled className="text-[24px]" /><span className="font-label text-label-lg">{others.length} người thân đang được theo dõi</span></div>
                {others.map((m) => <MemberCard key={m.id} m={m} />)}
                <Link to="/settings/privacy/sharing" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[72px]">
                  <Icon name="lock_person" className="text-primary-deep-teal text-[24px]" />
                  <div className="flex-1"><p className="font-title text-title-md">Quyền chia sẻ được bảo vệ</p><p className="font-label text-label-md text-secondary-text">Chỉ hiển thị chỉ số mà Bố và Mẹ đã đồng ý</p></div>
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
