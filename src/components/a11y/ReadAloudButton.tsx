import { Icon } from '@/components/ui/Icon'
import { useSpeech } from '@/hooks/useSpeech'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'

/** Nút Đọc to / Dừng. Chỉ hiện khi người dùng bật "Đọc bằng giọng nói" trong Trợ năng. Không bao giờ tự đọc. */
export function ReadAloudButton({ text, label = 'Đọc to', className }: { text: string; label?: string; className?: string }) {
  const on = useUi((s) => s.voiceGuidance); const { supported, speaking, speak, stop } = useSpeech()
  if (!on) return null
  if (!supported) return <p className="font-label text-label-sm text-secondary-text">Trình duyệt này không hỗ trợ đọc to.</p>
  return (
    <button type="button" onClick={() => (speaking ? stop() : speak(text))} aria-pressed={speaking}
      className={cn('inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-full border border-border-subtle bg-card-surface font-label text-label-lg text-primary-dark self-start', className)}>
      <Icon name={speaking ? 'stop_circle' : 'volume_up'} className="text-[1.25rem]" />{speaking ? 'Dừng đọc' : label}
    </button>
  )
}
