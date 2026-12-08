# Runbook — cảnh báo vận hành và ứng phó sự cố (Phase 31)

Nguồn cảnh báo: worker ghi `ops alert` (mức warn) mỗi phút và phục vụ `GET 127.0.0.1:3001/internal/ops-status` (chỉ loopback). **Chưa có kênh gọi người trực/dashboards** (chưa chọn nhà cung cấp; pager, Grafana = chặn staging). Ngưỡng ở `src/worker/ops-alerts.ts` là điểm khởi đầu, **không phải SLA**.

## 1. Mã cảnh báo → hành động
| Mã | Mức | Ý nghĩa | Hành động đầu tiên |
|---|---|---|---|
| `queue_backlog` (emergency) | critical | job SOS chờ > 30 s | Worker có chạy? `/healthz`. Redis? `docker compose logs worker`. Khởi động lại worker (an toàn: job at-least-once, khóa idempotent). |
| `queue_backlog` (khác) | warning | job chờ > 300 s | Như trên; kiểm `/internal/queue-stats` xem job `active` kẹt |
| `queue_failed_jobs` | warning/critical | job hết lượt thử (giữ 7 ngày) | Đọc log `job failed` (không có nội dung y tế); sửa nguyên nhân rồi thử lại job; emergency = critical |
| `outbox_stalled` | warning/critical | sự kiện outbox chưa chuyển sang hàng đợi > 60 s | Relay trong worker bị dừng/Redis lỗi; khởi động lại worker; không xóa hàng outbox |
| `scanner_down` | critical | clamd không trả lời PING | Hệ thống **fail closed**: tệp ở lại cách ly, không tải xuống được. `docker compose up -d clamav`, chờ nạp chữ ký, `recoverStuckScans` tự đưa tệp kẹt về hàng đợi |
| `signature_stale` / `signature_unknown` | warning | CSDL chữ ký > 3 ngày / không đọc được ngày | `docker compose exec clamav freshclam`; nếu không ra Internet, quyết định chấp nhận rủi ro bằng văn bản |
| `storage_down` | critical | kho đối tượng không với tới | Kiểm MinIO/S3, thông tin xác thực, đồng hồ máy (SigV4); API trả 503 trung thực |
| `scan_stuck` | warning | tệp chờ quét > 15 phút | Kiểm scanner/worker; `recoverStuckScans` chạy mỗi phút |
| `scanner_not_configured` | warning | không có `CLAMAV_HOST` | Tệp không bao giờ được phát hành — đúng thiết kế ở dev; không chấp nhận ở staging |

## 2. Mức độ và nhật ký sự cố
SEV1: mất/lộ dữ liệu sức khỏe, SOS không chuyển được, xác thực hỏng. SEV2: tệp/thông báo ngừng, suy giảm lớn. SEV3: còn lại. Mỗi sự cố ghi: thời điểm phát hiện, phạm vi (số người, loại dữ liệu — không chép dữ liệu), nguyên nhân gốc, hành động, bài học, chủ sở hữu hành động tiếp theo. **Nghi lộ dữ liệu cá nhân ⇒ báo pháp lý/DPO ngay** (nghĩa vụ thông báo phụ thuộc đánh giá pháp lý L1, chưa có).

## 3. Tình huống chuẩn
- **Lộ khóa JWT:** `jwt-key-rotation.md` §2. **Lộ `OTP_PEPPER`/`REFRESH_DERIVATION_KEY`:** đặt giá trị mới (khác nhau, ≥ 32 ký tự), khởi động lại api + worker; OTP đang bay mất hiệu lực, phục hồi refresh ≤ 3 s thất bại → người dùng đăng nhập lại; không mất dữ liệu.
- **Nghi chiếm phiên:** thu hồi phiên người dùng (bảng `auth_sessions`, `revoked_at`); reuse refresh token tự thu hồi cả họ phiên và tạo thông báo bảo mật (BD-56).
- **Worker ngừng dài:** khởi động lại; sinh liều bù tối đa 90 ngày (BD-86/90), `markMissed` đóng liều quá hạn; các liều cũ hơn 90 ngày không được tạo.
- **DB hỏng/mất:** `local-operations.md` §6; sau khôi phục chạy `db:status`, `db:drift`, `/readyz`.
- **Break-glass:** **chưa có** quy trình truy cập khẩn cấp vào dữ liệu người dùng; mọi truy cập đọc dữ liệu qua `AccessPolicy` + nhật ký. Không tạo đường vòng. Thiết kế break-glass (ai duyệt, ghi vết, thời hạn) = quyết định sản phẩm/pháp lý còn mở.
- **Yêu cầu xóa dữ liệu:** Phase 20 chỉ ghi nhận yêu cầu và ngắt truy cập (BD-33). Xóa thật **chưa được phê duyệt** (xem `RETENTION_POLICY.md`); không tự xóa.

## 4. Game day (cục bộ, đã chạy ở Phase 31 bằng test tự động)
Scanner chết/kho chết → `scanner_down`/`storage_down` trong ≤ 8 s (`phase31.spec.ts`); worker ngừng 33 ngày và 400 ngày → phục hồi/giới hạn đúng (`phase30-medjobs.spec.ts`); khôi phục sao lưu vào DB/MinIO tạm và đối chiếu SHA-256 (`ops:verify`); backlog/outbox/chữ ký cũ (`unit/phase31.spec.ts`). **Chưa** có game day con người/on-call.
