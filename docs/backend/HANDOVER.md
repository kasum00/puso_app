# Bàn giao dự án PUSO — trạng thái cục bộ sau Phase 38 (nghiệm thu cục bộ)

> Xác minh cuối: `PHASE_38_1_REPORT.md`; artifact receipt `release/phase38_1-evidence/verification.json` ở gốc repo; lệnh máy tính/điện thoại ở runbook §10. Đọc kèm `PHASE_38_REPORT.md` (kết quả cổng cuối), `FINAL_ACCEPTANCE.md` (checklist + backlog) và `runbooks/local-operations.md` §9 (cài đặt/khởi động/tắt/xử lý sự cố). Các số trong bảng bên dưới là của Phase 31 nếu không ghi khác; số mới nhất: backend unit 243, integration 657 (41 suite), vitest 185, E2E mock 11, E2E thật 23.

> Tổng hợp từ các báo cáo phase hiện có; không thay thế chúng. **Hệ thống đạt mức sẵn sàng CỤC BỘ (dữ liệu tổng hợp). Chưa sẵn sàng staging/production** — xem `RELEASE_READINESS.md`. Mọi số đo hiệu năng là một máy, không phải bằng chứng quy mô.

## 1. Đã có gì
| Lớp | Nội dung | Nguồn |
|---|---|---|
| Frontend | React 19/Vite, 75 màn hình; chế độ `mock` (thiết kế) và `http` (backend thật) | `PHASE_29_REPORT.md`, `PHASE_29_1_REPORT.md`, `FRONTEND_API_MAPPING.md` |
| Backend | NestJS 11 (API + worker), Prisma, PostgreSQL 16, Redis/BullMQ, MinIO(S3), ClamAV, risk-engine khung | `SYSTEM_ARCHITECTURE.md`, `BACKEND_MODULE_DESIGN.md` |
| API | **147/154 operation `x-implemented`** (đếm trực tiếp từ `openapi.yaml`; Phase 32 thêm 6: lối sống tự khai; Phase 35 thêm 5: `/care-tasks` ×4 và nudge; Phase 36 thêm 7: mục tiêu ×3, nhắc nhở ×4; Phase 37 không thêm operation — mở rộng báo cáo) (`x-implemented: true`), hợp đồng `openapi.yaml` được kiểm tự động mỗi test tích hợp | `openapi.yaml`, `contract.spec.ts` |
| Bảo mật | Argon2id, OTP, JWT EdDSA, refresh rotation + cửa sổ phục hồi 3 s (BD-85), AccessPolicy/đồng thuận, nhật ký kiểm toán, rate limit, quét tệp fail-closed | `SECURITY_ARCHITECTURE.md`, `THREAT_MODEL.md` |
| Vận hành (Phase 31) | cảnh báo `/internal/ops-status`, sao lưu/khôi phục kiểm chứng, xác thực env, khóa xóa dữ liệu, runbook | `PHASE_31_REPORT.md`, `runbooks/` |

## 2. 75 màn hình (đếm từ `FRONTEND_API_MAPPING.md`, Phase 29.1)
| Trạng thái | Số màn | Ý nghĩa |
|---|---|---|
| **R** | **61** | nối API thật + trạng thái rỗng/lỗi trung thực |
| P | 2 | một phần: 04 (mục việc chăm sóc ẩn), 11 (nudge ẩn) |
| U | 2 | chưa có backend: 12d (care-task), 24 (thanh toán) |
| D23 | 7 | thiết bị — hoãn hợp lệ cùng Phase 23 |
| L | 3 | cục bộ/không cần backend |
Chế độ `http` không bao giờ phục vụ dữ liệu mock; chỉ một phần màn R có hành trình E2E riêng, phần còn lại kiểm bằng kiểu/đơn vị.

