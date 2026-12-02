import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'

export default function ConnectWatch() {
  const nav = useNavigate()
  return (
    <>
      <SubHeader title="" onBack={() => nav(-1)} right={<button type="button" onClick={() => nav('/home')} className="font-label text-label-lg text-primary-dark min-h-[48px] px-2">Kết nối sau</button>} />
      <main className="px-page-margin flex flex-col items-center text-center gap-section flex-1">
        <div className="w-40 h-40 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center mt-6"><Icon name="watch" className="text-[5rem]" /></div>
        <span className="px-3 py-1 rounded-full bg-soft-mint text-on-soft-mint font-label text-label-md">PUSO Watch S2 • Sẵn sàng ghép đôi</span>
        <div className="flex flex-col gap-2"><h1 className="font-headline text-headline-lg">Kết nối PUSO Watch</h1>
          <p className="font-body text-body-lg text-secondary-text text-pretty">Đặt đồng hồ gần điện thoại và đảm bảo Bluetooth đã được bật để đồng bộ chỉ số sinh tồn tự động.</p></div>
        <p className="font-label text-label-md text-secondary-text flex items-center gap-2"><Icon name="bluetooth" className="text-[1.25rem]" />PUSO chỉ dùng Bluetooth để đồng bộ dữ liệu sức khỏe từ đồng hồ của bạn.</p>
        <p className="font-label text-label-sm text-secondary-text">Bản prototype mô phỏng việc ghép đôi — chưa kết nối Bluetooth thật.</p>
        <Button full className="mt-auto" onClick={() => nav('/devices/scan')}>Bắt đầu tìm đồng hồ</Button>
      </main>
    </>
  )
}
