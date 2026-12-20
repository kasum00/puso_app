/** Bản sao danh mục 43 biến của backend (backend/src/modules/risk-profile/catalog.ts). src/tests/risk-profile.test.tsx kiểm tra hai bản giống hệt nhau. */
/**
 * Phase 39: the 43 variables of the long-term risk list ("Nguy cơ dài hạn", owner's PDF, 18/12/2026), in the owner's order.
 * Items 1–39 are inputs; 40–43 are training LABELS and are never asked from the person. Items 18–35 are time series.
 *
 * `bounds` are TECHNICAL limits that only catch typing mistakes (a wrong unit, a missing decimal point). They are not
 * clinical thresholds and nothing in PUSO calls a value normal, high or low from them.
 */
export type RiskGroup = 'demographics' | 'history' | 'labs_body' | 'wearable' | 'movement_lifestyle' | 'medications' | 'labels'

/** Where a variable's value comes from. Only `observation` variables are written through this module. */
export type RiskSource =
  | 'account' // users.birth_date / users.sex
  | 'observation' // risk_profile_observations (self report, a document read on the device owner's servers, a provider import)
  | 'derived' // arithmetic on other stored values (BMI)
  | 'measurements' // health_measurements (band, cuff, manual)
  | 'lifestyle' // lifestyle entries (Phase 32–36)
  | 'device_pending' // needs the band data path of Phase 40
  | 'label' // research label: never collected in the app

export type RiskInput =
  | { kind: 'yesno' }
  | { kind: 'code'; options: readonly string[] }
  | { kind: 'num'; unit: string; altUnits?: Readonly<Record<string, number>>; bounds: readonly [number, number]; decimals: number }

export interface RiskVar {
  no: number
  code: string
  label: string
  group: RiskGroup
  source: RiskSource
  /** For `observation` variables only. */
  input?: RiskInput
  /** For `measurements` variables: metric code(s) in health_measurements (blood pressure: value = systolic, value2 = diastolic). */
  metric?: string
  /** Plain description of what the variable is. It never interprets a person's value. */
  explain: string
}

const YESNO = { kind: 'yesno' } as const
/** mg/dL → mmol/L divisors (molar mass based, not clinical): glucose 18.016; cholesterol 38.67; triglycerides 88.57. */
const GLU = { 'mg/dL': 18.016 } as const
const CHOL = { 'mg/dL': 38.67 } as const
const TG = { 'mg/dL': 88.57 } as const

