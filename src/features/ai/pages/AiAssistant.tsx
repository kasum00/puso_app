import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { IconButton } from '@/components/ui/Button'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { useChat } from '@/stores/chat'

const suggestions = ['Sức khỏe hôm nay của tôi thế nào?', 'Vì sao huyết áp của tôi thay đổi?', 'Tôi cần làm gì hôm nay?', 'Sức khỏe của bố gần đây thế nào?']
export default function AiAssistant() {
  const nav = useNavigate(); const send = useChat((s) => s.send); const [text, setText] = useState('')
  const v = useSvc(['latest', 'self'], () => services.health.getLatest('self'))
  const ask = (q: string) => { void send(q); nav('/ai/conversation') }
  return (
    <>
      <SubHeader title="PUSO AI" back="/home" right={<span className="px-3 py-1 rounded-full bg-soft-mint font-label text-label-sm text-on-soft-mint">Của tôi & Gia đình</span>} />
      <main className="px-page-margin flex flex-col gap-section">
        <Card tone="ai" className="flex flex-col gap-3">
          <div className="flex items-center justify-between"><p className="font-label text-label-md text-secondary-text">{apiMode === 'http' ? 'Chỉ số gần nhất' : 'Tổng hợp sáng nay • 02/12'}</p>{apiMode !== 'http' && <span className="font-label text-label-sm bg-soft-mint text-on-soft-mint px-2 py-0.5 rounded-full">Giải thích AI</span>}</div>
          {apiMode === 'http' ? <p className="font-body text-body-lg text-pretty">Trợ lý AI chỉ trả lời khi có nhà cung cấp mô hình đã được duyệt; hiện chưa có. Các chỉ số của bạn nằm ở mục Sức khỏe.</p> : <p className="font-body text-body-lg text-pretty">Chào Minh Anh, các chỉ số của bạn đang ổn định. Huyết áp sáng nay tăng nhẹ lên {v.data?.sys ?? 128}/{v.data?.dia ?? 82} mmHg và số bước đi bộ giảm 12% trong 5 ngày qua.</p>}
          <div className="flex gap-2 flex-wrap">
            {(apiMode !== 'http' || v.data?.have?.bp) && <Link to="/health/vitals/bloodPressure" className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-full bg-card-surface border border-ai-border font-label text-label-md"><Icon name="monitor_heart" className="text-[1.125rem] text-primary-deep-teal" />{v.data?.sys ?? 128}/{v.data?.dia ?? 82} mmHg</Link>}
            {(apiMode !== 'http' || v.data?.have?.hr) && <Link to="/health/vitals/heartRate" className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-full bg-card-surface border border-ai-border font-label text-label-md"><Icon name="favorite" className="text-[1.125rem] text-primary-deep-teal" />{v.data?.hr ?? 72} bpm</Link>}</div>
        </Card>
        <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Bạn muốn tìm hiểu điều gì?</h2>
          <div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{suggestions.map((s) => (
            <button key={s} type="button" onClick={() => ask(s)} className="w-full text-left flex items-center justify-between gap-2 p-4 min-h-[56px] font-body text-body-md hover:bg-app-background cursor-pointer">{s}<Icon name="arrow_forward" className="text-primary-deep-teal text-[1.25rem]" /></button>))}</div></section>
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) ask(text) }} className="flex items-center gap-2">
          <input aria-label="Nhập câu hỏi về sức khỏe" value={text} onChange={(e) => setText(e.target.value)} placeholder="Hỏi về chỉ số hoặc người thân..." className="flex-1 min-w-0 min-h-[48px] px-4 rounded-full border border-border-subtle bg-card-surface font-body text-body-md outline-none focus:border-primary-deep-teal" />
          <IconButton icon="send" label="Gửi câu hỏi" type="submit" className="bg-primary-deep-teal text-white border-0 hover:bg-primary-dark" />
        </form>
        <p className="font-label text-label-sm text-secondary-text">Nội dung do PUSO AI tổng hợp từ dữ liệu đo ({apiMode === 'http' ? 'hiện chưa có mô hình nên không có câu trả lời' : 'phản hồi mô phỏng có kiểm soát'}), không thay thế tư vấn hoặc chẩn đoán của bác sĩ.</p>
      </main>
    </>
  )
}