## 3. API đã triển khai theo nhóm (147/154 operation; nhóm `lifestyle` — 6 operation — xem `PHASE_32_REPORT.md`…`PHASE_34_REPORT.md`; nhóm `family` thêm yêu cầu chăm sóc/lời nhắc — `PHASE_35_REPORT.md`)
Xác thực/phiên/OTP · hồ sơ, hồ sơ sức khỏe, tiền sử, đồng thuận, nhật ký truy cập, yêu cầu xóa tài khoản · gia đình: lời mời, quan hệ, grant, yêu cầu quyền · số đo sức khỏe (đọc, chuỗi, baseline, nhập tay, lô ingest chế độ fixture) · cảnh báo, thông báo, SOS/khẩn cấp · thuốc/liều/tuân thủ · hồ sơ y tế + tệp (vé tải lên, quét, tải xuống) · cơ sở/bác sĩ/lịch/đặt lịch (`pending`), báo cáo + liên kết chia sẻ, mục tiêu/chương trình · trợ lý AI và insights (`AI_UNAVAILABLE` khi không có nhà cung cấp) · đánh giá nguy cơ (`not_available`). 14 operation còn lại là thiết kế chưa triển khai (care-task/nudge, `resources/owner`, thiết bị, thanh toán…).

## 4. Kiểm thử
| Bộ | Kết quả (lượt gate Phase 31) |
|---|---|
| Backend unit | 228/228 (10 suite) |
| Backend integration (DB/Redis/MinIO/ClamAV thật, theo hợp đồng OpenAPI) | 550/550 (33 suite), trên DB kiểm thử tạo mới |
| Frontend vitest | 157/157 (7 tệp) |
| E2E mock / E2E thật (backend + worker + ClamAV + MinIO thật) | mock 11/11; thật 14/14 |
| Bảo mật tự động | quét ẩn danh/BOLA/IDOR theo OpenAPI, TOCTOU vé tải lên, giới hạn tài nguyên (Phase 30–31) |
| Hiệu năng cục bộ | k6 đọc/ingest, quét tệp 15 MiB, clamd song song, sinh liều toàn cục (`PHASE_30_REPORT.md`, `PHASE_31_REPORT.md`) |
CI GitHub: workflow `backend-ci` **chưa từng chạy từ xa** (chưa push).

## 5. Hoãn có chủ đích / chưa làm
Phase 23 (thiết bị, ingest thật; chờ phần cứng BD-14/BD-50) · LLM thật · mô hình nguy cơ được thẩm định (BD-12; luôn `not_available`) · tích hợp bệnh viện · thanh toán · SMS/push thật (staging/production từ chối adapter `log`) · điều phối cấp cứu thật · care-task/nudge (BD-11) · xóa dữ liệu thật theo yêu cầu (BD-33).

## 6. Việc cần phụ thuộc ngoài hoặc quyết định sản phẩm
| Hạng mục | Cần |
|---|---|
| Hosting, IaC, secret manager, PITR, pager/on-call, dashboard | chọn nhà cung cấp sau đánh giá pháp lý (BD-15, L2) |
| SMS, push, LLM, hosting | hợp đồng + đánh giá pháp lý (L2/L3) |
| Pentest bên ngoài, ASVS L2 độc lập, tải quy mô thật | bên thứ ba / hạ tầng thật |
| CVE còn lại sau Phase 38.1 (9 HIGH/CRITICAL mỗi backend/migrate; 47 HIGH risk-engine; fixable ngoài OS xem báo cáo) | quyết định image nền |
| Văn bản đồng thuận, lưu giữ/xóa, thông báo vi phạm | pháp lý (L1) |
| Hạn mức dung lượng, thời hạn backfill 90 ngày, ngưỡng cảnh báo | chủ sản phẩm duyệt |
| Ngưỡng/baseline/nội dung chương trình lâm sàng | clinical owner |
| Break-glass, xuất audit bất biến | thiết kế + duyệt |

## 7. Tái hiện cục bộ
Khởi động/tắt/sao lưu/khôi phục: `runbooks/local-operations.md`. Biến môi trường: `ops:validate-env`. Tái tạo số đo: `npm run perf:serve` + `backend/perf/k6/*.js` (`PHASE_30_REPORT.md` §1).

## 8. Bản đồ phase → commit
`PHASE_REGISTRY.md` (bảng §1) là nguồn duy nhất; Phase 18 → 30 lần lượt `7322901 … 13ebeb1`, Phase 31 là commit kế tiếp.
