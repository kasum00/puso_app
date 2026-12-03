# BACKEND PROGRESS

## Phase 16–17 — System Architecture & Backend Design — ✅ Thiết kế xong, chờ review

**Ngày:** 2026-12-03 • **Frontend baseline:** `ee7f3eb` (không sửa mã frontend trong phase này).

### Đã làm
| Tài liệu | Nội dung chính |
|---|---|
| SYSTEM_ARCHITECTURE.md | Phạm vi, System Context + Container diagram, đánh giá công nghệ, phân tầng MVP/mở rộng/dài hạn, nguyên tắc |
| BACKEND_MODULE_DESIGN.md | 21 module nghiệp vụ + `files` + `common` cho 26 nhóm chức năng; Module Dependency diagram; mỗi module đủ 11 mục |
| DATABASE_DESIGN.md | DDL 64 bảng (PK/FK/CHECK/index/partition/vòng đời/lưu giữ/ownership), role DB |
| ERD.md | ERD Mermaid sinh từ DDL (6 miền + tổng quan) |
| HEALTH_DATA_ARCHITECTURE.md | Danh mục chỉ số, Ingestion sequence, trùng/muộn/thiếu/sai, rollup, baseline tạm thời, PostgreSQL vs TimescaleDB, offline |
| AUTHORIZATION_MATRIX.md | Hàm quyết định, preset, scope, ma trận endpoint × vai trò, Family Permission sequence, audit, test |
| SECURITY_ARCHITECTURE.md | Auth (Authentication sequence), rate limit, mã hóa, bí mật, audit, tối thiểu hóa, tệp, backup, sự cố, danh sách pháp lý cần xác minh |
| THREAT_MODEL.md | 35 mối đe dọa STRIDE + OWASP API Top 10 |
| API_DESIGN.md + openapi.yaml | Quy ước REST, SOS + Appointment Booking sequence, 38 mã lỗi, 133 operation / 117 path / 145 schema |
| FRONTEND_API_MAPPING.md | 75 màn → service → module → endpoint → bảng, 14 thay đổi hành vi, thứ tự thay mock |
| AI_INTEGRATION_ARCHITECTURE.md | Tách risk engine / insight / LLM, pipeline, guardrails, trạng thái trung thực |
| DEVICE_INTEGRATION_ARCHITECTURE.md | Định danh, pairing, phương án xác thực, lô, offline, firmware, chuyển chủ, 10 tài liệu phần cứng cần có |
| DEPLOYMENT_ARCHITECTURE.md | dev/staging/prod, Compose, env, migration, monitoring, CI, Deployment diagram |
| BACKEND_IMPLEMENTATION_PLAN.md | Phase 18–31 đủ mục tiêu/phạm vi/phụ thuộc/công việc/tests/tiêu chí/rủi ro/DoD |
| BACKEND_DECISIONS.md | BD-01…BD-20 + 11 câu hỏi mở |

### Đã kiểm chứng
- `openapi.yaml` hợp lệ theo `openapi-spec-validator` (OpenAPI 3.1); mọi `$ref` phân giải được; không trùng `operationId`.
- Mọi endpoint trong FRONTEND_API_MAPPING tồn tại trong bảng endpoint (kiểm tự động khi sinh).
- Mọi tên bảng nhắc trong mapping tồn tại trong DDL (64 bảng).
- Danh sách service mỗi màn được trích từ mã nguồn frontend, không suy đoán.
- Các khối Mermaid được render thử bằng mermaid 10.9.1 (xem PROGRESS.md mục Phase 16–17).
- Test frontend hiện có vẫn xanh (Vitest 142/142) — không có thay đổi mã.

### Chưa làm / giới hạn
- **Chưa có dòng code backend nào** (đúng phạm vi phase).
- Không có tài liệu phần cứng, lâm sàng, đối tác bệnh viện, nhà cung cấp SMS/LLM/hosting → các phần liên quan đánh dấu [EXT] / [CẦN XÁC NHẬN].
- Danh sách pháp lý là câu hỏi cho chuyên gia, **không** phải đánh giá tuân thủ.
- Ước lượng người-tuần là thô.

