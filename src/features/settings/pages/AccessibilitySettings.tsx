import { SubHeader } from '@/components/layout/AppHeader'
import { Switch } from '@/components/ui/Controls'
import { Card } from '@/components/ui/Card'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'
import { useState } from 'react'

export default function AccessibilitySettings() {
  const { largeText, highContrast, reducedMotion, setA11y } = useUi(); const [simple, setSimple] = useState(false); const [voice, setVoice] = useState(false)
  const size = largeText ? 'Lớn' : 'Tiêu chuẩn'
  return (
    <>
      <SubHeader title="Cài đặt trợ năng" back="/profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="flex flex-col gap-2"><h2 className="font-title text-title-md">Cỡ chữ hiển thị</h2><p className="font-label text-label-md text-secondary-text">Đang chọn: {size}</p>
          <div role="radiogroup" aria-label="Cỡ chữ" className="grid grid-cols-2 gap-2">{([['Tiêu chuẩn', false], ['Lớn', true]] as const).map(([l, v]) => <button key={l} type="button" role="radio" aria-checked={largeText === v} onClick={() => setA11y({ largeText: v })} className={cn('min-h-[56px] rounded-lg border font-title text-title-md', largeText === v ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}>{l}</button>)}</div>
          <Card tone="mint"><p className="font-body text-body-lg">Xem trước: Huyết áp sáng nay của bạn là 128/82 mmHg, cao hơn mức nền của bạn một chút.</p></Card></section>
        {[{ t: 'Chế độ đơn giản cho người lớn tuổi', d: 'Ưu tiên nút bấm lớn, giảm chi tiết phức tạp (bản prototype: chỉ lưu lựa chọn)', v: simple, s: setSimple }, { t: 'Tăng độ tương phản', d: 'Làm đậm viền thẻ và chữ chỉ số', v: highContrast, s: (v: boolean) => setA11y({ highContrast: v }) }, { t: 'Giảm chuyển động', d: 'Tắt hiệu ứng chuyển cảnh và hoạt ảnh', v: reducedMotion, s: (v: boolean) => setA11y({ reducedMotion: v }) }, { t: 'Đọc hướng dẫn bằng giọng nói', d: 'Đọc to kết quả đo và nhắc nhở (bản prototype: chưa phát âm thanh)', v: voice, s: setVoice }].map((r) => (
          <div key={r.t} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[72px]"><div className="flex-1"><p className="font-title text-title-md">{r.t}</p><p className="font-label text-label-md text-secondary-text">{r.d}</p></div><Switch checked={r.v} onChange={r.s} label={r.t} /></div>))}
      </main>
    </>
  )
}
