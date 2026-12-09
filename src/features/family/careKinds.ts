import type { CareKind, NudgeKind } from '@/types/domain'

/** Lựa chọn cố định, không văn bản tự do (BD-97). Từ ngữ là bản nháp chờ duyệt (BD-99). */
export const CARE_KINDS: { id: CareKind; label: string }[] = [
  { id: 'measure_bp', label: 'Đo huyết áp' }, { id: 'measure_glucose', label: 'Đo đường huyết' }, { id: 'take_meds', label: 'Uống thuốc theo lịch' }, { id: 'call_back', label: 'Gọi lại cho tôi' }, { id: 'check_in', label: 'Hỏi thăm' },
]
export const NUDGE_KINDS: { id: NudgeKind; label: string }[] = [
  { id: 'general', label: 'Hỏi thăm' }, { id: 'measure_bp', label: 'Nhắc đo huyết áp' }, { id: 'measure_glucose', label: 'Nhắc đo đường huyết' }, { id: 'take_meds', label: 'Nhắc uống thuốc' }, { id: 'check_in', label: 'Nhắc xem tin nhắn' },
]
export const careKindLabel = (k: string) => CARE_KINDS.find((x) => x.id === k)?.label ?? k
export const CARE_STATUS: Record<'open' | 'done' | 'declined' | 'cancelled', string> = { open: 'Đang chờ trả lời', done: 'Đã làm', declined: 'Đã từ chối', cancelled: 'Đã rút lại' }
