import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'

type Src = 'team' | 'old' | 'new'
const SRC: Record<Src, { label: string; cls: string }> = {
  team: { label: 'App team', cls: 'bg-soft-mint text-on-soft-mint' },
  old: { label: 'App trình diễn cũ', cls: 'bg-attention-surface text-on-attention-surface' },
  new: { label: 'Mới 18–19/12', cls: 'bg-ai-surface text-dark-ink border border-ai-border' },
}
const I = (to: string, icon: string, name: string, src: Src) => ({ to, icon, name, src })
/** Danh mục mọi tính năng của app, gom theo việc người dùng cần làm. Phần MRI (PUSO Brain) không trình diễn nên không liệt kê. */
const GROUPS: { title: string; items: ReturnType<typeof I>[] }[] = [
  { title: 'Khẩn cấp', items: [I('/emergency', 'emergency', 'SOS giữ 3 giây', 'team'), I('/emergency/case', 'record_voice_over', 'SOS bằng giọng nói, ca khẩn cấp hai tầng gọi 115', 'new'), I('/band/fall', 'elderly', 'Khi Bố bị té: rung đếm ngược 30 giây', 'new'), I('/emergency/medical-card', 'medical_information', 'Thẻ y tế khẩn cấp', 'team'), I('/nearby', 'local_hospital', 'Bệnh viện gần nhất theo GPS', 'old'), I('/train', 'medical_services', 'Luyện tập sơ cứu BE FAST, ép tim, nằm nghiêng', 'old'), I('/emergency/summary', 'summarize', 'Tóm tắt sự kiện cấp cứu', 'team')] },
  { title: 'Sức khỏe hằng ngày', items: [I('/home', 'home', 'Trang chủ', 'team'), I('/health', 'monitor_heart', 'Tổng quan sức khỏe và chỉ số', 'team'), I('/band', 'watch', 'Vòng tay: nhịp tim, đo điện tâm đồ 30 giây, nhiệt độ da', 'new'), I('/health/risk', 'shield', 'Nguy cơ đột quỵ và giải thích', 'team'), I('/profile/risk-profile', 'fact_check', 'Hồ sơ nguy cơ dài hạn 43 mục', 'new'), I('/alerts', 'notifications_active', 'Cảnh báo sức khỏe', 'team'), I('/quicklog', 'edit_note', 'Nhật ký nhanh có cảnh báo an toàn', 'old'), I('/health/manual', 'keyboard', 'Nhập chỉ số thủ công', 'team'), I('/ai', 'smart_toy', 'Trợ lý PUSO AI', 'team')] },
  { title: 'Thuốc', items: [I('/medications', 'medication', 'Trung tâm thuốc', 'team'), I('/careloop', 'notifications', 'CareLoop: giọng con cháu nhắc thuốc, báo khi quên', 'new'), I('/careloop/elder', 'elderly', 'Màn hình nút lớn cho Bố', 'new'), I('/rx', 'document_scanner', 'Chụp đơn thuốc, tự điền', 'new'), I('/rx/pill', 'pill', 'Viên thuốc này là gì?', 'new'), I('/medications/history', 'history', 'Lịch sử uống thuốc', 'team')] },
  { title: 'Gia đình', items: [I('/family', 'groups', 'Gia đình', 'team'), I('/nudges', 'chat', 'Lời nhắn gợi ý theo dữ liệu', 'old'), I('/careloop/caregiver', 'volunteer_activism', 'Người chăm sóc: việc trong ngày', 'new'), I('/careloop/voices', 'mic', 'Ghi giọng người thân', 'new'), I('/family/tasks', 'checklist', 'Việc chăm sóc chung', 'team'), I('/reports/family', 'description', 'Báo cáo sức khỏe gia đình', 'team')] },
  { title: 'Ăn uống và vận động', items: [I('/kitchen', 'restaurant', 'Bếp PUSO: nói một câu ghi bữa ăn', 'new'), I('/kitchen/tray', 'dinner_dining', 'Mâm cơm cả nhà', 'new'), I('/coach', 'sports_gymnastics', 'Tập cùng PUSO: camera đếm động tác', 'new'), I('/coach/steadi-30s', 'chair', 'Kiểm tra nguy cơ té ngã STEADI', 'new'), I('/workout', 'directions_run', 'Ghi buổi tập GPS, nhận xu', 'old'), I('/lifestyle', 'spa', 'Lối sống 6 trụ cột', 'team'), I('/plan', 'flag', 'Kế hoạch sức khỏe cá nhân', 'team'), I('/prevention', 'shield_with_heart', 'Chương trình phòng ngừa đột quỵ', 'team')] },
  { title: 'Phục hồi sau đột quỵ', items: [I('/recovery', 'healing', 'PUSO Recovery: vận động, luyện nói, trí nhớ, tâm trạng', 'new')] },
  { title: 'Bác sĩ và bệnh viện', items: [I('/council', 'groups', 'Hội đồng AI có bác sĩ duyệt', 'new'), I('/careloop/report', 'qr_code', 'Báo cáo 1 trang cho bác sĩ', 'new'), I('/care/hospitals', 'local_hospital', 'Tìm bệnh viện', 'team'), I('/care/doctors', 'stethoscope', 'Tìm bác sĩ', 'team'), I('/appointments', 'event', 'Lịch khám', 'team'), I('/records', 'folder_shared', 'Hồ sơ y tế hợp nhất', 'team'), I('/care/providers', 'link', 'Cơ sở y tế đã kết nối', 'team')] },
  { title: 'Học, xu và thiện nguyện', items: [I('/rewards', 'toll', 'Xu khỏe mạnh: thử thách, đổi quà, voucher', 'old'), I('/learn', 'school', 'Học cùng PUSO', 'new'), I('/give', 'volunteer_activism', 'Thiện nguyện', 'new'), I('/services', 'storefront', 'Dịch vụ: Premium, workshop, đặt cọc Band, chợ sức khỏe', 'old'), I('/eco', 'hub', 'Hệ sinh thái PUSO', 'new')] },
  { title: 'Thiết bị, quyền riêng tư, cài đặt', items: [I('/devices', 'watch', 'Quản lý thiết bị', 'team'), I('/settings/privacy', 'lock', 'Quyền riêng tư và đồng thuận', 'team'), I('/settings/accessibility', 'text_increase', 'Chữ lớn, tương phản cao', 'team'), I('/settings/subscription', 'card_membership', 'Gói dịch vụ', 'team'), I('/profile', 'person', 'Cá nhân', 'team')] },
]
export const FEATURE_COUNT = GROUPS.reduce((a, g) => a + g.items.length, 0)

