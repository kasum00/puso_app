import { useCallback, useEffect, useState } from 'react'

/**
 * Đọc to bằng Web Speech API (SpeechSynthesis) có sẵn trong trình duyệt.
 * - Ưu tiên giọng tiếng Việt (vi-VN / vi). Nếu thiết bị không có, `hasVietnamese = false` và giao diện phải nói rõ điều đó
 *   (không giả vờ có giọng Việt) — trình duyệt có thể đọc bằng giọng mặc định với phát âm kém chính xác.
 * - Chỉ đọc khi người dùng chủ động bấm. Không tự đọc dữ liệu sức khỏe nhạy cảm.
 */
export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'
export const pickVietnamese = (voices: Pick<SpeechSynthesisVoice, 'lang' | 'name'>[]) =>
  voices.find((v) => v.lang?.toLowerCase() === 'vi-vn') ?? voices.find((v) => v.lang?.toLowerCase().startsWith('vi')) ?? null

export function useSpeech() {
  const supported = speechSupported()
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => (supported ? window.speechSynthesis.getVoices() : []))
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    if (!supported) return
    const synth = window.speechSynthesis
    const load = () => setVoices(synth.getVoices())
    load(); synth.addEventListener?.('voiceschanged', load)
    return () => { synth.removeEventListener?.('voiceschanged', load); synth.cancel() }
  }, [supported])
  const vi = pickVietnamese(voices) as SpeechSynthesisVoice | null
  const stop = useCallback(() => { if (supported) window.speechSynthesis.cancel(); setSpeaking(false) }, [supported])
  const speak = useCallback((text: string) => {
    if (!supported || !text.trim()) return false
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text); u.lang = 'vi-VN'; u.rate = 0.9
    if (vi) u.voice = vi
    u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false)
    setSpeaking(true); window.speechSynthesis.speak(u); return true
  }, [supported, vi])
  return { supported, hasVietnamese: !!vi, voiceName: vi?.name ?? null, speaking, speak, stop }
}
