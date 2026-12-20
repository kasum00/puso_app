import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { NICHE_IDEAS } from '../data'

const TILES = [
  { to: '/careloop', icon: 'medication', title: 'CareLoop thuốc', body: 'Giọng con cháu nhắc thuốc, leo thang 3 bậc, người chăm sóc xác nhận, báo cáo cho bác sĩ', tone: 'bg-[#E8F1FF] text-[#173B7A]' },
  { to: '/kitchen', icon: 'restaurant', title: 'Bếp PUSO', body: 'Nói một câu là ghi bữa ăn, nhu cầu tính từ hồ sơ từng người, mâm cơm cả nhà', tone: 'bg-[#FFF1E3] text-[#7A3B00]' },
  { to: '/coach', icon: 'sports_gymnastics', title: 'Tập cùng PUSO', body: 'Camera đếm động tác, nhắc bằng giọng Việt, bài STEADI đánh giá nguy cơ té ngã', tone: 'bg-[#E6F5F0] text-[#005235]' },
  { to: '/council', icon: 'groups', title: 'Hội đồng AI có bác sĩ', body: 'Agent chuyên môn, kiểm chứng chống bịa, bác sĩ duyệt trước khi gửi', tone: 'bg-[#F1ECFF] text-[#3D2385]' },
  { to: '/learn', icon: 'school', title: 'Học cùng PUSO', body: 'Bài 3 phút: BE FAST, dùng AI an toàn, chăm người dùng nhiều thuốc', tone: 'bg-[#FFF8D6] text-[#5C4A00]' },
  { to: '/give', icon: 'volunteer_activism', title: 'Thiện nguyện', body: 'Ý tưởng giúp cụ neo đơn: giọng nói, vòng tay, bữa ăn', tone: 'bg-[#FFEDEC] text-[#92001F]' },
]

export default function EcoHub() {
  return (
    <>
      <SubHeader title="Hệ sinh thái PUSO" subtitle="Một ứng dụng cho sức khỏe cả nhà" back="/home" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="grid grid-cols-2 gap-3">{TILES.map((t) => (
          <Link key={t.to} to={t.to} className={`rounded-2xl p-4 flex flex-col gap-2 min-h-[164px] ${t.tone}`}>
            <Icon name={t.icon} className="text-[2rem]" /><span className="font-title text-title-md">{t.title}</span><span className="font-label text-label-md opacity-80">{t.body}</span></Link>))}</section>
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Ngách nhỏ PUSO giải quyết</h2>
          <ul className="flex flex-col gap-2">{NICHE_IDEAS.map((n) => (
            <li key={n.id}><details className="bg-card-surface border border-border-subtle rounded-xl p-3"><summary className="cursor-pointer font-title text-title-md flex justify-between gap-2 min-h-[32px]">{n.title}<span className={`font-label text-label-sm rounded-full px-2 py-0.5 self-start shrink-0 ${n.status === 'demo' ? 'bg-stable-surface text-on-stable-surface' : 'bg-missing-surface text-on-missing-surface'}`}>{n.status === 'demo' ? 'Có trong app' : 'Lộ trình'}</span></summary>
              <p className="font-body text-body-md text-secondary-text mt-1">{n.problem}</p><p className="font-body text-body-md">{n.how}</p></details></li>))}</ul>
        </section>
      </main>
    </>
  )
}
