/**
 * Cấu hình nhập chỉ số thủ công.
 *
 * Hai lớp kiểm tra tách biệt:
 * 1. VALIDATION KỸ THUẬT (`validateManual`): kiểu số, đơn vị, khoảng giá trị có thể đo được về mặt vật lý,
 *    thời điểm đo hợp lệ. Sai → không cho lưu.
 * 2. GHI CHÚ THAM KHẢO (`referenceNote`): số đo hợp lệ nhưng nằm ngoài khoảng thường gặp. KHÔNG phải chẩn đoán,
 *    không chặn lưu; chỉ gợi ý đo lại / liên hệ y tế nếu kèm triệu chứng. Ngưỡng là khoảng tham khảo chung,
 *    cần được đội ngũ lâm sàng duyệt trước khi phát hành (Clinical Governance — DOCX mục XLV).
 */
import type { ManualMeasurement, ManualMetric } from '@/types/domain'

/** Thời điểm "hiện tại" của bản demo (cố định để dữ liệu nhất quán). */
export const DEMO_NOW = '2026-12-02T08:40'
/** "Bây giờ" của form nhập tay: giờ thật (múi giờ thiết bị) ở chế độ máy chủ, mốc demo cố định ở mock. */
export const nowLocal = (): string => { if (import.meta.env.VITE_API_MODE !== 'http') return DEMO_NOW; const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }
export const MAX_BACKDATE_DAYS = 90

export interface ManualInput { value: number; value2?: number; pulse?: number; measuredAt: string; context?: ManualMeasurement['context']; note?: string }
type Range = { min: number; max: number; decimals: number; label: string }

export const MANUAL_METRICS: Record<ManualMetric, { label: string; short: string; unit: string; icon: string; primary: Range; secondary?: Range; pulse?: Range }> = {
  bloodPressure: { label: 'Huyết áp', short: 'Huyết áp', unit: 'mmHg', icon: 'monitor_heart', primary: { min: 60, max: 260, decimals: 0, label: 'Tâm thu' }, secondary: { min: 30, max: 160, decimals: 0, label: 'Tâm trương' }, pulse: { min: 30, max: 220, decimals: 0, label: 'Nhịp tim đi kèm' } },
  glucose: { label: 'Đường huyết', short: 'Đường huyết', unit: 'mmol/L', icon: 'water_drop', primary: { min: 1, max: 35, decimals: 1, label: 'Đường huyết' } },
  weight: { label: 'Cân nặng', short: 'Cân nặng', unit: 'kg', icon: 'monitor_weight', primary: { min: 20, max: 300, decimals: 1, label: 'Cân nặng' } },
  temperature: { label: 'Nhiệt độ cơ thể', short: 'Nhiệt độ', unit: '°C', icon: 'thermostat', primary: { min: 34, max: 43, decimals: 1, label: 'Nhiệt độ' } },
  heartRate: { label: 'Nhịp tim', short: 'Nhịp tim', unit: 'bpm', icon: 'favorite', primary: { min: 30, max: 220, decimals: 0, label: 'Nhịp tim' } },
  spo2: { label: 'SpO₂ (máy kẹp ngón tay)', short: 'SpO₂', unit: '%', icon: 'pulmonology', primary: { min: 70, max: 100, decimals: 0, label: 'SpO₂' } },
  sleep: { label: 'Thời lượng ngủ', short: 'Giấc ngủ', unit: 'phút', icon: 'bedtime', primary: { min: 30, max: 960, decimals: 0, label: 'Thời lượng ngủ' } },
}
export const MANUAL_ORDER: ManualMetric[] = ['bloodPressure', 'glucose', 'weight', 'temperature', 'heartRate', 'spo2', 'sleep']
export const isManualMetric = (s: string | null | undefined): s is ManualMetric => !!s && s in MANUAL_METRICS

const decimalsOf = (n: number) => (String(n).split('.')[1] ?? '').length
const daysBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000

