/**
 * Chế độ mock (Phase 39): hồ sơ nguy cơ chỉ trong bộ nhớ của tab; không có giá trị bịa sẵn — mọi biến bắt đầu "chưa có".
 * Đọc giấy tờ ở mock trả một bộ đề xuất cố định được ghi rõ là mô phỏng (không có mô hình nào chạy).
 */
import type { RiskProfileService } from '../interfaces'
import type { DocumentReadingInfo, RiskObservationInfo, RiskProfileInfo, RiskVarInfo } from '@/types/domain'
import { RISK_INPUT_COUNT, RISK_VARS, toCanonical, varByCode } from '@/features/riskprofile/catalog'

const obs: RiskObservationInfo[] = []
const readings = new Map<string, DocumentReadingInfo>()
let readingConsent = false
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const later = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), import.meta.env?.MODE === 'test' ? 0 : 150))
/** Chỉ dùng trong kiểm thử: xóa dữ liệu trong bộ nhớ. */
export function resetRiskProfileMock() { obs.length = 0; readings.clear(); readingConsent = false }

function view(): RiskProfileInfo {
  const vars: RiskVarInfo[] = RISK_VARS.map((v) => {
    const base = { no: v.no, code: v.code, value: null, unit: null, observedOn: null, origin: null, recordId: null }
    if (v.source === 'label') return { ...base, status: 'not_collected' }
    if (v.source === 'device_pending') return { ...base, status: 'awaiting_device' }
    const o = obs.filter((x) => x.varCode === v.code).sort((a, b) => b.observedOn.localeCompare(a.observedOn))[0]
    if (!o) return { ...base, status: 'missing' }
    return { ...base, status: o.valueCode === 'unknown' ? 'unknown' : 'provided', value: o.valueCode ?? o.valueNum, unit: o.unit, observedOn: o.observedOn, origin: o.source, recordId: o.recordId }
  })
  const inputs = vars.filter((v) => v.no <= RISK_INPUT_COUNT)
  const n = (s: RiskVarInfo['status']) => inputs.filter((v) => v.status === s).length
  return { inputs: { total: RISK_INPUT_COUNT, provided: n('provided'), unknown: n('unknown'), missing: n('missing'), awaitingDevice: n('awaiting_device') }, vars, disclaimer: 'Thông tin để bạn và bác sĩ tham khảo. PUSO không chẩn đoán và không đánh giá giá trị là tốt hay xấu.' }
}

function add(o: { varCode: string; valueNum?: number; valueCode?: string; unit?: string; observedOn?: string }, source: RiskObservationInfo['source'], recordId: string | null = null) {
  let valueNum: number | null = null; let unit: string | null = null; let originalValue: number | null = null; let originalUnit: string | null = null
  if (o.valueNum !== undefined) {
    const r = toCanonical(o.varCode, o.valueNum, o.unit)
    if (!r.ok) throw new Error(r.reason === 'unit' ? 'Đơn vị không được hỗ trợ.' : 'Giá trị nằm ngoài giới hạn nhập liệu.')
    valueNum = r.value; unit = r.unit
    if (o.unit && o.unit !== r.unit) { originalValue = o.valueNum; originalUnit = o.unit }
  }
  obs.push({ id: `ro-${obs.length + 1}`, varCode: o.varCode, valueNum, valueCode: o.valueCode ?? null, unit, originalValue, originalUnit, observedOn: o.observedOn ?? today(), source, recordId })
}

export const mockRiskProfile: RiskProfileService = {
  get: async () => later(view()),
  answer: async (items) => { for (const it of items) if (varByCode(it.varCode)?.source !== 'observation') throw new Error('Mục này không nhập được.'); items.forEach((it) => add(it, 'self_reported')); return later(view()) },
  history: async (varCode) => later(obs.filter((o) => o.varCode === varCode).reverse()),
  removeObservation: async (id) => { const i = obs.findIndex((o) => o.id === id); if (i >= 0) obs.splice(i, 1); return later(undefined) },
  explain: async (varCode) => later({ text: varByCode(varCode)?.explain ?? '', source: 'catalog' as const, disclaimer: 'Thông tin để bạn và bác sĩ tham khảo. PUSO không chẩn đoán.' }),
  readingConsentGranted: async () => later(readingConsent),
  grantReadingConsent: async () => { readingConsent = true; return later(undefined) },
  startReading: async (recordId) => {
    const r: DocumentReadingInfo = {
      id: `rd-${readings.size + 1}`, recordId, status: 'ready', model: { name: 'mô phỏng (không có mô hình)', version: '0' }, droppedCount: 0, failureReason: null,
      proposals: [
        { id: 'p0', varCode: 'lab_glucose', valueNum: 99, valueCode: null, unit: 'mg/dL', observedOn: '2026-12-01', evidence: 'Glucose 99 mg/dL', confidence: 'high', canonical: { value: 5.5, unit: 'mmol/L' } },
        { id: 'p1', varCode: 'lab_hba1c', valueNum: 5.9, valueCode: null, unit: '%', observedOn: '2026-12-01', evidence: 'HbA1c 5.9 %', confidence: 'medium', canonical: { value: 5.9, unit: '%' } },
        { id: 'p2', varCode: 'lab_ldl', valueNum: 3.1, valueCode: null, unit: 'mmol/L', observedOn: null, evidence: 'LDL-C 3.1', confidence: 'low', canonical: { value: 3.1, unit: 'mmol/L' } },
      ],
    }
    readings.set(r.id, r); return later(r)
  },
  reading: async (id) => { const r = readings.get(id); if (!r) throw new Error('Không tìm thấy lần đọc.'); return later(r) },
  confirmReading: async (id, items) => {
    const r = readings.get(id); if (!r || r.status !== 'ready') throw new Error('Lần đọc này đã đóng.')
    items.forEach((it) => add(it, 'document_extracted', r.recordId)); readings.set(id, { ...r, status: 'confirmed', proposals: [] }); return later({ added: items.length })
  },
  discardReading: async (id) => { const r = readings.get(id); if (r && r.status !== 'confirmed') readings.set(id, { ...r, status: 'discarded', proposals: [] }); return later(undefined) },
}
