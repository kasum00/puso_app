import { SubHeader } from '@/components/layout/AppHeader'
import { Switch } from '@/components/ui/Controls'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { useSpeech } from '@/hooks/useSpeech'
import { TEXT_SCALES, useUi } from '@/stores/ui'
import { cn } from '@/utils/format'

const SAMPLE = 'Huyết áp sáng nay của bạn là 128 trên 82 mi-li-mét thủy ngân, cao hơn mức nền của bạn một chút. Hãy ngồi nghỉ 5 phút rồi đo lại.'

export default function AccessibilitySettings() {
  const { textScale, highContrast, reducedMotion, simpleMode, voiceGuidance, setA11y } = useUi()
  const speech = useSpeech()
  const toggles = [
    { t: 'Chế độ đơn giản', d: 'Ít chi tiết hơn, chữ và nút lớn, biểu đồ đơn giản. Cảnh báo, quyền riêng tư và SOS luôn được giữ.', v: simpleMode, s: (v: boolean) => setA11y({ simpleMode: v }) },
    { t: 'Tăng độ tương phản', d: 'Chữ đậm màu hơn, viền dày, liên kết gạch chân, trạng thái có khung viền', v: highContrast, s: (v: boolean) => setA11y({ highContrast: v }) },
    { t: 'Giảm chuyển động', d: 'Tắt hiệu ứng chuyển cảnh và hoạt ảnh', v: reducedMotion, s: (v: boolean) => setA11y({ reducedMotion: v }) },
  ]
  return (
    <>
      <SubHeader title="Cài đặt trợ năng" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="flex flex-col gap-2" aria-labelledby="ts-title">
          <h2 id="ts-title" className="font-title text-title-md">Cỡ chữ hiển thị</h2>
          <div role="radiogroup" aria-label="Cỡ chữ" className="grid grid-cols-3 gap-2">
            {TEXT_SCALES.map((x, i) => (
              <button key={x.id} type="button" role="radio" aria-checked={textScale === x.id} onClick={() => setA11y({ textScale: x.id })}
                className={cn('min-h-[64px] rounded-lg border flex flex-col items-center justify-center gap-0.5 px-1', textScale === x.id ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}>
                <span aria-hidden className="font-title" style={{ fontSize: `${1 + i * 0.25}rem` }}>A</span><span className="font-label text-label-md">{x.label}</span>
              </button>))}
          </div>
          <Card tone="mint"><p className="font-body text-body-lg">Xem trước: Huyết áp sáng nay của bạn là 128/82 mmHg, cao hơn mức nền của bạn một chút.</p></Card>
        </section>

        {toggles.map((r) => (
          <div key={r.t} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[72px]"><div className="flex-1 min-w-0"><p className="font-title text-title-md">{r.t}</p><p className="font-label text-label-md text-secondary-text">{r.d}</p></div><Switch checked={r.v} onChange={r.s} label={r.t} /></div>))}

        <section className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3" aria-labelledby="voice-title">
          <div className="flex items-center gap-3"><div className="flex-1 min-w-0"><p id="voice-title" className="font-title text-title-md">Đọc to bằng giọng nói</p>
            <p className="font-label text-label-md text-secondary-text">Hiện nút "Đọc to" ở kết quả đo, cảnh báo và nhắc thuốc. Chỉ đọc khi bạn bấm.</p></div>
            <Switch checked={voiceGuidance} onChange={(v) => { if (!v) speech.stop(); setA11y({ voiceGuidance: v }) }} label="Đọc to bằng giọng nói" disabled={!speech.supported} /></div>
          <p role="status" className={cn('font-label text-label-md flex gap-2 rounded-md p-2', !speech.supported || !speech.hasVietnamese ? 'bg-missing-surface text-on-missing-surface' : 'bg-soft-mint text-on-soft-mint')}>
            <Icon name={speech.supported && speech.hasVietnamese ? 'check_circle' : 'info'} className="text-[1.25rem] shrink-0" />
            {!speech.supported ? 'Trình duyệt này không hỗ trợ đọc to.'
              : speech.hasVietnamese ? `Đã tìm thấy giọng tiếng Việt trên thiết bị: ${speech.voiceName}.`
              : 'Thiết bị chưa có giọng đọc tiếng Việt. Trình duyệt sẽ dùng giọng mặc định nên phát âm có thể không chính xác. Bạn có thể cài giọng tiếng Việt trong cài đặt hệ thống.'}
          </p>
          {speech.supported && (
            <button type="button" onClick={() => (speech.speaking ? speech.stop() : speech.speak(SAMPLE))} aria-pressed={speech.speaking}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-md border border-border-subtle font-label text-label-lg text-primary-dark">
              <Icon name={speech.speaking ? 'stop_circle' : 'volume_up'} className="text-[1.25rem]" />{speech.speaking ? 'Dừng đọc' : 'Nghe thử'}</button>)}
        </section>
        <p className="font-label text-label-sm text-secondary-text">Các tùy chọn chỉ lưu trên thiết bị này, không chứa dữ liệu sức khỏe.</p>
      </main>
    </>
  )
}
