// Bản sao nguyên văn của backend/src/modules/ai/*.ts (thuần TypeScript, không phụ thuộc Node). Sửa ở backend rồi chép lại.
/**
 * Chốt chặn quyền riêng tư cho mọi thứ rời khỏi máy chủ PUSO tới nhà cung cấp AI bên ngoài (Gemini).
 * Hàm thuần, không phụ thuộc framework. Nguyên tắc: thà chặn nhầm còn hơn để lọt.
 * GIỚI HẠN THẬT: không thể tự phát hiện mọi loại thông tin nhận dạng trong văn bản tự do (ví dụ tên người lạ, địa chỉ viết tắt).
 * Bộ lọc này bắt: số điện thoại, email, UUID, số giấy tờ dài, ngày dạng ngày-tháng-năm, địa chỉ có từ khóa, link, và
 * họ tên/số điện thoại/email CỦA CHÍNH người dùng đang trò chuyện (truyền vào qua `known`).
 */
export type PiiReason = 'phone' | 'email' | 'id_number' | 'date' | 'address' | 'url' | 'identifier' | 'own_name' | 'own_contact'

const PHONE = /(?:\+?84|\b0)[\s.-]?\d(?:[\s.-]?\d){8,9}\b/
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i
const LONG_NUMBER = /\b\d{9,}\b|\b\d{3,4}[ .-]\d{3,4}[ .-]\d{3,5}\b/
// 12/05/1980, 12-5-80, 1980-05-12 — dạng có thể là ngày sinh
const DATE = /\b(?:\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|\d{4})|\d{4}-\d{1,2}-\d{1,2})\b/
const URL = /\bhttps?:\/\/\S+|\bwww\.\S+/i
const ADDRESS = /\b(?:so nha|sdt|cmnd|cccd|can cuoc|ho chieu|passport|bhyt|ma so thue|địa chỉ|dia chi)\b/i

/** Lower-case, bỏ dấu tiếng Việt. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim()
}

export interface KnownIdentity { fullName?: string | null; shortName?: string | null; phone?: string | null; email?: string | null }

/** Các chuỗi nhận dạng của người dùng (đã fold) để dò trong văn bản gửi đi. */
export function identityTerms(ids: (KnownIdentity | null | undefined)[]): { names: string[]; contacts: string[] } {
  const names = new Set<string>(); const contacts = new Set<string>()
  for (const i of ids) {
    if (!i) continue
    for (const n of [i.fullName, i.shortName]) {
      const f = n ? foldText(n) : ''
      if (f.length >= 3) names.add(f)
    }
    const given = i.fullName ? foldText(i.fullName).split(' ').pop() ?? '' : ''
    if (given.length >= 3) names.add(given) // tên gọi (từ cuối của họ tên)
    if (i.phone) { const d = i.phone.replace(/\D/g, ''); if (d.length >= 8) { contacts.add(d); contacts.add(d.replace(/^84/, '0')) } }
    if (i.email) contacts.add(i.email.toLowerCase())
  }
  return { names: [...names], contacts: [...contacts] }
}

const wordIn = (folded: string, term: string): boolean => new RegExp(`(?:^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`).test(folded)

/** Trả về các lý do phát hiện thông tin cá nhân; mảng rỗng = sạch. */
export function findPersonalData(text: string, known: { names: string[]; contacts: string[] } = { names: [], contacts: [] }): PiiReason[] {
  const out = new Set<PiiReason>()
  if (PHONE.test(text)) out.add('phone')
  if (EMAIL.test(text)) out.add('email')
  if (UUID.test(text)) out.add('identifier')
  if (LONG_NUMBER.test(text)) out.add('id_number')
  if (DATE.test(text)) out.add('date')
  if (URL.test(text)) out.add('url')
  const f = foldText(text)
  if (ADDRESS.test(text) || ADDRESS.test(f)) out.add('address')
  const digits = text.replace(/\D/g, '')
  for (const c of known.contacts) { if (c.includes('@') ? f.includes(c) : digits.includes(c)) out.add('own_contact') }
  for (const n of known.names) { if (wordIn(f, n)) out.add('own_name') }
  return [...out]
}

export class PrivacyViolation extends Error {
  constructor(readonly reasons: PiiReason[]) { super(`personal data detected in outbound AI payload: ${reasons.join(',')}`) }
}

/**
 * Cửa cuối trước khi gọi nhà cung cấp ngoài. `userParts` = mọi đoạn do người dùng/dữ liệu người dùng tạo ra (câu hỏi, lịch sử, số liệu ẩn danh):
 * dò cả họ tên/liên lạc của chính họ. `staticParts` = tài liệu công khai và lời nhắc hệ thống: chỉ dò mẫu chung (SĐT, email…).
 */
export function assertOutboundClean(userParts: string[], staticParts: string[], known: { names: string[]; contacts: string[] }): void {
  const reasons = new Set<PiiReason>()
  for (const p of userParts) findPersonalData(p, known).forEach((r) => reasons.add(r))
  for (const p of staticParts) findPersonalData(p).filter((r) => r !== 'date' && r !== 'url').forEach((r) => reasons.add(r))
  if (reasons.size > 0) throw new PrivacyViolation([...reasons])
}

// ---- Số liệu ẩn danh, đã làm tròn -------------------------------------------------------------------------------------------
const STEP: Record<string, number> = { blood_pressure: 10, heart_rate: 5, spo2: 1, glucose: 0.5, weight: 5, temperature: 0.5, hrv: 10, sleep_duration: 0.5, sleep_deep: 0.5, steps: 1000, active_minutes: 10, stress_index: 10 }

export function roundMetric(metric: string, v: number): number {
  const s = STEP[metric] ?? 1
  return Math.round(Math.round(v / s) * s * 100) / 100
}

/** "gần đây" / "vài ngày trước" / "đã cũ" — không đưa mốc thời gian chính xác. */
export function coarseAge(measuredAt: string, now: Date): string {
  const days = (now.getTime() - new Date(measuredAt).getTime()) / 86_400_000
  return days <= 2 ? 'trong vài ngày gần đây' : days <= 30 ? 'trong tháng gần đây' : 'đã cũ (hơn một tháng)'
}
