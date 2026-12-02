import { SubHeader } from '@/components/layout/AppHeader'
import { PersonSwitcher, useActiveMember } from '@/components/health/PersonSwitcher'
import { Card } from '@/components/ui/Card'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function AdherenceHistory() {
  const { id, member } = useActiveMember()
  const ad = useSvc(['adherence', id], () => services.medication.adherence(id)); const logs = useSvc(['medlogs', id], () => services.medication.logs(id)); const meds = useSvc(['meds', id], () => services.medication.list(id))
  return (
    <>
      <SubHeader title="Lịch sử uống thuốc" subtitle={`${member?.fullName ?? ''} (14 ngày)`} back="/medications" />
      <main className="px-page-margin flex flex-col gap-section">
        <PersonSwitcher />
        <QueryBoundary q={ad}>{(a) => a.totalDoses === 0 ? <EmptyState icon="query_stats" title="Chưa đủ dữ liệu" body="Chưa có dữ liệu uống thuốc trong 14 ngày để tính mức tuân thủ." /> : (
          <Card tone="mint" className="flex items-center justify-between"><div><p className="font-label text-label-md text-secondary-text">Số liều đã uống</p><p className="font-title text-title-lg tabular-nums">{a.takenDoses} / {a.totalDoses} liều</p></div><p className="font-display text-display-lg text-primary-dark tabular-nums">{Math.round((a.takenDoses / a.totalDoses) * 100)}%</p></Card>)}</QueryBoundary>
        <h2 className="font-title text-title-lg">Chi tiết gần đây</h2>
        <QueryBoundary q={logs}>{(ls) => ls.length === 0 ? <EmptyState title="Chưa có ghi nhận" body="Các liều đã ghi sẽ hiển thị tại đây." /> : (
          <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{ls.map((l) => { const m = meds.data?.find((x) => x.id === l.medicationId); return (
            <li key={l.id} className="p-4 flex items-center justify-between gap-3"><div><p className="font-title text-title-md">{m?.name} {m?.dose}</p><p className="font-label text-label-md text-secondary-text">{l.dateLabel}{l.status === 'missed' ? ' • Chưa ghi nhận' : ''}</p></div>
              {l.status === 'taken' ? <StatusPill status="stable" label="Đã uống" /> : l.status === 'missed' ? <StatusPill status="attention" label="Bỏ lỡ" /> : <StatusPill status="missing" label="Chưa đến giờ" />}</li>) })}</ul>)}</QueryBoundary>
      </main>
    </>
  )
}
