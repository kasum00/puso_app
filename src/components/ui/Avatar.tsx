import { useState } from 'react'
import { cn } from '@/utils/format'
/** Ảnh Stitch là URL từ xa; luôn có fallback chữ cái để không vỡ giao diện khi ngoại tuyến. */
export function Avatar({ name, src, size = 44, className }: { name: string; src?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false)
  const initials = name.split(' ').filter(Boolean).slice(-2).map((p) => p[0]).join('').toUpperCase()
  return (
    <span style={{ width: size, height: size }} className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-soft-mint text-primary-dark font-label text-label-md overflow-hidden border border-ai-border', className)}>
      {src && !broken ? <img src={src} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} /> : initials}
    </span>
  )
}
