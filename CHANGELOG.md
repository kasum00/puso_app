# CHANGELOG

## Unreleased — Phase 18: Backend Foundation

### Thêm
- `backend/`: NestJS 11 + Prisma 6 + BullMQ — kernel dùng chung (lỗi RFC 9457, validation zod, phân trang cursor, logging có redaction, Idempotency-Key, outbox, worker), `/healthz` `/readyz`, migration SQL thô + role DB, Docker Compose, Dockerfile, 46 test (15 unit, 31 integration). Chưa có endpoint nghiệp vụ.
- `.github/workflows/backend-ci.yml` (chưa chạy trên GitHub).

## Unreleased — 03/12/2026 (Phase 16–17: kiến trúc hệ thống & thiết kế backend)

### Thêm (chỉ tài liệu — chưa triển khai backend)
- `docs/backend/`: 17 tài liệu kiến trúc, gồm `openapi.yaml` (OpenAPI 3.1, 133 operation) và ánh xạ 75 màn hình → API.
- `docs/BACKEND_INTEGRATION_PLAN.md` ghi chú đã được thay bằng `docs/backend/`.

## 2.0.0 — 03/12/2026 (Phase 10–15: hoàn thiện frontend, kiểm toán, tinh chỉnh)

### Thêm
- Ma trận truy vết yêu cầu từ `PUSO APP UX_UI.docx` (`docs/REQUIREMENTS_TRACEABILITY_MATRIX.md`).
- Chính sách quyền chia sẻ gia đình tập trung: 10 phạm vi, 5 mức chia sẻ, chặn ở route/component/service/selector; màn "Không có quyền" với nút gửi yêu cầu cấp quyền; xóa cache khi đổi quyền.
- Nhập tay 7 chỉ số (huyết áp, đường huyết, cân nặng, nhiệt độ, nhịp tim, SpO₂, giấc ngủ) với kiểm tra hợp lệ, sửa/xóa, lịch sử; điểm nhập tay đánh dấu trên biểu đồ.
- Trợ năng: 3 cỡ chữ thật (rem), tương phản cao, chế độ đơn giản, đọc to bằng Web Speech API.
- Trang "Không tìm thấy trang" cho URL sai.
- Công cụ `npm run audit:visual` (chụp + đo bố cục 75 màn hình × 8 kích thước), `npm run icons:subset`.
- Kiểm thử: quyền (23), trợ năng (9), render mọi route + URL sai (84), font icon (1), E2E mới (5 hành trình).
- Tài liệu: VISUAL_AUDIT, TEST_REPORT, SECURITY_REVIEW, KNOWN_LIMITATIONS, BACKEND_INTEGRATION_PLAN, CHANGELOG.

### Thay đổi
- Báo cáo cá nhân/gia đình, thẻ y tế, liên hệ SOS, tiến trình SOS lấy từ dữ liệu thay vì giá trị cố định; báo cáo ghi rõ phần bị loại trừ do không có quyền.
- Dữ liệu demo chuyển từ localStorage sang sessionStorage.
- Font icon Material Symbols rút gọn 4 MB → ~18 KB.
- Không còn cần `--legacy-peer-deps`.

### Sửa lỗi
- Cỡ chữ "Lớn" trước đây không có tác dụng (token px).
- Regex nhận diện "bố/mẹ" của guardrail AI hỏng do mất `\p` trong template literal.
- Đăng xuất không xóa cache dữ liệu sức khỏe và lịch sử chat.
- Chi tiết hồ sơ tải hồ sơ của mọi thành viên rồi lọc ở UI.
- 11 thao tác báo thành công/điều hướng dù service thất bại.
- Hàng "Nhiệt độ" ở Sức khỏe dẫn sai sang Nhịp tim; nhãn "Ổn định" cố định khi thiếu dữ liệu hoặc không dựa trên số đo.
- Giao diện (kiểm toán Phase 12): sparkline Sức khỏe tràn ngang ở 320px; nút Gửi của PUSO AI lệch khỏi màn khi chữ Rất lớn; thanh nhập hỏi tiếp của PUSO AI bị thanh điều hướng che; cảnh báo chưa đọc ở Trung tâm thông báo dùng sai màu trạng thái.
- Báo cáo chia sẻ nhắc tới "kết quả ECG" không tồn tại; tiến trình SOS ngụ ý đã gửi vị trí/thông báo thật.

## 1.0.0 — Phase 1–9
- 75 màn hình từ Stitch, router theo registry, mock service layer, kiểm thử cơ bản.
