/**
 * CHÍNH SÁCH QUYỀN TRUY CẬP DỮ LIỆU GIA ĐÌNH — nguồn sự thật duy nhất ở frontend.
 *
 * ⚠️ Đây là MÔ PHỎNG. Frontend chạy trên thiết bị người dùng nên không thể là ranh giới bảo mật:
 * mọi kiểm tra ở đây chỉ để giao diện hành xử đúng. Backend thật PHẢI tự xác thực người xem và
 * thực thi cùng chính sách này ở phía máy chủ trước khi trả dữ liệu (xem docs/BACKEND_INTEGRATION_PLAN.md §4).
 *
 * Module này thuần (không phụ thuộc React/store) để có thể kiểm thử và dùng ở mọi lớp:
 * route guard, component, service và data selector.
 */
import type { AccessScope, Alert, Appointment, CareTask, FamilyMember, FamilyPermission, MemberId, Notification } from '@/types/domain'

/** Người xem hiện tại luôn là chủ tài khoản ('self'). Dữ liệu của chính mình luôn được phép. */
export const VIEWER_ID: MemberId = 'self'

export const SCOPES: { id: AccessScope; label: string; description: string }[] = [
  { id: 'summary', label: 'Trạng thái sức khỏe tổng quan', description: 'Ổn định / cần theo dõi và việc chăm sóc' },
  { id: 'vitals', label: 'Chỉ số sinh tồn hàng ngày', description: 'Huyết áp, nhịp tim, SpO₂, lịch sử đo và biểu đồ' },
  { id: 'insights', label: 'Đánh giá nguy cơ & PUSO AI', description: 'Hồ sơ nguy cơ đột quỵ và gợi ý từ PUSO AI' },
  { id: 'alerts', label: 'Cảnh báo bất thường', description: 'Thông báo khi chỉ số thay đổi so với mức nền' },
  { id: 'meds', label: 'Thuốc & lịch uống', description: 'Danh sách thuốc, nhắc giờ và lịch sử uống thuốc' },
  { id: 'appointments', label: 'Lịch khám & tái khám', description: 'Lịch hẹn sắp tới và theo dõi sau khám' },
  { id: 'records', label: 'Hồ sơ bệnh án chi tiết', description: 'Kết quả xét nghiệm, đơn thuốc, bệnh nền, dị ứng' },
  { id: 'sos', label: 'SOS & thẻ y tế khẩn cấp', description: 'Thẻ y tế và vị trí, chỉ dùng khi có tình huống khẩn cấp' },
  { id: 'device', label: 'Trạng thái thiết bị', description: 'Kết nối, pin và lần đồng bộ gần nhất của đồng hồ' },
  { id: 'contact', label: 'Thông tin liên hệ', description: 'Số điện thoại để gọi trực tiếp' },
  { id: 'lifestyle', label: 'Lối sống tự khai', description: 'Dinh dưỡng, vận động và giấc ngủ do chính người đó ghi nhận (không nằm trong mức "Toàn bộ")' },
  { id: 'lifestyle_sensitive', label: 'Lối sống nhạy cảm', description: 'Căng thẳng, chất có hại và kết nối xã hội do chính người đó ghi nhận — riêng tư, cấp riêng, không đi kèm mục "Lối sống tự khai" (không nằm trong mức "Toàn bộ")' },
  { id: 'care_requests', label: 'Gửi yêu cầu & nhắc', description: 'Cho phép người này gửi yêu cầu (đo huyết áp, uống thuốc, gọi lại…) và lời nhắc trong ứng dụng. Không xem được dữ liệu nào và không ghi thay — bạn tự trả lời từng yêu cầu (không nằm trong mức "Toàn bộ")' },
]
export const scopeLabel = (s: AccessScope) => SCOPES.find((x) => x.id === s)?.label ?? s

