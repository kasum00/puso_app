import { SubHeader } from '@/components/layout/AppHeader'
import { CHARITY } from '../data'

export default function Give() {
  return (
    <>
      <SubHeader title="Thiện nguyện cùng PUSO" subtitle="Ý tưởng giúp người cao tuổi neo đơn" back="/eco" />
      <main className="px-page-margin flex flex-col gap-section">
        <ul className="flex flex-col gap-3">{CHARITY.map((c) => (
          <li key={c.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-1">
            <div className="flex justify-between gap-2"><h2 className="font-title text-title-md">{c.title}</h2><span className={`font-label text-label-sm rounded-full px-2 py-0.5 self-start ${c.status === 'demo' ? 'bg-stable-surface text-on-stable-surface' : 'bg-missing-surface text-on-missing-surface'}`}>{c.status === 'demo' ? 'Có trong app' : 'Lộ trình'}</span></div>
            <p className="font-body text-body-md text-secondary-text">{c.problem}</p><p className="font-body text-body-md">{c.how}</p>
          </li>))}</ul>
        <p className="font-label text-label-sm text-secondary-text">Đây là các mô hình đề xuất. Chưa có quỹ, nhà tài trợ hay đối tác nào đã ký, nên app chưa nhận đóng góp hay quy đổi xu.</p>
      </main>
    </>
  )
}
