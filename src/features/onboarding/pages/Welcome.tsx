import { LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { apiMode } from '@/services'

const points = [
  { icon: 'monitoring', title: 'Theo dõi liên tục & dễ hiểu', body: 'Huyết áp, nhịp tim, SpO₂ và giấc ngủ được giải thích rõ ràng.' },
  { icon: 'family_restroom', title: 'Đồng hành cùng cha mẹ từ xa', body: 'Nhận thông báo kịp thời khi người thân cần được quan tâm.' },
  { icon: 'verified_user', title: 'Riêng tư & minh bạch', body: 'Bạn toàn quyền kiểm soát ai được xem dữ liệu sức khỏe của mình.' },
]
export default function Welcome() {
  return (
    <main className="px-page-margin pt-12 pb-8 flex flex-col gap-section flex-1">
      <div className="flex items-center gap-3"><div className="w-12 h-12 rounded-lg bg-primary-deep-teal text-white flex items-center justify-center"><Icon name="ecg_heart" className="text-[1.75rem]" /></div>
        <div><p className="font-title text-title-lg leading-tight">PUSO</p><p className="font-label text-label-md text-secondary-text">Chăm sóc sức khỏe chủ động</p></div></div>
      <div className="flex flex-col gap-3"><h1 className="font-headline text-headline-lg text-balance">Hiểu rõ sức khỏe, an tâm mỗi ngày</h1>
        <p className="font-body text-body-lg text-secondary-text text-pretty">Theo dõi chỉ số sinh tồn từ thiết bị đeo, nhận cảnh báo sớm nguy cơ đột quỵ và kết nối chăm sóc cho cả gia đình.</p></div>
      <ul className="flex flex-col gap-4">{points.map((p) => (
        <li key={p.title} className="flex items-start gap-3"><div className="w-11 h-11 rounded-lg bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name={p.icon} className="text-[1.5rem]" /></div>
          <div><h2 className="font-title text-title-md">{p.title}</h2><p className="font-label text-label-md text-secondary-text">{p.body}</p></div></li>))}</ul>
      <div className="mt-auto flex flex-col gap-3">
        {apiMode === 'http' ? (<>
          <LinkButton to="/register" full>Bắt đầu thiết lập tài khoản</LinkButton>
          <LinkButton to="/login" variant="ghost" full>Tôi đã có tài khoản — Đăng nhập</LinkButton>
        </>) : <LinkButton to="/login" full>Đăng nhập bằng tài khoản mẫu</LinkButton>}
        <p className="font-label text-label-sm text-secondary-text text-center">PUSO hiện là bản mô phỏng (prototype), chưa phải thiết bị hay phần mềm y tế đã được xác nhận lâm sàng.</p>
      </div>
    </main>
  )
}
