# KNOWN LIMITATIONS

PUSO trong repo này là **prototype frontend** chạy hoàn toàn trên trình duyệt với service mô phỏng. Không phải thiết bị/phần mềm y tế đã được thẩm định.

## 1. Cần backend (chưa có — xem BACKEND_INTEGRATION_PLAN.md)
| Chức năng | Hiện trạng trong prototype |
|---|---|
| Đăng nhập / đăng ký / OTP | Mật khẩu bất kỳ ≥6 ký tự; OTP cố định `123456`; "Gửi lại mã" không gửi SMS. |
| Phân quyền gia đình | Kiểm tra ở frontend + mock service (mô phỏng). **Không phải bảo mật.** Người xem có thể bật/tắt quyền thay người thân để demo. |
| Đồng bộ PUSO Watch / BLE | Quét, ghép đôi, hiệu chuẩn, cập nhật firmware đều mô phỏng. Số đo thiết bị là dữ liệu mẫu sinh theo công thức. |
| SOS khẩn cấp | Đếm ngược/hủy/kích hoạt thật trong UI; **không gọi 115, không gửi vị trí, không thông báo người thân**. Vị trí là địa chỉ mẫu. |
| PUSO AI | Trả lời theo từ khóa, có guardrail; không dùng LLM. |
| Hồ sơ y tế / tải tệp | Chỉ lưu tên tài liệu; không đọc tệp. |
| Chia sẻ báo cáo | Tạo bản ghi liên kết mô phỏng; không có link thật. |
| Đặt lịch / bệnh viện / yêu cầu dữ liệu từ cơ sở y tế | Dữ liệu mẫu; không tích hợp HIS/FHIR. |
| Thông báo đẩy / nhắc thuốc | Chỉ hiển thị trong app; không có push/notification hệ thống. |
| Đổi gói dịch vụ, xóa tài khoản | Hiển thị thông báo "chưa hỗ trợ" / hộp thoại mô phỏng. |

## 2. Dữ liệu & lưu trữ
- Ngày "hôm nay" cố định 02/12/2026 08:40 để dữ liệu mẫu nhất quán.
- Dữ liệu demo lưu **sessionStorage** (mất khi đóng tab); tùy chọn giao diện lưu localStorage.
- Chuỗi biểu đồ của thiết bị là dữ liệu tổng hợp (deterministic), không phải số đo thật.

## 3. Lâm sàng
- Ngưỡng tham khảo khi nhập tay (`src/utils/manualMetrics.ts`) và nội dung cảnh báo **chưa được hội đồng lâm sàng duyệt** (DOCX mục Clinical Governance).
- Không hiển thị xác suất đột quỵ; mức nguy cơ là mô tả định tính mẫu.
- Đếm ngược SOS 3 giây (DOCX đề xuất 10 giây) — xem DECISIONS.
- Dữ liệu nhập tay luôn gắn "Người dùng nhập — chưa xác minh"; không được dùng như dữ liệu thiết bị đã xác minh.

## 4. Trợ năng
- Đọc to phụ thuộc giọng có sẵn trên thiết bị; nhiều máy (đặc biệt Windows/Linux không cài gói ngôn ngữ) **không có giọng tiếng Việt** — app thông báo rõ khi đó.
- Chưa kiểm thử với trình đọc màn hình thật (VoiceOver/TalkBack); mới kiểm tra bằng accessibility tree và test tự động.
- Kích thước chạm tối thiểu 44–48px theo px cố định (không phóng to theo cỡ chữ).

## 5. Kỹ thuật
- Ứng dụng tối ưu cho di động; trên tablet/desktop hiển thị khung di động tối đa 430px ở giữa (có chủ đích).
- Font icon là bản rút gọn: thêm icon mới cần chạy `npm run icons:subset` (test `icons.test.ts` sẽ báo).
- Kiểm thử E2E dùng Chrome/Edge hệ thống (đặt `PW_CHROME` nếu ở vị trí khác).

## 6. Kiểm toán hình ảnh & kiểm thử
- So sánh với Stitch là đánh giá bằng mắt trên ảnh 390×844, không phải diff pixel; một số màn khác Stitch có chủ đích (12c, 23, 71, 73 — mở rộng ở Phase 11) hoặc do dữ liệu demo (13b, 17b, 66, 69, 74).
- Chỉ kiểm tra trên Chrome desktop giả lập kích thước; chưa thử thiết bị thật, Safari/iOS, Firefox, hay trình đọc màn hình thật.
- Bộ đo bố cục tự động là heuristic (có dương tính giả đã xác minh: hàng chip cuộn ngang, nhãn sr-only).
