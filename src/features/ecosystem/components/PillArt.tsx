/** Hình vỉ/hộp thuốc vẽ bằng SVG khi chưa có ảnh thật; ảnh thật do người nhà chụp sẽ thay thế. */
export function PillArt({ name, dose, shape, tint, photo, size = 'md' }: { name: string; dose: string; shape: 'round' | 'oval'; tint: string; photo?: string; size?: 'md' | 'xl' }) {
  const h = size === 'xl' ? 'h-56' : 'h-24'
  if (photo) return <img src={photo} alt={`Ảnh vỉ thuốc ${name}`} className={`${h} w-full object-cover rounded-xl border border-border-subtle`} />
  const cells = Array.from({ length: 10 }, (_, i) => i)
  return (
    <svg viewBox="0 0 320 170" role="img" aria-label={`Vỉ thuốc ${name} ${dose}`} className={`${h} w-full rounded-xl`} style={{ background: tint }}>
      <rect x="18" y="16" width="284" height="138" rx="18" fill="#dfe5ea" stroke="#b7c2cc" />
      {cells.map((i) => { const cx = 52 + (i % 5) * 54; const cy = 56 + Math.floor(i / 5) * 58; return (
        <g key={i}><ellipse cx={cx} cy={cy} rx={shape === 'round' ? 18 : 22} ry={shape === 'round' ? 18 : 13} fill="#f8fafc" stroke="#9aa7b4" />
          <ellipse cx={cx} cy={cy} rx={shape === 'round' ? 12 : 16} ry={shape === 'round' ? 12 : 8} fill={i < 3 ? '#e2e8f0' : '#ffffff'} stroke="#cbd5e1" /></g>) })}
      <rect x="18" y="128" width="284" height="26" rx="0" fill="#087F75" opacity=".92" />
      <text x="160" y="146" textAnchor="middle" fontFamily="Be Vietnam Pro, sans-serif" fontWeight="600" fontSize="15" fill="#fff">{name} {dose}</text>
    </svg>
  )
}
