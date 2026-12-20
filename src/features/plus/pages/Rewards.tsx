import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { companion } from '@/services/http/companion'
import { Note } from '../components/Bits'
import { FormError, Live, useAct, useLive, when } from '../live'

const WHY: Record<string, string> = { quiz: 'Bài sơ cứu', workout: 'Buổi tập có GPS', redemption: 'Đổi quà' }

/** Ví xu = tổng sổ cái trên máy chủ. Quà do PUSO công bố; chưa công bố thì danh sách trống. */
export default function Rewards() {
  const w = useLive(['wallet'], companion.wallet)
  const r = useLive(['rewards'], companion.rewards)
  const redeem = useAct((id: string) => companion.redeem(id), [['wallet']])
  return (
    <>
      <SubHeader title="Xu PUSO" subtitle="Kiếm bằng việc máy chủ kiểm được" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={w}>{(d) => (
          <section className="flex flex-col gap-2">
            <div className="rounded-2xl bg-dark-ink text-white p-4"><p className="font-label text-label-md text-white/80">Số dư</p><p className="font-metric text-metric-lg tabular-nums">{d.balance} xu</p>
              <p className="font-label text-label-md text-white/80">Hôm nay từ buổi tập: {d.workoutXuToday}/{d.dailyWorkoutCap} xu</p></div>
            <Note>{d.rules.note}</Note>
            {d.entries.length === 0 ? <Note>Chưa có giao dịch xu nào.</Note> : (
              <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{d.entries.map((e) => (
                <li key={e.id} className="p-3 flex justify-between"><span className="font-body text-body-md">{WHY[e.reason]} <span className="font-label text-label-sm text-secondary-text">{when(e.at)}</span></span><span className={`font-metric tabular-nums ${e.delta > 0 ? 'text-stable' : 'text-urgent'}`}>{e.delta > 0 ? '+' : ''}{e.delta}</span></li>))}</ul>)}
          </section>)}</Live>
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Đổi quà</h2>
          <Live q={r} isEmpty={(d) => d.length === 0} empty="PUSO chưa công bố quà đổi xu.">
            {(d) => d.map((x) => (
              <div key={x.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex items-center gap-3">
                <div className="flex-1"><p className="font-title text-title-md">{x.title}</p><p className="font-label text-label-md text-secondary-text">{x.description}{x.partner ? ` • ${x.partner}` : ''}</p></div>
                <Button variant="outline" disabled={redeem.busy || (w.data?.balance ?? 0) < x.costXu} onClick={() => void redeem.run(x.id)}>{x.costXu} xu</Button>
              </div>))}
          </Live>
          <FormError text={redeem.error} />
        </section>
      </main>
    </>
  )
}
