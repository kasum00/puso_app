import { SubHeader } from '@/components/layout/AppHeader'
import { PersonSwitcher, useActiveMember } from '@/components/health/PersonSwitcher'
import { Button, LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { NoticeBanner, QueryBoundary, EmptyState } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function MedicationCenter() {
  const { id } = useActiveMember()
  const meds = useSvc(['meds', id], () => services.medication.list(id)); const logs = useSvc(['medlogs', id], () => services.medication.logs(id)); const ad = useSvc(['adherence', id], () => services.medication.adherence(id))
  const set = useAct(services.medication.setDose, { success: 'Đã ghi nhận liều thuốc' })
  return (
    <>
      <SubHeader title="Quản lý thuốc" back="/health" right={<LinkButton to="/medications/new" variant="soft" icon="add" className="px-3">Thêm thuốc</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <PersonSwitcher />
        <QueryBoundary q={meds}>{(ms) => {
          const today = (logs.data ?? []).filter((l) => l.dateLabel.startsWith('Hôm nay') && ms.some((m) => m.id === l.medicationId)); const taken = today.filter((l) => l.status === 'taken').length
          if (!ms.length) return <EmptyState icon="medication" title="Chưa có lịch uống thuốc" body="Thêm thuốc theo đơn của bác sĩ để nhận nhắc giờ." action={<LinkButton to="/medications/new" variant="soft">Thêm thuốc</LinkButton>} />
          return (<>
            <section className="bg-soft-mint rounded-xl p-4 flex flex-col gap-1"><p className="font-label text-label-sm text-primary-dark">Hôm nay • 02/12/2026</p><h2 className="font-title text-title-lg tabular-nums">Đã uống {taken} / {today.length} liều</h2>
              {ad.data && ad.data.totalDoses > 0 ? <p className="font-label text-label-md text-on-soft-mint">Tuân thủ {Math.round((ad.data.takenDoses / ad.data.totalDoses) * 100)}% trong {ad.data.windowDays} ngày qua ({ad.data.takenDoses}/{ad.data.totalDoses} liều)</p> : <p className="font-label text-label-md text-on-soft-mint">Chưa đủ dữ liệu để tính mức tuân thủ.</p>}
              <LinkButton to="/medications/history" variant="outline" className="mt-2 self-start">Lịch sử</LinkButton></section>
            <h2 className="font-title text-title-lg">Lịch uống hôm nay</h2>
            <ul className="flex flex-col gap-3">{today.map((l) => { const m = ms.find((x) => x.id === l.medicationId); if (!m) return null; const done = l.status === 'taken'; return (
              <li key={l.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3"><div className="w-12 h-12 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name={done ? 'check' : 'medication'} /></div>
                <div className="flex-1 min-w-0"><h3 className="font-title text-title-md">{m.name} {m.dose}</h3><p className="font-label text-label-md text-secondary-text">{m.slot} • {m.mealNote}</p></div>
                {done ? <span className="font-label text-label-md text-on-stable-surface flex items-center gap-1"><Icon name="check_circle" className="text-[18px]" />Đã uống</span> : <Button variant="soft" disabled={set.pending} onClick={() => void set.run(l.id, 'taken')}>Đánh dấu</Button>}</li>) })}</ul>
            <NoticeBanner tone="missing" icon="info" title="Đơn thuốc đồng bộ từ hồ sơ" body="Đơn thuốc được đồng bộ từ lần khám Tim mạch ngày 12/10/2026 tại BV Đại học Y Dược TP.HCM. Không tự ý ngưng thuốc khi chưa hỏi bác sĩ." /></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
