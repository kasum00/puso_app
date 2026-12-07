import { apiMode } from '@/services'

/**
 * SOS wording. Mock mode keeps the approved RC text ("mô phỏng"). With the real backend the screens must say what actually happens: an event is recorded and
 * emergency contacts are notified — PUSO does NOT call for rescue (dispatchStatus: not_supported) and does not use a sample address.
 */
const mock = {
  banner: 'Bản mô phỏng: không gọi điện, không gửi yêu cầu cấp cứu thật. Trong tình huống thật, hãy gọi 115 trực tiếp.',
  intro: 'Khi kích hoạt, PUSO sẽ thông báo cho người thân và hỗ trợ kết nối cấp cứu 115 kèm vị trí hiện tại (mô phỏng).',
  location: { label: 'Vị trí mẫu (mô phỏng — chưa dùng GPS)', address: '128 Nguyễn Thị Minh Khai, Quận 1, TP.HCM' as string | null },
  confirmTitle: 'Kích hoạt SOS (mô phỏng)?',
  confirmMessage: 'PUSO sẽ bắt đầu đếm ngược 3 giây. Bạn vẫn có thể hủy. Không có yêu cầu cấp cứu thật nào được gửi.',
  badge: 'Đang kích hoạt SOS (mô phỏng)',
  countdownLine: 'Hệ thống sẽ thông báo cho 2 người thân và chia sẻ vị trí hiện tại của bạn (mô phỏng).',
  summary: 'Đây là sự kiện mô phỏng. Không có cuộc gọi hay yêu cầu cấp cứu thật nào đã được thực hiện.',
  timeline: 'Tiến trình SOS (mô phỏng)',
}
const real: typeof mock = {
  banner: 'PUSO ghi lại sự kiện SOS và thông báo cho người liên hệ khẩn cấp của bạn. PUSO KHÔNG tự gọi cấp cứu — hãy gọi 115 ngay khi cần.',
  intro: 'Khi kích hoạt, PUSO gửi thông báo tới người liên hệ khẩn cấp và ghi vị trí của bạn nếu bạn đã đồng ý. PUSO không gọi cấp cứu thay bạn: hãy gọi 115.',
  location: { label: 'Vị trí chỉ được ghi khi bạn đã đồng ý chia sẻ vị trí khẩn cấp và đang có sự kiện SOS', address: null },
  confirmTitle: 'Kích hoạt SOS?',
  confirmMessage: 'PUSO sẽ bắt đầu đếm ngược 3 giây. Bạn vẫn có thể hủy. Hết đếm ngược, PUSO thông báo cho người liên hệ khẩn cấp; PUSO không gọi cấp cứu.',
  badge: 'Đang kích hoạt SOS',
  countdownLine: 'Hết đếm ngược, PUSO sẽ thông báo cho người liên hệ khẩn cấp của bạn. PUSO không tự gọi cấp cứu.',
  summary: 'Sự kiện SOS đã được ghi lại và người liên hệ đã được thông báo. PUSO không gọi cấp cứu: nếu cần hỗ trợ y tế, hãy gọi 115.',
  timeline: 'Tiến trình SOS',
}
export const sosCopy = apiMode === 'http' ? real : mock
