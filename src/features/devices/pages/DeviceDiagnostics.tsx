import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { QueryBoundary, NoticeBanner, EmptyState } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'

export default function DeviceDiagnostics() {
  const q = useSvc(['devices'], () => services.device.list())
  const cal = useAct(services.device.calibrate, { success: 'Đã hiệu chuẩn cảm biến' })
  const recheck = useAct(async () => { await new Promise((r) => setTimeout(r, 400)) }, { success: 'Đã kiểm tra lại cảm biến' })
  const demo = useUi((s) => s.demoState)
  return (
    <>
      <SubHeader title="Chẩn đoán thiết bị" subtitle="PUSO Watch S2 • Kiểm tra lúc 08:45" back="/devices" />
      <main className="px-page-margin flex flex-col gap-section">
        {demo === 'poorSensor' && <NoticeBanner tone="attention" icon="sensors_off" title="Tín hiệu cảm biến kém" body="Hãy siết dây đeo vừa khít và lau sạch mặt cảm biến." />}
        <QueryBoundary q={q}>
          {(list) => {
            const w = list[0]
            if (!w) return <EmptyState icon="watch" title="Chưa có thiết bị nào" body="Hãy thêm PUSO Watch để theo dõi huyết áp, nhịp tim và giấc ngủ." action={<LinkButton to="/onboarding/watch" variant="soft" icon="add">Thêm thiết bị</LinkButton>} />
            const ok = w.sensors.filter((s) => s.ok).length
            return (
              <>
                <Card tone={ok === w.sensors.length ? 'mint' : 'attention'} className="flex items-center justify-between gap-3">
                  <h2 className="font-title text-title-lg">{ok}/{w.sensors.length} cảm biến ổn định</h2>
                  {ok < w.sensors.length && <StatusPill status="attention" label="Cần hiệu chuẩn" />}
                </Card>
                <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Chi tiết từng cảm biến</h2>
                  <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                    {w.sensors.map((s) => (
                      <div key={s.id} className="p-4 flex items-center gap-3 min-h-[72px]">
                        <div className="flex-1 min-w-0"><p className="font-title text-title-md">{s.label}</p><p className={s.ok ? 'font-label text-label-sm text-secondary-text' : 'font-label text-label-sm text-on-attention-surface'}>{s.note}</p></div>
                        {s.ok ? <StatusPill status="stable" label="Tốt" /> : <Button variant="outline" className="px-3" onClick={() => void cal.run(w.id, s.id)}>Hiệu chuẩn</Button>}
                      </div>))}
                  </div></section>
                <Button variant="soft" full icon="refresh" disabled={recheck.pending} onClick={() => void recheck.run()}>Chạy kiểm tra lại</Button>
              </>
            )
          }}
        </QueryBoundary>
      </main>
    </>
  )
}
