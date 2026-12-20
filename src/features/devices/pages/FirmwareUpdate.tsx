import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { QueryBoundary, EmptyState } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function FirmwareUpdate() {
  const nav = useNavigate(); const q = useSvc(['devices'], () => services.device.list())
  const upd = useAct(services.device.startFirmwareUpdate, { success: 'Đã cập nhật phần mềm (mô phỏng)' })
  const [confirm, setConfirm] = useState(false); const [pct, setPct] = useState<number | null>(null)
  const run = async (id: string) => {
    setConfirm(false)
    for (let i = 1; i <= 5; i++) { setPct(i * 20); await new Promise((r) => setTimeout(r, 250)) }
    await upd.run(id); setPct(null)
  }
  return (
    <>
      <SubHeader title="Cập nhật phần mềm" back="/devices" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(list) => {
          const w = list[0]
          if (!w) return <EmptyState icon="watch" title="Chưa có thiết bị nào" body="Hãy thêm PUSO Watch để theo dõi huyết áp, nhịp tim và giấc ngủ." action={<LinkButton to="/onboarding/watch" variant="soft" icon="add">Thêm thiết bị</LinkButton>} />
          if (!w.latestFirmware) return <Card tone="mint" className="flex items-center gap-3"><Icon name="check_circle" filled className="text-stable text-[1.75rem]" /><div><h2 className="font-title text-title-md">Đã là bản mới nhất</h2><p className="font-body text-body-md text-secondary-text">PUSO OS {w.firmware}</p></div></Card>
          const lowBattery = (w.batteryPct ?? 0) <= 30
          return (
            <>
              <Card className="flex flex-col gap-1"><div className="flex justify-between"><span className="px-2.5 py-1 rounded-full bg-soft-mint font-label text-label-sm text-on-soft-mint self-start">Bản mới khả dụng</span><span className="font-label text-label-md tabular-nums text-secondary-text">18,4 MB</span></div>
                <h2 className="font-title text-title-lg mt-2">PUSO OS {w.latestFirmware}</h2><p className="font-label text-label-md text-secondary-text">Phiên bản hiện tại: {w.firmware}</p></Card>
              <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Điểm mới trong bản cập nhật</h2>
                <ul className="flex flex-col gap-3">{['Cải thiện độ ổn định đo SpO₂ khi ngủ và giảm nhiễu chuyển động cổ tay.', 'Tối ưu thời lượng pin thêm khoảng 12 giờ sử dụng.'].map((t) => <li key={t} className="flex gap-2 font-body text-body-md"><Icon name="check_circle" className="text-stable text-[1.375rem] shrink-0" />{t}</li>)}</ul></section>
              <div className="bg-soft-mint rounded-lg p-3 flex gap-2 items-center"><Icon name="battery_charging_80" className="text-primary-deep-teal" /><p className="font-label text-label-md">Pin đồng hồ đạt {w.batteryPct}% (yêu cầu trên 30%)</p></div>
              {pct !== null && <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến trình cập nhật" className="h-2 rounded-full bg-border-subtle overflow-hidden"><div className="h-full bg-primary-deep-teal transition-all" style={{ width: `${pct}%` }} /></div>}
              <Button full disabled={lowBattery || pct !== null} onClick={() => setConfirm(true)}>{pct !== null ? `Đang cập nhật… ${pct}%` : lowBattery ? 'Cần sạc pin trên 30%' : 'Tải về và cài đặt ngay'}</Button>
              <ConfirmDialog open={confirm} title="Cập nhật phần mềm?" message="Đừng tắt Bluetooth hoặc tháo đồng hồ khỏi tay trong khi cập nhật. Đây là mô phỏng." confirmLabel="Cài đặt ngay" onConfirm={() => void run(w.id)} onCancel={() => setConfirm(false)} />
              <button type="button" className="sr-only" onClick={() => nav('/devices')}>Về quản lý thiết bị</button>
            </>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
