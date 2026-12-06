import type { Priority } from './channels'

export interface RenderContext { subjectName: string | null }
export interface Template {
  category: 'alert' | 'emergency' | 'system'
  priority: Priority
  render: (params: Record<string, unknown>, ctx: RenderContext) => { title: string; body: string }
}

const who = (c: RenderContext) => c.subjectName ?? 'Người thân'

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
  'security.refresh_reuse': {
    category: 'system', priority: 'high',
    render: () => ({ title: 'Một phiên đăng nhập đã bị thu hồi', body: 'PUSO phát hiện dấu hiệu dùng lại phiên đăng nhập cũ nên đã thu hồi phiên đó. Nếu không phải bạn, hãy đổi mật khẩu.' }),
  },
}
