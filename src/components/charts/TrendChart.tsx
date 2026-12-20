import { useMemo, useState } from 'react'
import type { MetricPoint } from '@/types/domain'
import { useSimpleMode } from '@/hooks/useSimpleMode'

interface Props {
  data: MetricPoint[]
  unit: string
  /** Vùng nền cá nhân (baseline) hiển thị dưới dạng dải mờ */
  band?: [number, number]
  secondary?: boolean
  height?: number
  summary: string
  formatValue?: (p: MetricPoint) => string
  /** Biểu đồ đơn giản: một đường, ít nhãn, nét dày. Mặc định theo Chế độ đơn giản. */
  simple?: boolean
}
const W = 350, PAD = { l: 34, r: 8, t: 10, b: 22 }

/** Biểu đồ đường SVG tương tác (chạm/di chuột/phím mũi tên), có tóm tắt cho trình đọc màn hình. */
export function TrendChart({ data, unit, band, secondary: sec, height = 180, summary, formatValue, simple: simpleProp }: Props) {
  const simpleMode = useSimpleMode(); const simple = simpleProp ?? simpleMode; const secondary = sec && !simple
  const [sel, setSel] = useState<number>(data.length - 1)
  const [min, max] = useMemo(() => {
    const vals = data.flatMap((d) => (secondary && d.value2 !== undefined ? [d.value, d.value2] : [d.value]))
    const all = band ? [...vals, band[0], band[1]] : vals; const lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.15 || 1
    return [lo - pad, hi + pad]
  }, [data, secondary, band])
  const x = (i: number) => PAD.l + (data.length === 1 ? 0 : (i / (data.length - 1)) * (W - PAD.l - PAD.r))
  const y = (v: number) => PAD.t + (1 - (v - min) / (max - min)) * (height - PAD.t - PAD.b)
  const path = (k: 'value' | 'value2') => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y((d[k] ?? d.value) as number).toFixed(1)}`).join(' ')
  const ticks = simple ? [min + (max - min) * 0.85, min + (max - min) * 0.15] : [min + (max - min) * 0.85, min + (max - min) * 0.5, min + (max - min) * 0.15]
  const s = data[Math.min(sel, data.length - 1)]
  const label = formatValue ? formatValue(s) : secondary && s.value2 !== undefined ? `${s.value}/${s.value2}` : String(s.value)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setSel((v) => Math.max(0, v - 1))
    if (e.key === 'ArrowRight') setSel((v) => Math.min(data.length - 1, v + 1))
  }
  const step = simple ? Math.max(1, data.length - 1) : Math.max(1, Math.floor(data.length / 5))
  return (
    <div className="flex flex-col gap-2">
      <p className="font-label text-label-md text-secondary-text tabular-nums" aria-live="polite">{s.label}: <span className="text-dark-ink font-title">{label}</span> {unit}{s.source === 'manual' ? ' • Người dùng nhập' : ''}</p>
      <svg role="img" aria-label={summary} viewBox={`0 0 ${W} ${height}`} className="w-full h-auto" tabIndex={0} onKeyDown={onKey}>
        {band && <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(band[1])} height={Math.max(2, y(band[0]) - y(band[1]))} fill="#E6F5F0" />}
        {ticks.map((t) => (<g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#E2E8F0" /><text x={PAD.l - 4} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#526277">{Math.round(t * 10) / 10}</text></g>))}
        {secondary && <path d={path('value2')} fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinejoin="round" />}
        <path d={path('value')} fill="none" stroke="#087F75" strokeWidth={simple ? 4 : 2.5} strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) => (i % step === 0 || i === data.length - 1) && <text key={d.label} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="#526277">{d.label}</text>)}
        <line x1={x(sel)} x2={x(sel)} y1={PAD.t} y2={height - PAD.b} stroke="#087F75" strokeDasharray="3 3" opacity="0.5" />
        {data.map((d, i) => d.source === 'manual' && <circle key={`m${i}`} cx={x(i)} cy={y(d.value)} r="4.5" fill="#fff" stroke="#087F75" strokeWidth="2" data-testid="manual-point" />)}
        <circle cx={x(sel)} cy={y(s.value)} r="5" fill="#087F75" stroke="#fff" strokeWidth="2" />
        {secondary && s.value2 !== undefined && <circle cx={x(sel)} cy={y(s.value2)} r="4" fill="#94A3B8" stroke="#fff" strokeWidth="2" />}
        {data.map((_d, i) => (<rect key={i} x={x(i) - (W / data.length) / 2} y={0} width={W / data.length} height={height} fill="transparent" onClick={() => setSel(i)} onMouseEnter={() => setSel(i)} data-testid={`pt-${i}`} />))}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-label text-label-sm text-secondary-text">
        {band && <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-soft-mint border border-ai-border" />Vùng nền cá nhân</span>}
        {data.some((d) => d.source === 'manual') && <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-full border-2 border-primary-deep-teal bg-white" />Người dùng nhập</span>}
        {sec && simple && <span>Chỉ hiển thị tâm thu (chế độ đơn giản)</span>}
      </div>
    </div>
  )
}

export function Sparkline({ data, width = 96, height = 32, label }: { data: number[]; width?: number; height?: number; label: string }) {
  const min = Math.min(...data), max = Math.max(...data), r = max - min || 1
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${(i / (data.length - 1)) * width},${height - 2 - ((v - min) / r) * (height - 4)}`).join(' ')
  return <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="max-w-full"><path d={d} fill="none" stroke="#087F75" strokeWidth="2" strokeLinecap="round" /></svg>
}
