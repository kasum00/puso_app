import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useAct } from '@/hooks/useSvc'
import { services } from '@/services'

export default function PairingConfirmation() {
  const nav = useNavigate(); const pair = useAct(services.device.pairNew)
  return (
    <>
      <SubHeader title="Xác nhận ghép đôi" onBack={() => nav(-1)} />
      <main className="px-page-margin flex flex-col items-center text-center gap-section">
        <div className="w-24 h-24 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center mt-4"><Icon name="phonelink_lock" className="text-[3rem]" /></div>
        <div><p className="font-label text-label-lg text-secondary-text">Mã ghép đôi trên màn hình đồng hồ</p><p className="font-metric text-metric-lg text-primary-dark tabular-nums tracking-[0.15em]">482 910</p></div>
        <p className="font-body text-body-md text-secondary-text text-pretty">Kiểm tra xem dãy số này có trùng khớp với mã hiển thị trên PUSO Watch S2 • 8841 hay không.</p>
        <div className="w-full bg-card-surface border border-border-subtle rounded-xl p-4 flex justify-between"><span className="font-label text-label-md text-secondary-text">Số seri thiết bị</span><span className="font-label text-label-lg tabular-nums">PSW2-2026-8841</span></div>
        <div className="w-full flex flex-col gap-2"><Button full disabled={pair.pending} onClick={async () => { if (await pair.attempt()) nav('/devices/success') }}>Mã trùng khớp — Ghép đôi ngay</Button>
          <Button full variant="outline" onClick={() => nav('/devices/scan')}>Hủy và tìm lại</Button></div>
      </main>
    </>
  )
}
