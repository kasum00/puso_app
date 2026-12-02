import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { useUi } from '@/stores/ui'

const faqs = [
  ['Cách đeo PUSO Watch để đo chính xác', 'Đeo sát cổ tay, cách xương cổ tay khoảng một ngón tay, dây vừa khít nhưng không siết. Giữ yên tay trong lúc đo.'],
  ['Xử lý khi đồng hồ mất kết nối hoặc ngoại tuyến', 'Bật Bluetooth, đưa đồng hồ lại gần điện thoại, kiểm tra pin. Nếu vẫn lỗi, vào Quản lý thiết bị để chạy chẩn đoán.'],
  ['Mời bố mẹ tham gia nhóm gia đình', 'Vào Gia đình → Thêm thành viên, nhập số điện thoại. Người thân cần đồng ý lời mời và tự chọn dữ liệu chia sẻ.'],
]
export default function HelpSupport() {
  const [text, setText] = useState(''); const [open, setOpen] = useState<string | null>(null); const toast = useUi((s) => s.showToast)
  const list = faqs.filter(([t]) => t.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <>
      <SubHeader title="Trợ giúp & Hỗ trợ" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <label className="relative block"><span className="sr-only">Tìm câu hỏi</span><Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-secondary-text" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tìm hướng dẫn" className="w-full min-h-[48px] pl-12 pr-4 rounded-full border border-border-subtle bg-card-surface font-body text-body-md outline-none focus:border-primary-deep-teal" /></label>
        <h2 className="font-title text-title-lg">Hướng dẫn thường gặp</h2>
        {list.length ? <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{list.map(([t, b]) => <li key={t}><button type="button" aria-expanded={open === t} onClick={() => setOpen(open === t ? null : t)} className="w-full p-4 flex items-center justify-between gap-3 min-h-[64px] text-left font-title text-title-md">{t}<Icon name={open === t ? 'expand_less' : 'chevron_right'} /></button>{open === t && <p className="px-4 pb-4 font-body text-body-md text-secondary-text">{b}</p>}</li>)}</ul> : <EmptyState icon="search_off" title="Không tìm thấy hướng dẫn" body="Hãy thử từ khóa khác hoặc liên hệ hỗ trợ." />}
        <section className="bg-soft-mint rounded-xl p-4 flex flex-col gap-2"><h2 className="font-title text-title-md">Liên hệ trực tiếp</h2><p className="font-label text-label-md">Tổng đài hỗ trợ kỹ thuật & sử dụng • Hoạt động 07:00 – 22:00 hằng ngày</p>
          <div className="grid grid-cols-2 gap-2"><a href="tel:19006868" className="min-h-[48px] rounded-full bg-primary-deep-teal text-white font-label text-label-lg flex items-center justify-center gap-1"><Icon name="call" className="text-[1.25rem]" />1900 6868</a><button type="button" onClick={() => toast('Trò chuyện hỗ trợ là mô phỏng trong prototype', 'info')} className="min-h-[48px] rounded-full bg-card-surface border border-primary-deep-teal text-primary-dark font-label text-label-lg flex items-center justify-center gap-1"><Icon name="chat" className="text-[1.25rem]" />Nhắn tin</button></div></section>
        <p className="font-label text-label-sm text-secondary-text">Trường hợp khẩn cấp, hãy gọi 115 hoặc dùng SOS; trợ giúp này không dành cho cấp cứu.</p>
        <LinkButton to="/emergency" variant="outline" full>Mở trang SOS khẩn cấp</LinkButton>
      </main>
    </>
  )
}
