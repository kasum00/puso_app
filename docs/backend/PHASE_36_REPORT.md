# Phase 36 — Mục tiêu và nhắc nhở lối sống (cục bộ)

Tiếp từ `f35560b` (Phase 35). Chỉ phần mềm, dữ liệu tổng hợp; không cảm biến, AI, suy luận lâm sàng, dự đoán nguy cơ hay điểm. Quyết định: **BD-103**.

## Đã làm
- **Migration #21** `20261217000000_lifestyle_goals_reminders`: bảng `lifestyle_goals` (CHECK cặp pillar/measure đóng, `at_most` chỉ cho đại lượng giới hạn, chỉ mục duy nhất từng phần `lifestyle_goals_active_uq`) và `lifestyle_reminders` (CHECK giờ/ngày lặp, `lifestyle_reminders_due_idx`). Không scope mới.
- **Mục tiêu** (`/members/{id}/lifestyle/goals`, `PATCH /lifestyle/goals/{id}`): cả 6 trụ cột, 18 đại lượng đếm/tổng/trung bình trên ghi nhận tự khai; mức và kỳ (ngày/tuần) do người dùng chọn, không đề xuất, không văn bản tự do. **Tiến độ tính khi đọc từ cùng `summarize()` với màn tổng hợp** (không lưu, không tạo số đo): sửa/xóa ghi nhận đổi tiến độ ngay. `null` = chưa ghi (`no_data`) ≠ 0 ≠ chưa đạt; `at_most` chỉ so với số do chính người dùng đặt (`within_limit`/`over_limit`). Vòng đời như BD-68: `achieved` do người dùng đánh dấu, `archived` là cuối, không xóa, ≤20 đang theo dõi, trùng ⇒ 409.
- **Phân quyền theo trụ cột**: đọc theo `lifestyle` / `lifestyle_sensitive`; không `pillar` thì mục tiêu nhạy cảm vắng mặt với người chỉ có `lifestyle`; chỉ chủ ghi (cần consent `lifestyle_self_report` hiện hành); người lạ 404. Tách khỏi `health_goals` (BD-68) để không lộ qua API/báo cáo cũ. Audit chỉ `{pillar[,status]}`.
- **Nhắc nhở** (`/lifestyle/reminders` ×4): của chính mình (không memberId), giờ `HH:MM` + ngày lặp ISO, bật/tắt, ≤12, trùng ⇒ 409. **Worker `send-lifestyle-reminders` (60 s):** một giao dịch/hàng tạo thông báo + dời `next_due_at` (`SKIP LOCKED`, `source_key`, `dedup_key`) ⇒ không gửi đôi khi chạy lại/song song; kiểm lại user active + consent hiện hành + hộp thư bật; nhắc trễ > 3 giờ (worker tắt/khởi động lại) bị **bỏ qua, không gửi muộn**, lịch nhảy tới lần tương lai kế tiếp; đổi múi giờ ⇒ lịch dời theo múi giờ hiện tại; DST xử lý bằng `zonedInstant`. Chỉ trong ứng dụng: không SMS/push; trụ cột nhạy cảm **không bị gọi tên** trong thông báo, link hay audit.
- **Giao diện:** mục "Mục tiêu của bạn" ở L2 và màn mới L6 `/lifestyle/reminders` nối API thật; mock không bịa tiến độ/lịch.
- **Nội dung chương trình:** không đổi (BD-67) — danh mục thật vẫn rỗng cho tới khi clinical owner duyệt; mọi nội dung chưa duyệt vẫn "chưa khả dụng".

## Bằng chứng (lượt gate cuối, DB tạo mới, chạy tuần tự)
| Bộ | Kết quả |
|---|---|
| Backend lint / tsc / build / `prisma validate` / `db:immutable` (20 migration cũ nguyên vẹn) / `db:status` / `db:drift` | đạt |
| Backend unit | 243/243 (11 suite; thêm `lifestyle-reminders.spec.ts`: lịch theo múi giờ, ngày trong tuần, DST, thiếu ≠ 0) |
| Backend integration (`test:int:fresh`) | **637/637 (38 suite)** (17 test mới `phase36.spec.ts`: vòng đời, tiến độ/thiếu ≠ 0, xóa ghi nhận cập nhật tiến độ, cô lập nhạy cảm, idempotency, worker: một lần/song song, bỏ lỡ, múi giờ, rút consent, hộp thư tắt, tài khoản bị khóa) |
| Frontend lint / tsc / build | đạt |
| Vitest | 180/180 (10 file; thêm `lifestyle-goals.test.tsx` + adapter http) |
| E2E mock | 11/11 |
| E2E thật (Chrome, backend + **worker thật** + DB thật) | **21/21** (thêm `phase36.spec.ts`: mục tiêu từ đầu đến cuối và nhắc nhở do worker thật phát) |
| `npm audit --omit=dev` backend/frontend | 0 lỗ hổng (cả hai) |
| Gitleaks (src, backend/src, backend/test, docs, e2e-real) | không phát hiện rò rỉ (5 thư mục) |

`PUSO_PHASE_22_REVIEW.zip` (chưa theo dõi) không đưa vào commit.

## Môi trường / bỏ qua
- Docker Desktop phải chạy (đã khởi động lại trong phiên này); `global-setup` có thể lỗi thoáng qua "permission denied to terminate process" (autovacuum) — chạy lại.
- E2E nhắc nhở không chờ tới giờ thật: test đặt `next_due_at` về quá khứ trong DB `puso_test` rồi chờ worker thật (lịch 60 s) phát; đường tính giờ/múi giờ được kiểm bằng unit + integration.
- Chưa làm lại ảnh tham chiếu thị giác `docs/visual`.

## Giới hạn & chặn còn lại
- Giữ nguyên mọi chặn production (hosting BD-15, PITR thật, SMS/push thật, pháp lý, Phase 23 thiết bị); BD-11 (ghi thay) vẫn mở; check-in tuần L4 / `lifestyle_instruments` vẫn hoãn; từ ngữ/nhãn vẫn là bản nháp (BD-99).
- Một thông báo nhắc chưa đọc chặn nhắc kế tiếp của **cùng** nhắc nhở (`dedup_key`, chống dồn hộp thư); nhắc trễ > 3 giờ bị bỏ qua có chủ đích.
- Tiến độ chỉ cho kỳ hiện tại (ngày/tuần-đến-hôm-nay); chưa có lịch sử tiến độ theo tuần.
- Giới hạn "nhiều nhất" là số do người dùng chọn, không phải ngưỡng khuyến cáo. Chưa có job xóa dữ liệu `lifestyle_*` (chờ quyết định lưu giữ).

## Phase 37 — phạm vi chính xác (chưa bắt đầu)
Báo cáo lối sống (mục "Lối sống" tự khai trong báo cáo, gắn nhãn nguồn, loại trụ cột nhạy cảm trừ khi có scope), hoàn thiện dashboard lối sống (tóm tắt tuần, tiến độ mục tiêu tổng hợp tất định) và **chia sẻ cho người thân theo scope** (giao diện người thân đọc `overview`/`summary`/mục tiêu theo `lifestyle`/`lifestyle_sensitive`). Phase 38 = tích hợp & QA. Không có điểm, ngưỡng lâm sàng, AI hay thiết bị.