export const RISK_VARS: readonly RiskVar[] = Object.freeze([
  { no: 1, code: 'age', label: 'Tuổi', group: 'demographics', source: 'account', explain: 'Tính từ ngày sinh trong tài khoản.' },
  { no: 2, code: 'sex', label: 'Giới tính', group: 'demographics', source: 'account', explain: 'Giới tính sinh học khai trong tài khoản.' },
  { no: 3, code: 'hx_hypertension', label: 'Tiền sử tăng huyết áp', group: 'history', source: 'observation', input: YESNO, explain: 'Bác sĩ từng chẩn đoán bạn bị tăng huyết áp hay chưa.' },
  { no: 4, code: 'hx_stroke_tia', label: 'Tiền sử đột quỵ hoặc cơn thiếu máu não thoáng qua (TIA)', group: 'history', source: 'observation', input: YESNO, explain: 'Bạn từng bị đột quỵ hoặc cơn thiếu máu não thoáng qua được bác sĩ xác nhận hay chưa.' },
  { no: 5, code: 'hx_cardiovascular', label: 'Tiền sử bệnh tim mạch', group: 'history', source: 'observation', input: YESNO, explain: 'Ví dụ bệnh mạch vành, suy tim, nhồi máu cơ tim đã được chẩn đoán.' },
  { no: 6, code: 'hx_af_arrhythmia', label: 'Rung nhĩ hoặc rối loạn nhịp tim', group: 'history', source: 'observation', input: YESNO, explain: 'Bác sĩ từng nói bạn có rung nhĩ hoặc rối loạn nhịp tim hay chưa.' },
  { no: 7, code: 'hx_diabetes', label: 'Tiền sử đái tháo đường', group: 'history', source: 'observation', input: YESNO, explain: 'Bác sĩ từng chẩn đoán bạn bị đái tháo đường (tiểu đường) hay chưa.' },
  { no: 8, code: 'hx_kidney', label: 'Tiền sử bệnh thận', group: 'history', source: 'observation', input: YESNO, explain: 'Ví dụ bệnh thận mạn đã được chẩn đoán.' },
  { no: 9, code: 'fhx_stroke', label: 'Người thân ruột thịt từng bị đột quỵ', group: 'history', source: 'observation', input: YESNO, explain: 'Cha, mẹ, anh chị em ruột từng bị đột quỵ hay chưa.' },
  { no: 10, code: 'lab_glucose', label: 'Đường huyết', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'mmol/L', altUnits: GLU, bounds: [0.5, 60], decimals: 1 }, explain: 'Lượng đường (glucose) trong máu, thường ghi trên phiếu xét nghiệm sinh hóa máu.' },
  { no: 11, code: 'lab_hba1c', label: 'HbA1c', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: '%', bounds: [2, 25], decimals: 1 }, explain: 'Phản ánh mức đường huyết trung bình trong khoảng 2–3 tháng gần đây.' },
  { no: 12, code: 'lab_total_chol', label: 'Cholesterol toàn phần', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'mmol/L', altUnits: CHOL, bounds: [0.5, 30], decimals: 2 }, explain: 'Tổng lượng cholesterol trong máu, nằm trong nhóm xét nghiệm mỡ máu.' },
  { no: 13, code: 'lab_ldl', label: 'LDL-cholesterol', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'mmol/L', altUnits: CHOL, bounds: [0.1, 25], decimals: 2 }, explain: 'Một thành phần của cholesterol, nằm trong nhóm xét nghiệm mỡ máu.' },
  { no: 14, code: 'lab_hdl', label: 'HDL-cholesterol', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'mmol/L', altUnits: CHOL, bounds: [0.1, 10], decimals: 2 }, explain: 'Một thành phần của cholesterol, nằm trong nhóm xét nghiệm mỡ máu.' },
  { no: 15, code: 'lab_triglycerides', label: 'Triglyceride', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'mmol/L', altUnits: TG, bounds: [0.1, 60], decimals: 2 }, explain: 'Một loại chất béo trong máu, nằm trong nhóm xét nghiệm mỡ máu.' },
  { no: 16, code: 'bmi', label: 'Chỉ số khối cơ thể (BMI)', group: 'labs_body', source: 'derived', explain: 'Tính bằng cân nặng (kg) chia bình phương chiều cao (m), từ chiều cao trong hồ sơ và cân nặng gần nhất.' },
  { no: 17, code: 'waist_cm', label: 'Vòng eo', group: 'labs_body', source: 'observation', input: { kind: 'num', unit: 'cm', bounds: [30, 250], decimals: 1 }, explain: 'Số đo vòng bụng ngang rốn, tính bằng cm.' },
  { no: 18, code: 'heart_rate', label: 'Nhịp tim', group: 'wearable', source: 'measurements', metric: 'heart_rate', explain: 'Số nhịp tim mỗi phút, đo bằng vòng tay hoặc máy đo.' },
  { no: 19, code: 'hrv', label: 'Biến thiên nhịp tim (HRV)', group: 'wearable', source: 'measurements', metric: 'hrv', explain: 'Mức dao động khoảng cách giữa các nhịp tim, đo bằng vòng tay.' },
  { no: 20, code: 'sbp', label: 'Huyết áp tâm thu', group: 'wearable', source: 'measurements', metric: 'blood_pressure', explain: 'Số trên của kết quả đo huyết áp.' },
  { no: 21, code: 'dbp', label: 'Huyết áp tâm trương', group: 'wearable', source: 'measurements', metric: 'blood_pressure', explain: 'Số dưới của kết quả đo huyết áp.' },
  { no: 22, code: 'ecg_finding', label: 'Kết luận điện tâm đồ (ECG)', group: 'wearable', source: 'observation', input: { kind: 'code', options: ['reported_normal', 'reported_af', 'reported_other'] }, explain: 'Vòng PUSO không đo điện tâm đồ. Mục này ghi lại kết luận do bác sĩ viết trên phiếu điện tâm đồ của bạn.' },
  { no: 23, code: 'spo2', label: 'SpO₂ (độ bão hòa oxy máu)', group: 'wearable', source: 'measurements', metric: 'spo2', explain: 'Tỉ lệ oxy trong máu, đo bằng cảm biến quang ở vòng tay.' },
  { no: 24, code: 'resp_rate', label: 'Nhịp thở', group: 'wearable', source: 'device_pending', explain: 'Số lần thở mỗi phút. Cần dữ liệu từ vòng tay PUSO.' },
  { no: 25, code: 'skin_temp', label: 'Nhiệt độ da', group: 'wearable', source: 'measurements', metric: 'temperature', explain: 'Nhiệt độ bề mặt da ở cổ tay, đo bằng cảm biến nhiệt của vòng tay.' },
  { no: 26, code: 'accelerometer', label: 'Gia tốc kế', group: 'movement_lifestyle', source: 'device_pending', explain: 'Dữ liệu chuyển động từ cảm biến gia tốc của vòng tay.' },
  { no: 27, code: 'gyroscope', label: 'Con quay hồi chuyển', group: 'movement_lifestyle', source: 'device_pending', explain: 'Dữ liệu xoay của cổ tay từ cảm biến con quay của vòng tay.' },
  { no: 28, code: 'steps', label: 'Số bước chân', group: 'movement_lifestyle', source: 'measurements', metric: 'steps', explain: 'Số bước đi mỗi ngày.' },
  { no: 29, code: 'pa_intensity', label: 'Cường độ hoạt động thể chất', group: 'movement_lifestyle', source: 'measurements', metric: 'active_minutes', explain: 'Số phút vận động trong ngày.' },
  { no: 30, code: 'gait', label: 'Dáng đi', group: 'movement_lifestyle', source: 'device_pending', explain: 'Đặc điểm bước đi suy ra từ cảm biến chuyển động của vòng tay.' },
  { no: 31, code: 'sleep', label: 'Thời lượng và chất lượng giấc ngủ', group: 'movement_lifestyle', source: 'measurements', metric: 'sleep_duration', explain: 'Thời gian ngủ mỗi đêm và thời gian ngủ sâu.' },
  { no: 32, code: 'smoking', label: 'Hút thuốc', group: 'movement_lifestyle', source: 'observation', input: { kind: 'code', options: ['never', 'former', 'current'] }, explain: 'Tình trạng hút thuốc lá hiện tại của bạn.' },
  { no: 33, code: 'alcohol', label: 'Sử dụng rượu bia', group: 'movement_lifestyle', source: 'observation', input: { kind: 'code', options: ['none', 'occasional', 'regular'] }, explain: 'Mức độ uống rượu bia thường ngày của bạn.' },
  { no: 34, code: 'diet', label: 'Chế độ ăn uống', group: 'movement_lifestyle', source: 'lifestyle', explain: 'Lấy từ các bữa ăn và thói quen ăn uống bạn ghi trong mục Lối sống.' },
  { no: 35, code: 'pa_habit', label: 'Mức độ hoạt động thể chất', group: 'movement_lifestyle', source: 'observation', input: { kind: 'code', options: ['low', 'moderate', 'high'] }, explain: 'Bạn tự đánh giá mức vận động thường ngày.' },
  { no: 36, code: 'med_antihypertensive', label: 'Đang dùng thuốc điều trị tăng huyết áp', group: 'medications', source: 'observation', input: YESNO, explain: 'Bạn có đang dùng thuốc hạ huyết áp theo đơn của bác sĩ không.' },
  { no: 37, code: 'med_anticoagulant', label: 'Đang dùng thuốc chống đông máu', group: 'medications', source: 'observation', input: YESNO, explain: 'Bạn có đang dùng thuốc chống đông máu theo đơn của bác sĩ không.' },
  { no: 38, code: 'med_lipid', label: 'Đang dùng thuốc điều trị rối loạn mỡ máu', group: 'medications', source: 'observation', input: YESNO, explain: 'Bạn có đang dùng thuốc hạ mỡ máu theo đơn của bác sĩ không.' },
  { no: 39, code: 'med_diabetes', label: 'Đang dùng thuốc điều trị đái tháo đường', group: 'medications', source: 'observation', input: YESNO, explain: 'Bạn có đang dùng thuốc hạ đường huyết hoặc insulin theo đơn của bác sĩ không.' },
  { no: 40, code: 'label_incident_stroke', label: 'Có/không xảy ra đột quỵ mới', group: 'labels', source: 'label', explain: 'Nhãn dùng cho nghiên cứu, không hỏi trong ứng dụng.' },
  { no: 41, code: 'label_onset_date', label: 'Thời điểm xảy ra đột quỵ', group: 'labels', source: 'label', explain: 'Nhãn dùng cho nghiên cứu, không hỏi trong ứng dụng.' },
  { no: 42, code: 'label_stroke_type', label: 'Loại đột quỵ', group: 'labels', source: 'label', explain: 'Nhãn dùng cho nghiên cứu, không hỏi trong ứng dụng.' },
  { no: 43, code: 'label_followup', label: 'Thời gian theo dõi', group: 'labels', source: 'label', explain: 'Nhãn dùng cho nghiên cứu, không hỏi trong ứng dụng.' },
] satisfies RiskVar[])

