import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'

export default function BluetoothScanning() {
  const nav = useNavigate(); const [scanning, setScanning] = useState(true); const [round, setRound] = useState(0)
  useEffect(() => { setScanning(true); const t = setTimeout(() => setScanning(false), 1800); return () => clearTimeout(t) }, [round])
  return (
    <>
      <SubHeader title="Tìm kiếm thiết bị" onBack={() => nav(-1)} />
      <main className="px-page-margin flex flex-col gap-section">
        <div className="flex flex-col items-center text-center gap-2 py-4" role="status" aria-live="polite">
          <div className="w-24 h-24 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name="bluetooth_searching" className="text-[48px]" /></div>
          <h2 className="font-title text-title-lg">{scanning ? 'Đang quét thiết bị ở gần...' : 'Đã quét xong'}</h2><p className="font-body text-body-md text-secondary-text">Giữ đồng hồ cách điện thoại dưới 1 mét.</p>
        </div>
        {!scanning && (
          <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Thiết bị đã tìm thấy (1)</h2>
            <div className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3">
              <Icon name="watch" className="text-primary-deep-teal text-[32px]" />
              <div className="flex-1"><p className="font-title text-title-md">PUSO Watch S2 • 8841</p><p className="font-label text-label-sm text-on-stable-surface">Tín hiệu mạnh • Sẵn sàng kết nối</p></div>
              <Button onClick={() => nav('/devices/pair')}>Chọn</Button></div></section>
        )}
        <div className="bg-missing-surface rounded-xl p-4 flex flex-col gap-1"><p className="font-title text-title-md">Không thấy đồng hồ của bạn?</p><p className="font-body text-body-md text-secondary-text">Kiểm tra pin đồng hồ hoặc bật lại Bluetooth.</p>
          <button type="button" onClick={() => setRound((r) => r + 1)} className="self-start font-label text-label-lg text-primary-dark min-h-[48px]">Quét lại</button></div>
      </main>
    </>
  )
}