/** Trả về lỗi theo trường; rỗng = hợp lệ. Dùng chung cho form (UI) và service (chống bỏ qua UI). */
export function validateManual(metric: ManualMetric, i: ManualInput, now = nowLocal()): Partial<Record<'value' | 'value2' | 'pulse' | 'measuredAt' | 'note', string>> {
  const cfg = MANUAL_METRICS[metric]; const e: Partial<Record<'value' | 'value2' | 'pulse' | 'measuredAt' | 'note', string>> = {}
  const check = (k: 'value' | 'value2' | 'pulse', v: number | undefined, r: Range, required: boolean) => {
    if (v === undefined || Number.isNaN(v)) { if (required) e[k] = `Vui lòng nhập ${r.label.toLowerCase()}`; return }
    if (!Number.isFinite(v)) { e[k] = 'Giá trị phải là số'; return }
    if (decimalsOf(v) > r.decimals) { e[k] = r.decimals === 0 ? `${r.label} phải là số nguyên` : `${r.label} tối đa ${r.decimals} chữ số thập phân`; return }
    if (v < r.min || v > r.max) e[k] = `${r.label} cần trong khoảng ${fmtNum(r.min)}–${fmtNum(r.max)} ${k === 'pulse' ? 'bpm' : cfg.unit}`
  }
  check('value', i.value, cfg.primary, true)
  if (cfg.secondary) check('value2', i.value2, cfg.secondary, true)
  if (cfg.pulse) check('pulse', i.pulse, cfg.pulse, false)
  if (metric === 'bloodPressure' && !e.value && !e.value2 && i.value2 !== undefined && i.value <= i.value2) e.value = 'Tâm thu phải lớn hơn tâm trương'
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(i.measuredAt ?? '') || Number.isNaN(new Date(i.measuredAt).getTime())) e.measuredAt = 'Thời điểm đo không hợp lệ'
  else if (i.measuredAt > now) e.measuredAt = 'Thời điểm đo không thể ở tương lai'
  else if (daysBetween(i.measuredAt, now) > MAX_BACKDATE_DAYS) e.measuredAt = `Chỉ nhập số đo trong ${MAX_BACKDATE_DAYS} ngày gần đây`
  if ((i.note ?? '').length > 200) e.note = 'Ghi chú tối đa 200 ký tự'
  return e
}

export type RefTone = 'info' | 'attention'
/** Ghi chú tham khảo (KHÔNG phải đánh giá y khoa). Trả về null khi nằm trong khoảng thường gặp. */
export function referenceNote(m: Pick<ManualMeasurement, 'metric' | 'value' | 'value2' | 'context'>): { tone: RefTone; text: string } | null {
  const seek = 'Nếu kèm đau đầu dữ dội, tức ngực, khó thở, méo miệng, yếu tay chân hoặc nói khó, hãy gọi 115 hoặc dùng SOS ngay.'
  switch (m.metric) {
    case 'bloodPressure':
      if (m.value >= 180 || (m.value2 ?? 0) >= 120) return { tone: 'attention', text: `Số đo cao hơn nhiều so với khoảng thường gặp. Hãy ngồi nghỉ 5 phút và đo lại. ${seek}` }
      if (m.value < 90 || (m.value2 ?? 99) < 60) return { tone: 'info', text: 'Số đo thấp hơn khoảng thường gặp. Hãy đo lại khi ngồi yên; nếu chóng mặt hoặc mệt nhiều, hãy liên hệ cơ sở y tế.' }
      return null
    case 'spo2': return m.value < 92 ? { tone: 'attention', text: `SpO₂ thấp hơn khoảng thường gặp. Kiểm tra lại máy kẹp và đo lại khi tay ấm, ngồi yên. ${seek}` } : null
    case 'temperature': return m.value >= 38 ? { tone: 'info', text: 'Nhiệt độ cao hơn khoảng thường gặp. Theo dõi thêm và liên hệ cơ sở y tế nếu kéo dài hoặc kèm triệu chứng khác.' } : m.value < 35.5 ? { tone: 'info', text: 'Nhiệt độ thấp hơn khoảng thường gặp. Hãy đo lại bằng nhiệt kế đã kiểm tra.' } : null
    case 'glucose': return m.value < 3.9 ? { tone: 'attention', text: 'Đường huyết thấp hơn khoảng thường gặp. Nếu run tay, vã mồ hôi hoặc lú lẫn, hãy xử trí theo hướng dẫn của bác sĩ và liên hệ y tế.' } : m.value > 13.9 ? { tone: 'attention', text: 'Đường huyết cao hơn nhiều so với khoảng thường gặp. Hãy liên hệ bác sĩ điều trị để được hướng dẫn.' } : null
    case 'heartRate': return m.value > 120 || m.value < 45 ? { tone: 'info', text: 'Nhịp tim khi nghỉ nằm ngoài khoảng thường gặp. Hãy nghỉ ngơi và đo lại; liên hệ y tế nếu kèm triệu chứng.' } : null
    default: return null
  }
}

export const fmtNum = (n: number) => String(n).replace('.', ',')
export function fmtManualValue(m: Pick<ManualMeasurement, 'metric' | 'value' | 'value2'>): string {
  if (m.metric === 'bloodPressure') return `${m.value}/${m.value2}`
  if (m.metric === 'sleep') return `${Math.floor(m.value / 60)}g ${String(m.value % 60).padStart(2, '0')}p`
  return fmtNum(m.value)
}
export const unitOf = (metric: ManualMetric) => (metric === 'sleep' ? '' : MANUAL_METRICS[metric].unit)
/** "2026-12-02T07:15" → "02/12 • 07:15" (kèm "Hôm nay" nếu cùng ngày demo) */
export function fmtMeasuredAt(iso: string, now = nowLocal()): string {
  const [d, t] = iso.split('T'); const [, mo, da] = d.split('-')
  return `${d === now.slice(0, 10) ? 'Hôm nay' : `${da}/${mo}`} • ${t}`
}
export const contextLabel: Record<NonNullable<ManualMeasurement['context']>, string> = { fasting: 'Lúc đói', postMeal: 'Sau ăn 2 giờ', random: 'Bất kỳ' }