export const RISK_INPUT_COUNT = 39
export const OBSERVATION_VARS = RISK_VARS.filter((v) => v.source === 'observation')
export const OBSERVATION_CODES = OBSERVATION_VARS.map((v) => v.code) as readonly string[]
export const varByCode = (code: string): RiskVar | undefined => RISK_VARS.find((v) => v.code === code)
export const YESNO_VALUES = ['yes', 'no', 'unknown'] as const

/** Codes a document can carry: history, labs, waist, ECG conclusion and medications. Lifestyle answers are the person's own and are never read from paper. */
export const DOCUMENT_CODES = OBSERVATION_VARS.filter((v) => v.group !== 'movement_lifestyle').map((v) => v.code) as readonly string[]

export type CanonicalResult = { ok: true; value: number; unit: string } | { ok: false; reason: 'unit' | 'bounds' | 'not_numeric' }

/** Converts a numeric value to the variable's canonical unit, rounds to its decimals and checks the technical bounds. */
export function toCanonical(code: string, value: number, unit?: string | null): CanonicalResult {
  const v = varByCode(code)
  if (!v?.input || v.input.kind !== 'num') return { ok: false, reason: 'not_numeric' }
  const inp = v.input
  let x = value
  if (unit && unit !== inp.unit) {
    const div = inp.altUnits?.[unit]
    if (!div) return { ok: false, reason: 'unit' }
    x = value / div
  }
  const p = 10 ** inp.decimals
  x = Math.round(x * p) / p
  if (!Number.isFinite(x) || x < inp.bounds[0] || x > inp.bounds[1]) return { ok: false, reason: 'bounds' }
  return { ok: true, value: x, unit: inp.unit }
}

/** Is `code` an allowed answer for a non-numeric observation variable? */
export function isAllowedCode(code: string, value: string): boolean {
  const v = varByCode(code)
  if (!v?.input) return false
  if (v.input.kind === 'yesno') return (YESNO_VALUES as readonly string[]).includes(value)
  if (v.input.kind === 'code') return v.input.options.includes(value)
  return false
}
