/**
 * Tập cùng PUSO: đếm động tác và nhắc lỗi từ 33 điểm khớp (MediaPipe Pose Landmarker, chạy NGAY TRÊN MÁY, video không rời thiết bị).
 * Ngưỡng ở đây là ngưỡng HÌNH HỌC để nhận ra tư thế (đứng/ngồi, tay lên/xuống), không phải ngưỡng y khoa.
 * Bảng chuẩn duy nhất là của CDC STEADI (30-Second Chair Stand), trích nguyên văn.
 */
export interface Pt { x: number; y: number; z?: number; visibility?: number }
export const L = { lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28 } as const

export const angle = (a: Pt, b: Pt, c: Pt) => {
  const v1 = [a.x - b.x, a.y - b.y]; const v2 = [c.x - b.x, c.y - b.y]
  const d = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]); if (!d) return 0
  return (Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / d))) * 180) / Math.PI
}
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const vis = (p: Pt | undefined) => !!p && (p.visibility ?? 1) > 0.5

/** Tỷ lệ đùi/cẳng chân theo trục dọc: đứng ≈ 1, ngồi (đùi nằm ngang, nhìn thẳng hay nhìn nghiêng) ≈ 0–0,4. */
export function standRatio(lm: Pt[]) {
  const side = (h: Pt, k: Pt, a: Pt) => { const shin = Math.abs(a.y - k.y); return shin > 1e-3 ? (k.y - h.y) / shin : NaN }
  const r = [vis(lm[L.lHip]) && vis(lm[L.lKnee]) && vis(lm[L.lAnk]) ? side(lm[L.lHip], lm[L.lKnee], lm[L.lAnk]) : NaN,
    vis(lm[L.rHip]) && vis(lm[L.rKnee]) && vis(lm[L.rAnk]) ? side(lm[L.rHip], lm[L.rKnee], lm[L.rAnk]) : NaN].filter((x) => !Number.isNaN(x))
  return r.length ? r.reduce((a, b) => a + b, 0) / r.length : NaN
}
/** Góc thân so với phương thẳng đứng (độ). */
export function trunkLean(lm: Pt[]) { const s = mid(lm[L.lSh], lm[L.rSh]); const h = mid(lm[L.lHip], lm[L.rHip]); return (Math.atan2(Math.abs(s.x - h.x), Math.abs(h.y - s.y)) * 180) / Math.PI }
/** Hai cổ tay ở trước ngực (khoanh tay) theo hướng dẫn STEADI. */
export function armsCrossed(lm: Pt[]) { const c = mid(lm[L.lSh], lm[L.rSh]); const w = dist(lm[L.lSh], lm[L.rSh]) || 0.1; return dist(lm[L.lWr], c) < 1.1 * w && dist(lm[L.rWr], c) < 1.1 * w }
export const shoulderAbduction = (lm: Pt[], side: 'l' | 'r') => side === 'l' ? angle(lm[L.lHip], lm[L.lSh], lm[L.lEl]) : angle(lm[L.rHip], lm[L.rSh], lm[L.rEl])

export type ExerciseKind = 'chair_stand' | 'sit_to_stand' | 'arm_raise' | 'squat'
export interface Counter { kind: ExerciseKind; phase: 'down' | 'up' | 'unknown'; reps: number; cues: string[]; peakL: number; peakR: number; armsOk: boolean }
export const newCounter = (kind: ExerciseKind): Counter => ({ kind, phase: 'unknown', reps: 0, cues: [], peakL: 0, peakR: 0, armsOk: true })

/** Một bước cập nhật theo khung hình. Trả về sự kiện để giao diện đọc to (đếm số, nhắc lỗi). */
export function step(c: Counter, lm: Pt[]): { c: Counter; rep?: number; cue?: string } {
  const n: Counter = { ...c, cues: c.cues }
  if (c.kind === 'arm_raise') {
    const a = shoulderAbduction(lm, 'l'); const b = shoulderAbduction(lm, 'r')
    n.peakL = Math.max(c.peakL, a); n.peakR = Math.max(c.peakR, b)
    const up = Math.max(a, b) > 80; const down = Math.max(a, b) < 30
    if (up && c.phase !== 'up') { n.phase = 'up'; return { c: n } }
    if (down && c.phase === 'up') { n.phase = 'down'; n.reps = c.reps + 1; return { c: n, rep: n.reps } }
    if (c.phase === 'unknown' && down) n.phase = 'down'
    return { c: n }
  }
  const r = standRatio(lm); if (Number.isNaN(r)) return { c: n, cue: 'Lùi ra xa để camera thấy cả hông, gối và cổ chân' }
  const standing = r > 0.75; const sitting = r < 0.45
  if (c.kind === 'chair_stand' && !armsCrossed(lm) && c.armsOk) { n.armsOk = false; return { c: n, cue: 'Khoanh hai tay trước ngực, không chống tay' } }
  if (standing && c.phase !== 'up') {
    n.phase = 'up'
    if (c.phase === 'down') { n.reps = c.reps + 1; const lean = trunkLean(lm); return { c: n, rep: n.reps, cue: lean > 25 ? 'Đứng thẳng hẳn người lên' : undefined } }
    return { c: n }
  }
  if (sitting && c.phase !== 'down') { n.phase = 'down'; return { c: n } }
  return { c: n }
}

/** CDC STEADI — 30-Second Chair Stand: "A below average score indicates a risk for falls". Giá trị là ngưỡng "dưới trung bình" (điểm < ngưỡng). */
export const STEADI_CHAIR_STAND: { from: number; to: number; men: number; women: number }[] = [
  { from: 60, to: 64, men: 14, women: 12 }, { from: 65, to: 69, men: 12, women: 11 }, { from: 70, to: 74, men: 12, women: 10 },
  { from: 75, to: 79, men: 11, women: 10 }, { from: 80, to: 84, men: 10, women: 9 }, { from: 85, to: 89, men: 8, women: 8 }, { from: 90, to: 94, men: 7, women: 4 },
]
export const STEADI_SOURCE = 'CDC STEADI. Assessment: 30-Second Chair Stand (Centers for Disease Control and Prevention)'
export function steadiResult(score: number, age: number, sex: 'male' | 'female', usedArms: boolean) {
  if (usedArms) return { score: 0, below: true, cut: undefined, text: 'Theo STEADI, phải chống tay để đứng dậy thì ghi 0 điểm. Nên trao đổi với bác sĩ về nguy cơ té ngã.' }
  const row = STEADI_CHAIR_STAND.find((r) => age >= r.from && age <= r.to)
  if (!row) return { score, below: undefined, cut: undefined, text: 'STEADI chỉ có bảng tham chiếu cho tuổi 60–94.' }
  const cut = sex === 'male' ? row.men : row.women; const below = score < cut
  return { score, below, cut, text: below ? `${score} lần, dưới mức trung bình của nhóm ${row.from}–${row.to} tuổi (< ${cut}). STEADI coi đây là dấu hiệu nguy cơ té ngã: nên trao đổi với bác sĩ.` : `${score} lần, không thấp hơn mức trung bình của nhóm ${row.from}–${row.to} tuổi (ngưỡng ${cut}).` }
}
