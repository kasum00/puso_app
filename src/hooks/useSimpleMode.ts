import { useUi } from '@/stores/ui'
/** Chế độ đơn giản đang bật? Màn hình dùng để giảm mật độ — KHÔNG được ẩn cảnh báo, quyền riêng tư hoặc SOS. */
export const useSimpleMode = () => useUi((s) => s.simpleMode)