/** Mức quyền theo tài liệu nghiệp vụ (mục X.4). Mỗi mức là một tập phạm vi. */
export const PRESETS: { id: 'full' | 'summary' | 'alerts' | 'emergency' | 'appointments'; label: string; description: string; scopes: AccessScope[] }[] = [
  { id: 'full', label: 'Toàn bộ', description: 'Mọi dữ liệu trong danh sách bên dưới, trừ các mục lối sống và quyền gửi yêu cầu (cấp riêng)', scopes: SCOPES.map((s) => s.id).filter((s) => s !== 'lifestyle' && s !== 'lifestyle_sensitive' && s !== 'care_requests') },
  { id: 'summary', label: 'Chỉ tóm tắt sức khỏe', description: 'Trạng thái chung, cảnh báo và liên hệ — không có số đo chi tiết', scopes: ['summary', 'alerts', 'sos', 'contact', 'device'] },
  { id: 'alerts', label: 'Chỉ cảnh báo', description: 'Chỉ nhận cảnh báo bất thường và SOS', scopes: ['alerts', 'sos', 'contact'] },
  { id: 'emergency', label: 'Chỉ khi khẩn cấp', description: 'Chỉ thẻ y tế và vị trí khi kích hoạt SOS', scopes: ['sos', 'contact'] },
  { id: 'appointments', label: 'Lịch khám', description: 'Lịch khám, thuốc và trạng thái chung', scopes: ['summary', 'appointments', 'meds', 'contact'] },
]
export const matchPreset = (granted: AccessScope[]) => {
  const g = new Set(granted)
  return PRESETS.find((p) => p.scopes.length === g.size && p.scopes.every((s) => g.has(s)))?.id ?? null
}

export class AccessDeniedError extends Error {
  readonly code = 'PERMISSION_DENIED' as const
  constructor(readonly memberId: MemberId, readonly scope: AccessScope) {
    super(`Bạn chưa được cấp quyền xem "${scopeLabel(scope).toLowerCase()}" của thành viên này.`)
    this.name = 'AccessDeniedError'
  }
}
export const isAccessDenied = (e: unknown): e is AccessDeniedError =>
  e instanceof AccessDeniedError || (typeof e === 'object' && e !== null && (e as { code?: string }).code === 'PERMISSION_DENIED')

/** Quyết định truy cập. Mặc định TỪ CHỐI với thành viên lạ hoặc phạm vi không được khai báo. */
export function canAccess(perms: FamilyPermission[], memberId: MemberId, scope: AccessScope): boolean {
  if (memberId === VIEWER_ID) return true
  const p = perms.find((x) => x.memberId === memberId)
  return p?.scopes.find((s) => s.id === scope)?.granted === true
}
export function assertAccess(perms: FamilyPermission[], memberId: MemberId, scope: AccessScope): void {
  if (!canAccess(perms, memberId, scope)) throw new AccessDeniedError(memberId, scope)
}
export function grantedScopes(perms: FamilyPermission[], memberId: MemberId): AccessScope[] {
  return SCOPES.map((s) => s.id).filter((s) => canAccess(perms, memberId, s))
}

/* ───────────── Data selectors: loại bỏ dữ liệu không được phép TRƯỚC khi tới UI ───────────── */

export function redactMember(m: FamilyMember, perms: FamilyPermission[]): FamilyMember {
  if (m.id === VIEWER_ID) return m
  const hidden: AccessScope[] = []
  const out: FamilyMember = { ...m }
  if (!canAccess(perms, m.id, 'summary')) { out.status = 'restricted'; out.statusLabel = 'Không chia sẻ trạng thái'; hidden.push('summary') }
  if (!canAccess(perms, m.id, 'device')) { out.lastSyncMin = null; hidden.push('device') }
  if (!canAccess(perms, m.id, 'contact')) { delete out.phone; hidden.push('contact') }
  if (hidden.length) out.hidden = hidden
  return out
}
export const filterAlerts = (list: Alert[], perms: FamilyPermission[]) => list.filter((a) => canAccess(perms, a.memberId, 'alerts'))
export const filterAppointments = (list: Appointment[], perms: FamilyPermission[]) => list.filter((a) => canAccess(perms, a.patientId, 'appointments'))
export const filterTasks = (list: CareTask[], perms: FamilyPermission[]) => list.filter((t) => canAccess(perms, t.memberId, 'summary'))
export const filterNotifications = (list: Notification[], perms: FamilyPermission[]) =>
  list.filter((n) => !n.memberId || !n.scope || canAccess(perms, n.memberId, n.scope))
