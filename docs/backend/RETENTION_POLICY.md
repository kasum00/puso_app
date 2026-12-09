# Chính sách lưu giữ & xóa dữ liệu — kiểm soát kỹ thuật (Phase 31)

> **Không phải chính sách pháp lý.** Thời hạn lưu giữ dữ liệu sức khỏe/đồng thuận/nhật ký cần quyết định pháp lý (câu hỏi mở 10, L1) và chưa có. Tài liệu này ghi **những gì mã đang làm** và **các khóa chặn** để không có xóa tự động nào chưa được phê duyệt.

## 1. Xóa tự động hiện có (chỉ dữ liệu kỹ thuật, không phải hồ sơ người dùng)
| Công việc | Bảng | Điều kiện | Trạng thái |
|---|---|---|---|
| `purge-idempotency` (mỗi giờ) | `idempotency_keys` | quá `IDEMPOTENCY_TTL_HOURS` (24 h) | bật |
| `purge-outbox` (03:15) | `outbox_events` | đã phát hành quá hạn | bật |
| `purge-otp` (mỗi giờ) | `otp_challenges` | quá hạn | bật |
| `purge-sessions` (03:30) | `auth_sessions` (+ token) | hết hạn/thu hồi quá hạn | bật |
| `purge-abandoned-uploads` | `file_objects` chưa hoàn tất | sau `FILE_ABANDONED_UPLOAD_HOURS` (24 h) | bật (dọn upload bỏ dở, không phải hồ sơ đã lưu) |

## 2. Xóa không thể hoàn tác — TẮT mặc định, cần phê duyệt (BD-57 #7/#8)
| Công việc | Công tắc | Mặc định | Giá trị đề xuất (chưa duyệt) |
|---|---|---|---|
| `purge-notifications` | `PURGE_NOTIFICATIONS_ENABLED` | **false** | `NOTIFICATION_RETENTION_DAYS` |
| `purge-ai-conversations` | `PURGE_AI_CONVERSATIONS_ENABLED` | **false** | theo `expires_at` của hội thoại |
| `purge-emergency-locations` | `PURGE_EMERGENCY_LOCATIONS_ENABLED` | **false** | `EMERGENCY_LOCATION_RETENTION_DAYS` |

Khi công tắc tắt, job vẫn chạy và **trả 0, không xóa**. `ops:validate-env --target staging|production` **từ chối** cấu hình bật các công tắc này; muốn bật phải có phê duyệt ghi lại (người duyệt, ngày, thời hạn) rồi gỡ ràng buộc có chủ đích trong cùng thay đổi.

## 3. Dữ liệu không bao giờ bị xóa tự động
Số đo sức khỏe (`health_measurements` + rollup), hồ sơ y tế và tệp (`health_records`, `file_objects` đã quét), thuốc/liều, đồng thuận (sổ cái append-only), nhật ký kiểm toán (`audit_logs`), hồ sơ/hồ sơ y tế người dùng. **Kiểm soát tự động:** `test/unit/phase31.spec.ts` (a) liệt kê đúng các bảng mà `maintenance.ts` xóa, (b) khẳng định không file nguồn nào có `DELETE FROM` lên các bảng trên, (c) khẳng định ba công tắc ở §2 vẫn chặn job trong `worker.ts`.

## 4. Xóa theo yêu cầu người dùng (GDPR-like)
Phase 20 chỉ **ghi nhận yêu cầu và ngắt truy cập** (BD-33). Việc xóa thật sau 30 ngày, xử lý bản sao lưu và nghĩa vụ giữ tối thiểu **chưa được phê duyệt/chưa triển khai** → chặn production (xem `RELEASE_READINESS.md`).

## 5. Quyết định còn lại cho chủ sản phẩm/pháp lý
Thời hạn từng loại dữ liệu; ai được xóa/khôi phục; xử lý bản sao lưu khi người dùng xóa; lưu bất biến nhật ký kiểm toán ra kho ngoài (WORM); thời hạn giữ vị trí SOS.

## Phase 32 — dữ liệu lối sống
`lifestyle_entries` (kể cả bữa ăn/thói quen dinh dưỡng, Phase 33; căng thẳng, thư giãn, chất có hại, kết nối xã hội — **nhạy cảm**, Phase 34–35) và số đo đi kèm là dữ liệu sức khỏe tự khai: **không có job xóa tự động**. Người dùng xóa từng ghi nhận (xóa mềm, kèm số đo trong cùng giao dịch). Xóa thật/hết hạn lưu giữ chờ quyết định pháp lý như mọi dữ liệu sức khỏe (mục 5).

## Phase 35 — yêu cầu chăm sóc và lời nhắc
`care_tasks` (yêu cầu + trạng thái `open|done|declined|cancelled`, chỉ mã loại — không văn bản, không giá trị sức khỏe) và `care_nudges` (mã loại + ngày, dùng đếm giới hạn 3/ngày/cặp) là dữ liệu quan hệ gia đình, không phải dữ liệu sức khỏe. **Chưa có job xóa**; xóa cứng khi một trong hai tài khoản bị xóa (`ON DELETE CASCADE`). Thời hạn lưu sau khi hoàn thành/hủy chờ quyết định pháp lý (đề xuất mục 5: 1 năm); thông báo `care.*` hết hạn như thông báo thường.

## Phase 36 — mục tiêu và nhắc nhở lối sống
`lifestyle_goals` (pillar, đại lượng, mức người dùng chọn, trạng thái — **không văn bản tự do, không giá trị sức khỏe**; tiến độ không được lưu) và `lifestyle_reminders` (pillar, giờ, ngày lặp, múi giờ) là dữ liệu cấu hình của chính chủ; trụ cột nhạy cảm vẫn là dữ liệu nhạy cảm (chỉ chủ và người có `lifestyle_sensitive` đọc mục tiêu). **Chưa có job xóa**; xóa cứng khi tài khoản bị xóa (`ON DELETE CASCADE`); mục tiêu không bị xóa mà lưu trữ; nhắc nhở xóa được ngay. Thông báo `lifestyle.reminder` hết hạn như thông báo thường (180 ngày, mặc định tắt). Thời hạn lưu sau khi lưu trữ chờ quyết định pháp lý (mục 5).

## Phase 37 — báo cáo lối sống
Snapshot `health_reports` có mục lối sống lưu **số liệu tổng hợp** (đếm/tổng/trung bình, không văn bản tự do) của kỳ báo cáo; vẫn bất biến (không có quyền UPDATE/DELETE), owner-only và **được lọc lại theo quyền/consent hiện hành ở mỗi lần đọc** nên rút quyền/consent làm dữ liệu biến mất khỏi mọi lần hiển thị (nhưng chưa bị xóa khỏi bảng). **Chưa có job xóa snapshot theo tuổi** — chờ quyết định lưu giữ (mục 5); giữ snapshot chỉ gồm các mục người dùng đã chọn (liên kết từ giao diện chỉ chụp nhóm không riêng tư).
