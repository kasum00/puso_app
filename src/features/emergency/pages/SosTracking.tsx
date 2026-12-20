import { Link, useNavigate } from 'react-router-dom'
import { sosCopy } from '../copy'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function SosTracking() {
  const nav = useNavigate(); const q = useSvc(['emergency'], () => services.emergency.getEvent()); const done = useAct(services.emergency.complete)
  return (
    <>
      <header className="bg-urgent-surface px-page-margin pt-6 pb-4 flex items-center justify-between"><div className="flex items-center gap-3 text-on-urgent-surface"><Icon name="emergency" className="text-[2rem]" /><div><h1 className="font-title text-title-lg">SOS đang hoạt động</h1><p className="font-label text-label-md tabular-nums">Kích hoạt lúc {q.data?.startedAt || '08:36'}</p></div></div>
        <Link to="/emergency/medical-card" className="font-label text-label-lg text-on-urgent-surface underline min-h-[48px] inline-flex items-center">Thẻ y tế</Link></header>
      <main className="px-page-margin pt-4 flex flex-col gap-section">
        <QueryBoundary q={q}>{(e) => (
          <ol className="flex flex-col gap-4" aria-label={sosCopy.timeline}>
            {e.timeline.map((x, i) => (
              <li key={`${x.time}-${i}`} className="flex gap-3"><Icon name="check_circle" filled className="text-stable text-[1.75rem] shrink-0" /><div><p className="font-title text-title-md">{x.text}</p><p className="font-label text-label-md text-secondary-text tabular-nums">{x.time}</p></div></li>))}
            <li className="flex gap-3"><Icon name="radio_button_unchecked" className="text-missing-data text-[1.75rem] shrink-0" /><div><p className="font-title text-title-md">Kết nối tổng đài 115</p><p className="font-label text-label-md text-secondary-text">Chưa hỗ trợ trong bản demo — không có cuộc gọi hay điều phối nào được thực hiện</p></div></li>
          </ol>)}</QueryBoundary>
        <div role="note" className="bg-attention-surface text-on-attention-surface rounded-md p-3 font-label text-label-md flex gap-2"><Icon name="info" className="text-[1.25rem]" />Minh họa nguyên mẫu: chưa kết nối trực tiếp tổng đài cấp cứu 115 và không có lực lượng cấp cứu nào được điều động. Trong tình huống khẩn cấp thực tế, hãy gọi trực tiếp 115.</div>
        <a href="tel:115" className="inline-flex items-center justify-center gap-2 min-h-[56px] rounded-md bg-urgent text-on-urgent font-label text-label-lg"><Icon name="call" className="text-[1.375rem]" />Gọi trực tiếp 115</a>
        <Button variant="outline" full onClick={async () => { if (await done.attempt()) nav('/emergency/summary') }}>Tôi đã an toàn — Xem tóm tắt sự kiện</Button>
      </main>
    </>
  )
}
