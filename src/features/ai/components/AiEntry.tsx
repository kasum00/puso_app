import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { useOnline } from '@/hooks/useOnline'

/** Thẻ lớn ở Trang chủ: lối vào PUSO AI nổi bật nhất màn hình. */
export function AiEntryCard() {
  const online = useOnline()
  return (
    <Link to="/ai" aria-label="Hỏi PUSO AI về đột quỵ" className="rounded-xl bg-primary-deep-teal text-white p-4 flex items-center gap-3 shadow-sm active:opacity-90">
      <span className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center shrink-0"><Icon name="auto_awesome" filled className="text-[1.75rem]" /></span>
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className="font-title text-title-lg">Hỏi PUSO AI</span>
        <span className="font-label text-label-md text-white/90 text-pretty">{online ? 'Tìm hiểu về đột quỵ, dấu hiệu BE-FAST, cách dự phòng. Trả lời từ tài liệu y khoa chính thức.' : 'Cần có Internet để dùng PUSO AI. Bạn đang ngoại tuyến.'}</span>
      </span>
      <Icon name="chevron_right" className="ml-auto text-[1.5rem] shrink-0" />
    </Link>
  )
}

const TAB_ROOTS = ['/home', '/health', '/family', '/care', '/profile']
/** Nút tròn nổi mở PUSO AI, chỉ ở 5 màn hình tab chính để không đè thanh nhập liệu của các màn khác. */
export function AiFab() {
  const { pathname } = useLocation()
  if (!TAB_ROOTS.includes(pathname)) return null
  return (
    <div className="fixed inset-x-0 bottom-[calc(var(--bottom-nav-h,64px)+12px)] max-w-[430px] mx-auto z-20 pointer-events-none flex justify-end px-4">
      <Link to="/ai" aria-label="Mở PUSO AI" className="pointer-events-auto h-14 pl-4 pr-5 rounded-full bg-primary-deep-teal text-white shadow-lg flex items-center gap-2 font-label text-label-lg active:opacity-90">
        <Icon name="auto_awesome" filled className="text-[1.5rem]" />Hỏi AI
      </Link>
    </div>
  )
}

/** Báo rõ khi mất mạng: PUSO AI không hoạt động ngoại tuyến. */
export function AiOfflineNotice() {
  const online = useOnline()
  if (online) return null
  return <div role="alert" className="bg-attention-surface text-on-attention-surface rounded-lg p-4 flex items-start gap-3"><Icon name="cloud_off" filled className="text-[1.375rem] mt-0.5" /><p className="font-body text-body-md text-pretty"><b>Bạn đang ngoại tuyến.</b> PUSO AI cần Internet để tìm trong tài liệu y khoa nên chưa trả lời được. Các chỉ số đã lưu vẫn xem được. Nếu khẩn cấp, hãy gọi 115.</p></div>
}
