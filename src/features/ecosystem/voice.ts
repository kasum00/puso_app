import { loadClip } from './store'

/** Phát lời nhắc: ưu tiên bản ghi âm thật của người thân (IndexedDB), nếu chưa có thì đọc kịch bản bằng giọng máy tiếng Việt. */
export async function playReminder(medId: string, script: string): Promise<'clip' | 'tts' | 'none'> {
  const blob = await loadClip(medId)
  if (blob) {
    const url = URL.createObjectURL(blob); const a = new Audio(url)
    try { await a.play(); a.onended = () => URL.revokeObjectURL(url); return 'clip' } catch { URL.revokeObjectURL(url) }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(script); u.lang = 'vi-VN'; u.rate = 0.9
    const vi = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('vi')); if (vi) u.voice = vi
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); return 'tts'
  }
  return 'none'
}
export function say(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text); u.lang = 'vi-VN'; u.rate = 1
  const vi = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('vi')); if (vi) u.voice = vi
  window.speechSynthesis.cancel(); window.speechSynthesis.speak(u)
}

type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: unknown) => void) | null; onend: (() => void) | null }
/** Nhận giọng nói tiếng Việt bằng Web Speech API nếu trình duyệt có (Chrome). Không có thì trả về null để giao diện ẩn nút micro. */
export function makeRecognizer(): Rec | null {
  if (typeof window === 'undefined') return null
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }
  const C = W.SpeechRecognition ?? W.webkitSpeechRecognition; if (!C) return null
  const r = new C(); r.lang = 'vi-VN'; r.interimResults = false; r.maxAlternatives = 3; return r
}
/** "rồi", "uống rồi", "xong rồi", "đã uống" = xác nhận. */
export const isYes = (t: string) => /(rồi|xong|đã uống|uống rồi|ok|vâng|dạ)/i.test(t)
