import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { IconButton, LinkButton } from '@/components/ui/Button'
import { apiMode } from '@/services'
import { useChat } from '@/stores/chat'
import { AiOfflineNotice } from '@/features/ai/components/AiEntry'
import { useOnline } from '@/hooks/useOnline'
import { cn } from '@/utils/format'

export default function AiConversation() {
  const { messages, pending, send } = useChat(); const [text, setText] = useState(''); const online = useOnline(); const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [messages.length, pending])
  return (
    <>
      <SubHeader title="Phân tích từ PUSO AI" subtitle={`Hồ sơ của tôi • ${apiMode === 'http' ? new Date().toLocaleDateString('vi-VN') : '02/12/2026'}`} back="/ai" />
      <main className="px-page-margin flex flex-col gap-4 pb-20" aria-live="polite">
        <AiOfflineNotice />
        {messages.length === 0 && <div className="bg-missing-surface rounded-xl p-5 text-on-missing-surface font-body text-body-md">Chưa có hội thoại. Hãy đặt câu hỏi bên dưới hoặc chọn gợi ý ở màn hình PUSO AI.</div>}
        {messages.map((m) => (
          <div key={m.id} className={cn('flex flex-col gap-2 max-w-[92%]', m.role === 'user' ? 'self-end items-end' : 'self-start')}>
            {m.role === 'user' ? <p className="bg-primary-deep-teal text-white rounded-xl rounded-br-sm px-4 py-3 font-body text-body-md">{m.text}</p> : (
              <div className="bg-ai-surface border border-ai-border rounded-xl rounded-bl-sm p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-primary-dark"><Icon name="auto_awesome" filled className="text-[1.125rem]" /><span className="font-label text-label-sm">Tổng hợp từ dữ liệu PUSO</span><span className="ml-auto text-secondary-text font-label text-label-sm tabular-nums">{m.time}</span></div>
                <p className="font-body text-body-md text-pretty whitespace-pre-line">{m.text}</p>
                {m.links?.map((l) => <Link key={l.to} to={l.to} className="flex items-center justify-between bg-card-surface border border-border-subtle rounded-md px-3 min-h-[48px] font-label text-label-lg text-primary-dark">{l.label}<Icon name="chevron_right" className="text-[1.25rem]" /></Link>)}
              </div>)}
          </div>))}
        {pending && <div role="status" className="self-start bg-ai-surface border border-ai-border rounded-xl px-4 py-3 font-label text-label-md text-secondary-text">PUSO AI đang soạn câu trả lời…</div>}
        {messages.some((m) => m.role === 'ai') && <div className="flex flex-col gap-2"><p className="font-title text-title-md">Gợi ý bước tiếp theo</p><div className="flex gap-2 flex-wrap"><LinkButton to="/health/manual" variant="outline">Đo lại huyết áp chiều nay</LinkButton><LinkButton to="/care/doctors" variant="soft">Đặt lịch tư vấn</LinkButton></div></div>}
        <p className="font-label text-label-sm text-secondary-text">Đây là giải thích từ PUSO AI dựa trên dữ liệu theo dõi, không phải hồ sơ chẩn đoán y khoa từ bác sĩ.</p>
        <div ref={end} />
      </main>
      <form onSubmit={(e) => { e.preventDefault(); void send(text); setText('') }} className="fixed bottom-[var(--bottom-nav-h,0px)] inset-x-0 max-w-[430px] mx-auto bg-card-surface border-t border-border-subtle p-3 flex gap-2 z-30">
        <input aria-label="Hỏi thêm PUSO AI" value={text} onChange={(e) => setText(e.target.value)} placeholder="Hỏi thêm về chỉ số này..." className="flex-1 min-w-0 min-h-[48px] px-4 rounded-full border border-border-subtle bg-app-background font-body text-body-md outline-none focus:border-primary-deep-teal" />
        <IconButton icon="send" label="Gửi" type="submit" className="bg-primary-deep-teal text-white border-0 hover:bg-primary-dark" disabled={pending || !online} />
      </form>
    </>
  )
}
