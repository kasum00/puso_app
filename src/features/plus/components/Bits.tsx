import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'

/** Nhãn nguồn gốc tính năng để Ban giám khảo thấy rõ đâu là dữ liệu mô phỏng. */
export function Tag({ tone = 'demo', children }: { tone?: 'demo' | 'research' | 'ok' | 'warn'; children: ReactNode }) {
  const t = { demo: 'bg-missing-surface text-on-missing-surface', research: 'bg-ai-surface text-dark-ink border border-ai-border', ok: 'bg-stable-surface text-on-stable-surface', warn: 'bg-attention-surface text-on-attention-surface' }[tone]
  return <span className={`font-label text-label-sm rounded-full px-2 py-0.5 self-start shrink-0 ${t}`}>{children}</span>
}
export function Tile({ to, icon, title, body, tone = 'bg-card-surface border border-border-subtle' }: { to: string; icon: string; title: string; body: string; tone?: string }) {
  return (
    <Link to={to} className={`rounded-xl p-4 flex items-center gap-3 min-h-[72px] ${tone}`}>
      <span className="w-11 h-11 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center shrink-0"><Icon name={icon} /></span>
      <span className="flex-1 min-w-0"><span className="block font-title text-title-md">{title}</span><span className="block font-label text-label-md text-secondary-text">{body}</span></span>
      <Icon name="chevron_right" />
    </Link>
  )
}
export function Note({ children }: { children: ReactNode }) {
  return <p className="font-label text-label-sm text-secondary-text">{children}</p>
}
/** Câu an toàn chung (App G): chỉ hướng dẫn gọi 115, không tư vấn thuốc. */
export function SafetyLine() {
  return <p className="font-label text-label-md text-on-urgent-surface bg-urgent-surface rounded-lg p-3">Nếu méo mặt, yếu tay chân, nói khó, đau ngực, khó thở hoặc ngất: gọi <a href="tel:115" className="underline font-bold">115</a> ngay. PUSO hỗ trợ theo dõi, không thay thế bác sĩ.</p>
}
export function Spark({ data, color = '#087F75', h = 40, w = 160 }: { data: number[]; color?: string; h?: number; w?: number }) {
  const mx = Math.max(...data), mn = Math.min(...data), r = mx - mn || 1
  const pts = data.map((y, i) => `${(i * w) / (data.length - 1)},${h - 4 - ((y - mn) / r) * (h - 8)}`).join(' ')
  return <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={pts} /></svg>
}
