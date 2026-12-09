import type { Priority } from './channels'

export interface RenderContext { subjectName: string | null; medicationName?: string | null }
export interface Template {
  category: 'alert' | 'emergency' | 'system' | 'medication' | 'family' | 'program'
  priority: Priority
  render: (params: Record<string, unknown>, ctx: RenderContext) => { title: string; body: string }
}

const who = (c: RenderContext) => c.subjectName ?? 'Người thân'
const LIFESTYLE_PILLAR: Record<string, string> = { nutrition: 'dinh dưỡng', activity: 'vận động', sleep: 'giấc ngủ' }
const CARE_KIND: Record<string, string> = { measure_bp: 'đo huyết áp', measure_glucose: 'đo đường huyết', take_meds: 'uống thuốc theo lịch', call_back: 'gọi lại', check_in: 'hỏi thăm', general: 'hỏi thăm bạn' }

/**
 * Notification text is rendered from a template and ids at READ time: no free text and no health value is ever stored in a
 * notification (DATABASE_DESIGN §3.9), so what a recipient may see always reflects what they may see NOW.
 * Wording about emergencies is deliberately literal: PUSO does not call emergency services (BD-13).
 */
export const TEMPLATES: Record<string, Template> = {
  'emergency.sos_activated': {
    category: 'emergency', priority: 'emergency',
    render: (_p, c) => ({ title: `SOS từ ${who(c)}`, body: `${who(c)} vừa kích hoạt SOS trong PUSO. Hãy liên lạc với họ ngay. PUSO không tự gọi cấp cứu.` }),
  },
  'emergency.sos_cancelled': {
    category: 'emergency', priority: 'high',
    render: (_p, c) => ({ title: `${who(c)} đã hủy SOS`, body: 'Sự kiện SOS đã được hủy bởi chính người kích hoạt.' }),
  },
  'emergency.sos_resolved': {
    category: 'emergency', priority: 'high',
    render: (_p, c) => ({ title: `SOS của ${who(c)} đã kết thúc`, body: 'Sự kiện SOS đã được đánh dấu kết thúc.' }),
  },
  'alert.new': {
    category: 'alert', priority: 'high',
    render: (_p, c) => ({ title: 'Cảnh báo mới', body: `Có cảnh báo mới${c.subjectName ? ` về ${c.subjectName}` : ''}. Mở để xem chi tiết.` }),
  },
  // Phase 25. A reminder is an in-app prompt and nothing more: it does not mean the person was reached, and it never says a
  // dose was or was not taken. The medication name is resolved at read time from the owner's own record (never stored here).
  'medication.reminder': {
    category: 'medication', priority: 'normal',
    render: (_p, c) => ({ title: 'Nhắc uống thuốc', body: `Đến giờ ghi nhận liều${c.medicationName ? ` ${c.medicationName}` : ''}. Đây chỉ là lời nhắc trong ứng dụng; hãy tự xác nhận trong mục Thuốc.` }),
  },
  // Phase 36. A lifestyle reminder is an in-app prompt the person scheduled for themself: it never says anything was or was not logged, and for the sensitive pillars
  // (stress, substances, social) it names nothing — only the non-sensitive pillar label is ever rendered, and it comes from a fixed list, never from entries.
  'lifestyle.reminder': {
    category: 'program', priority: 'normal',
    render: (p) => ({ title: 'Nhắc ghi nhận lối sống', body: `Đến giờ ghi nhận${LIFESTYLE_PILLAR[String(p.pillar)] ? ` ${LIFESTYLE_PILLAR[String(p.pillar)]}` : ' lối sống'} mà bạn đã đặt lịch. Đây chỉ là lời nhắc trong ứng dụng; bạn tự quyết định có ghi hay không.` }),
  },
  // Phase 35. A request/nudge from a relative is an in-app prompt and nothing more: it does not say the person was reached, and answering says nothing about health or feelings.
  // Only a fixed `kind` / `status` code is stored; the sender's name is resolved at read time.
  'care.task_requested': {
    category: 'family', priority: 'normal',
    render: (p, c) => ({ title: `${who(c)} gửi một yêu cầu`, body: `${who(c)} nhờ bạn: ${CARE_KIND[String(p.kind)] ?? 'một việc chăm sóc'}. Bạn có thể đánh dấu đã làm hoặc từ chối trong mục Việc chăm sóc. Đây chỉ là lời nhắn trong ứng dụng.` }),
  },
  'care.nudge': {
    category: 'family', priority: 'normal',
    render: (p, c) => ({ title: `${who(c)} nhắc bạn`, body: `${who(c)} nhắc bạn: ${CARE_KIND[String(p.kind)] ?? 'hỏi thăm bạn'}. Đây chỉ là lời nhắn trong ứng dụng.` }),
  },
  'care.task_answered': {
    category: 'family', priority: 'normal',
    render: (p, c) => ({ title: `${who(c)} đã trả lời yêu cầu`, body: `${who(c)} ${p.status === 'declined' ? 'đã từ chối' : 'đã đánh dấu đã làm'} yêu cầu: ${CARE_KIND[String(p.kind)] ?? 'một việc chăm sóc'}.` }),
  },
  'security.refresh_reuse': {
    category: 'system', priority: 'high',
    render: () => ({ title: 'Một phiên đăng nhập đã bị thu hồi', body: 'PUSO phát hiện dấu hiệu dùng lại phiên đăng nhập cũ nên đã thu hồi phiên đó. Nếu không phải bạn, hãy đổi mật khẩu.' }),
  },
}
