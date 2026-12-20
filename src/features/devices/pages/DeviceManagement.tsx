import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary, NoticeBanner, EmptyState } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'

export default function DeviceManagement() {
  const q = useSvc(['devices'], () => services.device.list())
  const connect = useAct(services.device.connect, { success: 'Đã kết nối lại thiết bị (mô phỏng)' })
  const demo = useUi((s) => s.demoState)
  return (
    <>
      <SubHeader title="Quản lý thiết bị" back="/profile" right={<LinkButton to="/onboarding/watch" variant="soft" icon="add" className="min-h-[48px] px-3">Thêm</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        {demo === 'lowBattery' && <NoticeBanner tone="attention" icon="battery_alert" title="Pin đồng hồ thấp" body="Pin còn 12%. Hãy sạc để không gián đoạn theo dõi." />}
        <QueryBoundary q={q}>
          {(list) => {
            if (list.length === 0) return <EmptyState icon="watch" title="Chưa có thiết bị nào" body="Hãy thêm PUSO Watch để theo dõi huyết áp, nhịp tim và giấc ngủ." action={<LinkButton to="/onboarding/watch" variant="soft" icon="add">Thêm thiết bị</LinkButton>} />
            const [w, ...others] = list
            const lowBat = demo === 'lowBattery'
            const connected = demo === 'deviceDisconnected' ? false : w.connected
            return (
              <>
                <article className="bg-card-surface border border-border-subtle rounded-xl overflow-hidden">
                  <div className="p-4 flex items-center gap-3">
                    <div className="w-14 h-14 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name="watch" className="text-[2rem]" /></div>
                    <div className="flex-1 min-w-0"><h2 className="font-title text-title-md">{w.model}</h2><p className="font-label text-label-sm text-secondary-text tabular-nums">Đồng bộ {w.lastSyncLabel} • Pin {lowBat ? 12 : w.batteryPct}%</p></div>
                    <StatusPill status={connected ? 'stable' : 'missing'} label={connected ? 'Đang kết nối' : 'Ngắt kết nối'} />
                  </div>
                  <div className="divide-y divide-border-subtle border-t border-border-subtle">
                    <Link to="/devices/diagnostics" className="flex items-center gap-3 p-4 min-h-[56px]"><Icon name="troubleshoot" className="text-primary-deep-teal" /><span className="flex-1 font-body text-body-md">Kiểm tra & Chẩn đoán cảm biến</span><Icon name="chevron_right" className="text-secondary-text" /></Link>
                    <Link to="/devices/firmware" className="flex items-center gap-3 p-4 min-h-[56px]"><Icon name="system_update" className="text-primary-deep-teal" />
                      <span className="flex-1"><span className="font-body text-body-md block">{w.latestFirmware ? `Cập nhật phần mềm (${w.latestFirmware})` : `Phần mềm ${w.firmware}`}</span>
                        <span className="font-label text-label-sm text-primary-dark">{w.latestFirmware ? 'Có bản cập nhật mới' : 'Đã là bản mới nhất'}</span></span><Icon name="chevron_right" className="text-secondary-text" /></Link>
                  </div>
                </article>
                {others.length > 0 && <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Thiết bị khác</h2>
                  {others.map((d) => (
                    <div key={d.id} className="bg-missing-surface rounded-xl p-4 flex items-center gap-3">
                      <Icon name={d.connected ? 'bluetooth_connected' : 'bluetooth_disabled'} className="text-on-missing-surface text-[1.75rem]" />
                      <div className="flex-1"><p className="font-title text-title-md">{d.name}</p><p className="font-label text-label-sm text-on-missing-surface">{d.connected ? `Đang kết nối • Đồng bộ ${d.lastSyncLabel}` : `Ngắt kết nối • Đồng bộ lần cuối ${d.lastSyncLabel}`}</p></div>
                      {!d.connected && <Button variant="outline" className="px-3" disabled={connect.pending} onClick={() => void connect.run(d.id)}>Kết nối lại</Button>}
                    </div>))}
                </section>}
              </>
            )
          }}
        </QueryBoundary>
      </main>
    </>
  )
}
