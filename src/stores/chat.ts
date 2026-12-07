import { create } from 'zustand'
import { services } from '@/services'

export interface ChatMsg { id: string; role: 'user' | 'ai'; text: string; time: string; links?: { label: string; to: string }[] }
interface Chat { messages: ChatMsg[]; pending: boolean; send: (q: string) => Promise<void>; clear: () => void }
const now = () => '07:18'
export const useChat = create<Chat>((set, get) => ({
  messages: [], pending: false,
  send: async (q) => {
    if (!q.trim() || get().pending) return
    set((s) => ({ messages: [...s.messages, { id: `u${s.messages.length}`, role: 'user', text: q.trim(), time: now() }], pending: true }))
    try { const r = await services.ai.ask(q); set((s) => ({ messages: [...s.messages, { id: r.id, role: 'ai', text: r.text, time: now(), links: r.links }], pending: false })) }
    catch (e) {
      // AI_UNAVAILABLE là trạng thái trung thực của hệ thống (chưa có nhà cung cấp AI) — nói rõ, không giả làm câu trả lời.
      const unavailable = (e as { code?: string }).code === 'AI_UNAVAILABLE'
      const text = unavailable ? 'Trợ lý AI hiện chưa khả dụng. Nếu bạn đang gặp tình huống khẩn cấp, hãy gọi 115.' : 'Mình chưa thể trả lời lúc này. Vui lòng thử lại.'
      set((s) => ({ messages: [...s.messages, { id: `e${s.messages.length}`, role: 'ai', text, time: now() }], pending: false }))
    }
  },
  clear: () => set({ messages: [] }),
}))
