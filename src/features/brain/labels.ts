/** Nhãn PUSO Brain (Phase 43). Câu chữ cho người dùng: không có chẩn đoán, không có điểm AI. */
import type { ImagingAiAgreement, ImagingFinding, ImagingRunStatus } from '@/types/domain'

export const RUN_STATUS: Record<ImagingRunStatus, string> = {
  queued: 'Đã gửi, đang chờ xử lý',
  processing: 'Đang xử lý ảnh (khử định danh rồi chạy mô hình)',
  completed: 'Đã có gợi ý cho bác sĩ đọc',
  abstained: 'Mô hình không đủ chắc chắn — bác sĩ đọc không kèm gợi ý',
  input_rejected: 'Ảnh không dùng được cho mô hình (bác sĩ vẫn đọc được)',
  not_available: 'Dịch vụ AI chưa bật — bác sĩ đọc không kèm gợi ý',
  failed: 'Xử lý không thành công — có thể yêu cầu lại',
  cancelled: 'Đã hủy',
}
export const FINDING: Record<ImagingFinding, string> = {
  no_lesion_seen: 'Bác sĩ không thấy tổn thương khu trú',
  lesion_seen: 'Bác sĩ thấy tổn thương khu trú',
  not_assessable: 'Bác sĩ chưa đánh giá được trên ảnh đã gửi',
}
export const AGREEMENT: Record<ImagingAiAgreement, string> = {
  agree: 'Đồng ý với gợi ý AI', partly_agree: 'Đồng ý một phần', disagree: 'Không đồng ý với gợi ý AI', ai_not_used: 'Đọc không dùng gợi ý AI',
}
export const USER_NOTE = 'PUSO không chẩn đoán. Ảnh của bạn được khử thông tin định danh trước khi AI xử lý trên máy chủ của PUSO. Kết quả bạn đọc là do bác sĩ ký; gợi ý AI chỉ dành cho bác sĩ.'
