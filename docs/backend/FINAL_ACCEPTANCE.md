# Nghiệm thu cuối (Phase 38) — checklist và backlog

Phạm vi: **NGHIỆM THU CỤC BỘ** (dev, dữ liệu tổng hợp). Không phải staging, không phải production. Bằng chứng: `PHASE_38_REPORT.md`.

## A. Checklist nghiệm thu cục bộ
- [x] Sáu trụ cột tự khai: ghi, sửa, xóa; thiếu ≠ 0; **0 tự khai** hiển thị là 0 / "trong giới hạn"; nhãn nguồn "Tự khai" (E2E `phase38`).
- [x] Mục tiêu: danh mục đóng 18 thước đo; tiến độ tính trực tiếp; **"đã đạt" chỉ do người dùng đánh dấu**; không điểm/xu hướng/khuyến nghị.
- [x] Nhắc nhở: chỉ chủ; trong ứng dụng; một lần/lần đến hạn; phục hồi sau gián đoạn; trụ cột nhạy cảm không nêu tên.
- [x] Việc nhờ và nudge: cần quan hệ + scope + đồng ý; trần/ngày với `Retry-After` đúng; không ghi thay số đo.
- [x] Báo cáo + liên kết: lọc lại theo quyền hiện tại ở **mỗi lần đọc**; liên kết không bao giờ có nhóm riêng tư; rút đồng ý ⇒ trống.
- [x] Ma trận quyền 7 tác nhân × mọi endpoint lối sống; không rò nội dung nhạy cảm; chỉ chủ ghi.
- [x] Biên nửa đêm/tuần/múi giờ có test với đồng hồ ghim.
- [x] Giao diện: 0 lỗi tràn/console ở 11 cỡ/chế độ; đích chạm ≥44 px; tiêu đề không nhảy cấp; tương phản AA.
- [x] Log che trường lối sống; sao lưu/khôi phục diễn tập đạt (14 bảng).
- [x] Cổng chất lượng đầy đủ (xem báo cáo §8, kèm các mục bỏ qua).
- [x] `npm audit --omit=dev` = 0; Gitleaks sạch.
- [ ] **Không tuyên bố đạt**: Trivy sạch (còn CVE hệ điều hành chưa vá), staging, production.

## B. Chặn còn lại (giữ nguyên, không thuộc phần mềm cục bộ)
Phase 23 thiết bị/ingest thật · check-in tuần L4 / `lifestyle_instruments` · BD-11 ghi thay · LLM · mô hình nguy cơ thẩm định · CVE OS chưa vá · pentest/ASVS L2 · tải thật · hosting/IaC/secret/PITR · SMS/push thật · pháp lý (đồng thuận bản duyệt, lưu giữ/xóa, vi phạm dữ liệu) · break-glass/audit bất biến · clinical owner duyệt nội dung/nhãn (BD-99).

## C. Backlog đề xuất (chưa làm — cần quyết định hoặc phase sau)
| # | Hạng mục | Ghi chú |
|---|---|---|
| 1 | Chính sách lưu giữ & job xóa (ghi nhận lối sống, mục tiêu lưu trữ, snapshot báo cáo, việc nhờ/nudge, bản sao lưu) | Chờ quyết định pháp lý; không bật xóa không hồi phục trước đó |
| 2 | Cảnh báo vận hành cho worker nhắc ("đến hạn quá N phút", số bị bỏ qua) | Hiện chỉ dựa `ops-status`/log |
| 3 | Duyệt ngưỡng sản phẩm: bỏ qua nhắc trễ >3 giờ, trần 3 nudge/ngày, 20 mục tiêu/20 nhắc | Mặc định kỹ thuật |
| 4 | Giảm dò id cho người có quan hệ không scope (BD-10 đang trả 403) | Cần quyết định sản phẩm |
| 5 | Sửa devDependencies moderate (jest 30.4+) | Phá vỡ tương thích, chỉ công cụ test |
| 6 | Kiểm trợ năng bằng trình đọc màn hình thật và thiết bị thật | Mới có kiểm tự động |
| 7 | Đo tải nhiều người dùng đồng thời trên hạ tầng thật | Số hiện tại: một máy |
| 8 | Xuất PDF/CSV báo cáo; so sánh tuần; chia sẻ cho một người cụ thể | Ngoài phạm vi (không tính năng mới) |
| 9 | Chạy CI GitHub từ xa | Chờ được phép push |
