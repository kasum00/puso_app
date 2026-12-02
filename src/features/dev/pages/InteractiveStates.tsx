import { SubHeader } from '@/components/layout/AppHeader'
import { EmptyState, ErrorState, LoadingState, NoticeBanner, OfflineBanner, SkeletonList } from '@/components/ui/States'
import { DEMO_STATES, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/Button'

/** Trang chỉ dành cho DEV: xem nhanh các trạng thái tương tác và bật chúng trên màn hình thật. */
export default function InteractiveStates() {
  const { demoState, setDemoState } = useUi()
  return (
    <>
      <SubHeader title="Trạng thái tương tác" subtitle="Chỉ dùng khi phát triển" back="/" />
      <main className="px-page-margin flex flex-col gap-section">
        <p className="font-body text-body-md text-secondary-text">Chọn một trạng thái để áp dụng cho các màn hình thật (Trang chủ, Sức khỏe, Gia đình…). Dữ liệu mô phỏng.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn trạng thái demo">{DEMO_STATES.map((s) => <Button key={s.id} variant={demoState === s.id ? 'primary' : 'outline'} aria-pressed={demoState === s.id} onClick={() => setDemoState(s.id)}>{s.label}</Button>)}</div>
        <h2 className="font-title text-title-md">Thành phần trạng thái</h2>
        <LoadingState /><SkeletonList rows={2} />
        <EmptyState title="Chưa có dữ liệu" body="Khi có dữ liệu mới, nội dung sẽ xuất hiện tại đây." />
        <ErrorState message="Không thể tải dữ liệu. Vui lòng thử lại." onRetry={() => undefined} />
        <OfflineBanner />
        <NoticeBanner tone="attention" icon="battery_alert" title="Pin đồng hồ yếu (12%)" body="Hãy sạc sớm để không gián đoạn theo dõi." />
        <NoticeBanner tone="missing" icon="sensors_off" title="Tín hiệu cảm biến kém" body="Điều chỉnh dây đeo và giữ yên tay để đo lại." />
        <NoticeBanner tone="urgent" icon="lock" title="Không có quyền truy cập" body="Người thân chưa chia sẻ dữ liệu này với bạn." />
      </main>
    </>
  )
}
