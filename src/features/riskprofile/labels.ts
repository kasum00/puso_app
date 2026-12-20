/** Nhãn hiển thị cho hồ sơ nguy cơ (Phase 39). Không có nhãn nào đánh giá giá trị là tốt/xấu. */
import type { RiskOrigin, RiskVarInfo } from '@/types/domain'
import { RISK_VARS, type RiskGroup } from './catalog'

export const GROUPS: { id: RiskGroup; label: string; icon: string }[] = [
  { id: 'demographics', label: 'Nhân khẩu học', icon: 'person' },
  { id: 'history', label: 'Tiền sử và yếu tố nguy cơ bệnh lý', icon: 'history' },
  { id: 'labs_body', label: 'Chỉ số sinh hóa và cơ thể', icon: 'biotech' },
  { id: 'wearable', label: 'Chỉ số sinh hiệu từ thiết bị đeo', icon: 'watch' },
  { id: 'movement_lifestyle', label: 'Vận động và lối sống', icon: 'directions_walk' },
  { id: 'medications', label: 'Thuốc điều trị', icon: 'medication' },
]
export const isGroup = (g: string): g is RiskGroup => GROUPS.some((x) => x.id === g)

export const OPTION_LABEL: Record<string, string> = {
  yes: 'Có', no: 'Không', unknown: 'Không rõ',
  never: 'Chưa từng hút', former: 'Đã bỏ', current: 'Đang hút',
  none: 'Không uống', occasional: 'Thỉnh thoảng', regular: 'Thường xuyên',
  low: 'Ít vận động', moderate: 'Vừa phải', high: 'Nhiều',
  reported_normal: 'Bác sĩ kết luận bình thường', reported_af: 'Bác sĩ kết luận rung nhĩ', reported_other: 'Bác sĩ ghi kết luận khác',
  female: 'Nữ', male: 'Nam',
}
export const ORIGIN_LABEL: Record<RiskOrigin, string> = {
  account: 'Thông tin cá nhân', self_reported: 'Bạn tự khai', document_extracted: 'Đọc từ giấy tờ, bạn đã xác nhận', provider_import: 'Từ cơ sở y tế',
  derived: 'Tính từ chiều cao và cân nặng', watch: 'Vòng tay', cuff: 'Máy đo huyết áp', manual: 'Bạn nhập tay', verified_record: 'Hồ sơ đã xác minh', import: 'Nhập từ nguồn khác', lifestyle: 'Mục Lối sống',
}
export const fmtDay = (d: string | null) => (d ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`)) : '')

/** Giá trị như người dùng đọc được: số kèm đơn vị, mã kèm nhãn tiếng Việt. */
export function valueText(v: Pick<RiskVarInfo, 'value' | 'unit'>): string {
  if (v.value === null) return ''
  if (typeof v.value === 'string') return OPTION_LABEL[v.value] ?? v.value
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(v.value)}${v.unit ? ` ${v.unit}` : ''}`
}

export function statusText(v: RiskVarInfo): string {
  switch (v.status) {
    case 'provided': return valueText(v)
    case 'unknown': return 'Không rõ'
    case 'awaiting_device': return 'Chờ dữ liệu từ vòng tay PUSO'
    case 'not_collected': return 'Không hỏi trong ứng dụng'
    default: return 'Chưa có'
  }
}

export const varsOf = (group: RiskGroup) => RISK_VARS.filter((v) => v.group === group)