export default function AllFeatures() {
  const [q, setQ] = useState(''); const [src, setSrc] = useState<Src | 'all'>('all')
  const match = (n: string) => n.toLowerCase().includes(q.trim().toLowerCase())
  return (
    <>
      <SubHeader title="Tất cả tính năng" subtitle={`${FEATURE_COUNT} tính năng trong một app`} back="/home" />
      <main className="px-page-margin flex flex-col gap-section">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tính năng…" aria-label="Tìm tính năng" className="min-h-[48px] rounded-full border border-border-subtle px-4 font-body text-body-lg bg-card-surface" />
        <div className="flex gap-2 overflow-x-auto">{(['all', 'team', 'old', 'new'] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSrc(s)} className={`shrink-0 min-h-[40px] px-3 rounded-full font-label text-label-md border ${src === s ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle'}`}>{s === 'all' ? 'Tất cả' : SRC[s].label}</button>))}</div>
        {GROUPS.map((g) => { const items = g.items.filter((i) => (src === 'all' || i.src === src) && match(i.name)); if (!items.length) return null
          return (
            <section key={g.title} className="flex flex-col gap-2"><h2 className="font-title text-title-lg">{g.title}</h2>
              <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{items.map((i) => (
                <li key={i.to}><Link to={i.to} className="flex items-center gap-3 p-3 min-h-[56px]"><Icon name={i.icon} className="text-primary-deep-teal" /><span className="flex-1 min-w-0 font-body text-body-md">{i.name}</span><span className={`font-label text-label-sm rounded-full px-2 py-0.5 shrink-0 ${SRC[i.src].cls}`}>{SRC[i.src].label}</span></Link></li>))}</ul>
            </section>) })}
      </main>
    </>
  )
}
