# Phase 35 — Kết nối xã hội, việc nhờ người thân & lời nhắc (cục bộ)

Tiếp từ `b0230d4` (Phase 34). Chỉ phần mềm, dữ liệu tổng hợp; không cảm biến, AI, suy luận lâm sàng hay điểm cô đơn. Quyết định: **BD-102**.

## Đã làm
- **Migration #20** `20261216000000_social_care_tasks`: nới CHECK scope → 13 scope (`care_requests`); purpose đồng thuận `lifestyle_family_checkin` (v0 nháp); `lifestyle_entries` thêm `social_contact`/trụ cột `social`; bảng `care_tasks`, `care_nudges` (GRANT cho `puso_app`; chỉ mục duy nhất từng phần `care_tasks_open_uq`).
- **Kết nối xã hội** (`lifestyle_sensitive`, riêng tư như Phase 34): hình thức/với ai/số phút/cảm nhận được hỗ trợ (1–5, người dùng chọn)/ghi chú; tóm tắt chỉ đếm–tổng–trung bình; thiếu ≠ 0; sửa/xóa mềm. Không đọc tin nhắn/danh bạ, không "không liên lạc" suy ra, không điểm.
- **Yêu cầu chăm sóc** (`/care-tasks` ×4) và **lời nhắc** (`POST /members/{id}/nudges`): 138/147 operation. Scope `care_requests` là quyền *hỏi*, không phải ghi thay, không preset nào chứa; cần quan hệ + grant hiện hành + đồng thuận hiện hành của chủ; thiếu một trong hai ⇒ cùng 403; người lạ 404; kiểm lại mỗi lần gọi/đọc ⇒ thu hồi có hiệu lực ngay. Chỉ chủ trả lời; chỉ người nhờ rút. Giới hạn: 1 yêu cầu mở/loại/cặp (409), ≤10/ngày/cặp và nudge ≤3/ngày/cặp (429), idempotency, khóa advisory theo cặp.
- **Thông báo trong ứng dụng** `care.task_requested|nudge|task_answered`: params chỉ `kind/status`; không SMS/push; audit `care.*` chỉ `{kind[,status]}`; logger che trường xã hội.
- **Giao diện**: 12d và nút "Nhắc" ở 11 nối API thật; hình thức/tóm tắt xã hội ở L1–L3; 12c/21a hiện scope mới (ngoài "Toàn bộ"). Mock không bịa yêu cầu.
- Sửa lỗi phát hiện khi chạy thật: `getAccess` (http) thiếu scope mới nên nút gửi luôn bị khóa; mô tả consent mới trùng chuỗi "Đã cấp quyền" của E2E cũ (đã đổi lời).

## Bằng chứng (lượt gate cuối, DB tạo mới, chạy tuần tự)
| Bộ | Kết quả |
|---|---|
| Backend lint / tsc / build / prisma validate / db:immutable (19 migration cũ nguyên vẹn) | đạt |
| `db:migrate` → `db:status` / `db:drift` (dev DB) | đạt, không drift |
| Backend unit | 233/233 (10 suite) |
| Backend integration (`test:int:fresh`, DB tạo mới) | **37 suite / 620 test đạt** (18 test mới `phase35.spec.ts`) |
| Frontend lint / tsc / build | đạt |
| Vitest | 174/174 (9 file) |
| E2E mock | 11/11 |
| E2E thật (Chrome, backend+worker+DB thật) | **19/19** (thêm `phase35.spec.ts`: 2 hành trình, gồm 2 người dùng) |
| `npm audit --omit=dev` backend/frontend | 0 / 0 (20 moderate chỉ ở devDependencies/jest, không đổi) |
| Gitleaks (src, backend/src, backend/test, docs, e2e-real) | không rò rỉ |

Tệp `PUSO_PHASE_22_REVIEW.zip` (chưa theo dõi) không đưa vào commit.

## Môi trường / bỏ qua
- Lỗi tìm ra và đã sửa: 429 của `/care-tasks` và `/nudges` thiếu header `Retry-After` (hợp đồng OpenAPI bắt được) — nay trả 86400 giây (cap theo ngày địa phương, cận trên an toàn).
- Lượt integration đầu có 2 test hỏng do số liệu cũ (số scope bị che 12→13; thiếu `care_tasks_open_uq` trong danh sách chỉ mục từng phần) — đã sửa test và chạy lại. Test unit `phase24`/`contract` hỏng do mẫu `care.*` và 429 thiếu `Retry-After` — đã sửa.
- `global-setup` có thể lỗi thoáng qua "permission denied to terminate process" (autovacuum) — chạy lại.
- Chưa làm lại ảnh tham chiếu thị giác `docs/visual` (đã `git checkout`).

## Giới hạn & chặn còn lại
- Giữ nguyên mọi chặn production (hosting BD-15, PITR thật, SMS/push thật, pháp lý, Phase 23 thiết bị); BD-11 (ghi thay) vẫn mở.
- Từ ngữ consent `lifestyle_family_checkin` và nhãn "cảm nhận được hỗ trợ" là **bản nháp** (BD-99); check-in tuần L4 / `lifestyle_instruments` vẫn hoãn; không màn L5 riêng (12d là đích).
- Lời nhắc/yêu cầu chỉ trong ứng dụng; không bằng chứng đã đọc/đã liên lạc.
- Chưa có job xóa dữ liệu `care_*` (chờ quyết định lưu giữ).

## Phase 36 — phạm vi chính xác (chưa bắt đầu)
Mục tiêu theo từng trụ cột (tự đặt, không ngưỡng lâm sàng) và nhắc nhở lối sống theo lịch trong ứng dụng (`lifestyle_reminders`, không SMS/push), kèm nội dung chương trình chờ duyệt. Báo cáo/dashboard lối sống = Phase 37; tích hợp & QA = Phase 38.
