import { useEffect, useRef, useState } from 'react'

/** Nút xanh phải GIỮ đủ thời gian mới hủy (AD-40: giữ nút xanh 2 giây), tránh hủy nhầm khi va chạm. */
export function HoldButton({ ms = 2000, onDone, label }: { ms?: number; onDone: () => void; label: string }) {
  const [p, setP] = useState(0); const start = useRef(0); const raf = useRef(0)
  const tick = (now: number) => { const v = Math.min(1, (now - start.current) / ms); setP(v); if (v >= 1) { onDone(); return } raf.current = requestAnimationFrame(tick) }
  const down = () => { start.current = performance.now(); raf.current = requestAnimationFrame(tick) }
  const up = () => { cancelAnimationFrame(raf.current); setP(0) }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  return (
    <button type="button" onPointerDown={down} onPointerUp={up} onPointerLeave={up} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down() }} onKeyUp={up}
      className="relative overflow-hidden w-full min-h-[64px] rounded-full bg-stable text-white font-title text-title-md select-none touch-none" aria-label={label}>
      <span className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${p * 100}%` }} />
      <span className="relative">{p > 0 ? `Giữ tiếp… ${Math.ceil((1 - p) * (ms / 1000))} giây` : label}</span>
    </button>
  )
}