### Cần review trước Phase 18
1. Các quyết định **Mở**: BD-11, BD-14, BD-15.
2. Thay đổi hành vi so với demo: BD-19 (12c, 21a, 70), C1–C14.
3. 11 câu hỏi mở trong BACKEND_DECISIONS.

## Phase 18 — Backend Foundation — ✅ Xong (03/12/2026)

Kiến trúc Phase 16–17 được duyệt. Mã nằm trong `backend/` (README hướng dẫn chạy). Không có endpoint nghiệp vụ; frontend không đổi.

### Đã làm
| Hạng mục | Kết quả |
|---|---|
| Khung dự án | NestJS 11.2, TypeScript 5.9 strict, 2 process `api` (`dist/main.js`) và `worker` (`dist/worker.js`) |
| Cấu hình | zod-validated env, dừng khi thiếu biến, thông báo lỗi không in giá trị |
| Lỗi | RFC 9457 problem+json + `code` + `requestId`; danh mục 38 mã khớp API_DESIGN §5 (test tự động so với tài liệu) |
| HTTP | Prefix `/api/v1`; `/healthz`, `/readyz` ngoài prefix; body ≤ 1 MB; header bảo mật, `Cache-Control: no-store`; CORS chỉ đúng `APP_ORIGIN`; `X-Request-Id` |
| Validation / phân trang | `ZodValidationPipe` (strict, lỗi theo trường); cursor keyset mờ, limit 1–100 |
| Logging | pino (nestjs-pino), redaction token/cookie/mật khẩu/giá trị đo/SĐT/body |
| Idempotency | `@Idempotent()` + bảng `idempotency_keys`: replay, khác body → 422, đang chạy → 409, lỗi → nhả key, theo user + route, TTL 24 h |
| Outbox | `OutboxService.add(tx, …)` cùng transaction, chặn payload chứa giá trị sức khỏe; relay `FOR UPDATE SKIP LOCKED` → BullMQ `jobId=outbox-<id>` |
| Worker | Event router, job dọn idempotency (mỗi giờ) + outbox đã publish > 7 ngày (03:15 hằng ngày), liveness `127.0.0.1:3001/healthz` |
| Database | 2 migration SQL thô: `metric_definitions` (12 chỉ số, giới hạn kỹ thuật), `consent_purposes` (6 mục đích, **bản nháp version 0**), `idempotency_keys`, `outbox_events`, hàm `ensure_monthly_partitions`; role `puso_migrator` / `puso_app` / `puso_readonly`; `db:drift` |
| Hạ tầng dev | `docker-compose.yml` (Postgres 16.10, Redis 7.4; MinIO/ClamAV profile `files`; api/worker profile `app`), Dockerfile multi-stage chạy user `node` |
| CI | `.github/workflows/backend-ci.yml`: lint, typecheck, unit, migrate, drift, integration, build, audit (báo cáo), gitleaks, build image + Trivy |

### Đã kiểm chứng (chạy thật trên máy dev)
- Lint, typecheck, build: sạch.
- Unit 15/15; integration 31/31 trên Postgres 16 + Redis 7 thật (DB `puso_test`, Redis DB 15).
- `db:drift`: không lệch.
- `docker build` thành công; container `api` trả `/readyz` = ready; container `worker` khởi động.

### Chưa kiểm chứng / giới hạn
- Workflow GitHub Actions **chưa chạy** (chưa push); job gitleaks/Trivy chỉ được viết, chưa thực thi.
- `npm audit --omit=dev`: 4 cảnh báo mức cao trong Prisma 6 CLI → BD-21 (không `--force`).
- Văn bản đồng thuận là bản nháp; Phase 20 phải từ chối ghi đồng thuận với version 0 ngoài dev/test.
- `TestPrincipalGuard` (header `x-test-user`) chỉ tồn tại trong thư mục test.

## Phase 19 — Authentication — ⏸ Chưa bắt đầu
