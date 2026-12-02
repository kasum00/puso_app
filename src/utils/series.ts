import type { MetricKey, MetricPoint, Range } from '@/types/domain'

/** Bộ sinh số giả ngẫu nhiên xác định (deterministic) để biểu đồ luôn nhất quán giữa các màn hình. */
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)

export const rangeDays: Record<Range, number> = { '1d': 24, '7d': 7, '30d': 30, '90d': 90 }

function dayLabel(offsetFromToday: number): string {
  const d = new Date(2026, 11, 2) // 02/12/2026 — ngày demo cố định
  d.setDate(d.getDate() - offsetFromToday)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Chuỗi xu hướng; điểm cuối trùng giá trị đo mới nhất của người dùng. */
export function buildSeries(memberId: string, metric: MetricKey, range: Range, base: number, latest: number, spread: number, base2?: number, latest2?: number, spread2?: number): MetricPoint[] {
  const n = rangeDays[range]
  const rnd = mulberry32(hash(`${memberId}:${metric}:${range}`))
  const pts: MetricPoint[] = []
  for (let i = n - 1; i >= 0; i--) {
    const t = n === 1 ? 1 : 1 - i / (n - 1) // 0..1
    const drift = base + (latest - base) * t ** 2
    const v = i === 0 ? latest : Math.round((drift + (rnd() - 0.5) * 2 * spread) * 10) / 10
    const p: MetricPoint = { label: range === '1d' ? `${String(23 - i).padStart(2, '0')}:00` : dayLabel(i), value: v }
    if (base2 !== undefined && latest2 !== undefined) {
      const d2 = base2 + (latest2 - base2) * t ** 2
      p.value2 = i === 0 ? latest2 : Math.round((d2 + (rnd() - 0.5) * 2 * (spread2 ?? spread)) * 10) / 10
    }
    pts.push(p)
  }
  return pts
}
