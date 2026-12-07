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

## Phase 19 — Authentication — ✅ Xong trên dev (03/12/2026)

Frontend không đổi (vẫn chạy mock; nối API ở phase tích hợp).

### Đã làm
| Hạng mục | Kết quả |
|---|---|
| Endpoint | `POST /auth/register`, `/auth/otp/verify`, `/auth/otp/resend`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/sessions`, `DELETE /auth/sessions/{id}`, `POST /auth/sessions/revoke-others`, `/auth/recovery/start`, `/auth/recovery/complete`, `PUT /me/password`, và `GET /me` (chỉ đọc) |
| Mật khẩu | argon2id m = 19 MiB, t = 2, p = 1; dài 8–128 ký tự; chặn mật khẩu phổ biến theo danh sách cục bộ; rehash khi tham số thay đổi; băm giả khi không có user |
| OTP | 6 chữ số sinh từ CSPRNG; lưu `HMAC-SHA256(OTP_PEPPER, challengeId, code)`; so sánh constant-time; hết hạn sau 5 phút; tối đa 5 lượt nhập (đếm nguyên tử, không bị rollback); gửi lại sau 60 s; mỗi challenge gắn một mục đích; dùng một lần |
| Access token | JWT EdDSA (Ed25519), có `kid`, TTL 10 phút, đủ claims `iss/aud/sub/sid/role/iat/exp/jti` — BD-23 |
| Refresh | Token opaque 256-bit, DB chỉ lưu SHA-256. Mỗi lần refresh thì xoay token (`used_at`, `replaced_by`). Token cũ dùng lại, hoặc hai request đua nhau dùng cùng token, thì thu hồi cả phiên, ghi audit và trả `SESSION_REVOKED`. Phiên sống tối đa 30 ngày |
| Cookie / CSRF | `__Host-puso_rt; Path=/; HttpOnly; Secure; SameSite=Strict`. `/auth/refresh` bắt buộc header `X-Requested-With: puso` và Origin phải đúng `APP_ORIGIN` nếu request có gửi Origin |
| Thu hồi | `auth_sessions.revoked_at` cộng khóa `auth:revoked_sid:<sid>` trong Redis. `AuthGuard` toàn cục kiểm tra khóa này ở mỗi request và fail closed. Logout có hiệu lực ngay |
| Rate limit | Sliding window trên Redis (ZSET + Lua), dùng chung giữa các instance. Giới hạn OTP: 3/SĐT/15 phút, 10/SĐT/ngày, 20/IP/giờ. Đăng nhập: 30/IP/15 phút; 5 lần sai/tài khoản thì khóa 15 phút, báo SMS cho chủ tài khoản. Refresh: 30/phiên/phút. 60/IP/phút cho endpoint công khai; 300/user/phút. Khóa Redis chỉ chứa HMAC, không chứa SĐT hay IP thô |
| Chống dò tài khoản | Đăng ký và khôi phục luôn trả 202 với cùng hình dạng, dùng challenge mồi. Đăng nhập luôn trả `INVALID_CREDENTIALS`. Định danh không tồn tại cũng bị khóa như tài khoản thật — BD-24 |
| Audit | Bảng `audit_logs` (partition theo tháng, trigger chặn UPDATE/DELETE, `puso_app` chỉ có SELECT/INSERT) và `AuditService` — BD-25. Các sự kiện ghi lại: `auth.user.registered`, `auth.login.succeeded/failed/locked`, `auth.otp.attempts_exceeded`, `auth.refresh_token.reuse_detected`, `auth.session.revoked`, `auth.password.changed/reset` |
| SMS | Port `SmsSender` với adapter `log` chỉ dùng cho dev/test. Adapter trả `dev_logged` (**không bao giờ** trả `sent`) và che số điện thoại khi in log. Staging/production từ chối khởi động — BD-26 |
| Worker | Xóa OTP cũ hơn 24 giờ (chạy mỗi giờ). Xóa session đã hết hạn hoặc bị thu hồi quá 90 ngày (03:30). Tạo trước partition audit cho 3 tháng tới (02:00) |
| Cấu hình | Biến mới: `JWT_SIGNING_KEYS`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `OTP_PEPPER`, `LOG_HASH_PEPPER`, `SMS_PROVIDER`. Tạo khóa bằng `scripts/generate-jwt-key.js` |

### Đã kiểm chứng (chạy thật trên máy dev)
- Lint, typecheck, build: sạch. `db:drift`: không lệch.
- Unit 36/36. Integration 69/69, trên Postgres 16 + Redis 7 thật, chạy 3 lần liên tiếp đều xanh (gồm cả test so sánh thời gian).
- Test bảo mật đã có:
  - Xoay refresh token, phát hiện tái sử dụng, và trường hợp hai request đồng thời dùng cùng token.
  - OTP hết hạn, quá lượt nhập (cả khi đoán đồng thời), dùng lại, nhầm mục đích.
  - Không dò được tài khoản, xét cả nội dung phản hồi lẫn thời gian, với đăng ký, đăng nhập và khôi phục.
  - Cờ cookie.
  - Logout vô hiệu access token ngay lập tức.
  - Từng rate limit; khóa tài khoản.
  - CSRF trên `/auth/refresh`.
  - Không thu hồi được phiên của người khác.
  - Audit append-only và không chứa SĐT, mật khẩu, token hay IP.
  - Unit test JWT: giả mạo, `alg=none`, khóa lạ, xoay khóa.
- Smoke test với `dist/main.js`: register trả 202, `/me` không có token trả 401, log SMS dev đã che số điện thoại.

### Chưa làm / giới hạn
- **Chưa có nhà cung cấp SMS thật** → staging/production chưa khởi động được (BD-26). Tin "khóa tài khoản" và "số đã có tài khoản" cũng chỉ đi qua adapter log.
- Chưa có endpoint JWKS công khai (BD-23). Chưa có đăng nhập bằng OTP (`purpose=login`) và đổi số điện thoại (`phone_change`): đã có trong schema nhưng chưa có endpoint.
- Chưa có thủ tục khôi phục khi mất số điện thoại (SECURITY §1.3, [CẦN XÁC NHẬN]).
- Nếu 2 tab cùng refresh một token thì một tab bị coi là reuse và phiên bị thu hồi. Frontend phải gom refresh về một luồng (single-flight) khi tích hợp.
- Khóa tài khoản theo số lần sai có thể bị lợi dụng để chặn đăng nhập của nạn nhân (DoS). Đây là đánh đổi đã chấp nhận trong thiết kế. Chưa có CAPTCHA.
- Danh sách mật khẩu phổ biến còn nhỏ; chưa đối chiếu với danh sách mật khẩu đã bị lộ.
- Chưa kiểm thử xâm nhập. Đây **không** phải tuyên bố hệ thống đã an toàn hay tuân thủ.
- Workflow CI vẫn **chưa chạy** trên GitHub. `npm audit --omit=dev` vẫn còn 4 cảnh báo mức cao của Prisma 6 (BD-21).


## Phase 19.1 — Backend Foundation and Authentication Hardening — 🟡 Xong cục bộ, CI từ xa chưa kiểm chứng (06/12/2026)

Chi tiết, ma trận đóng phát hiện và số liệu kiểm thử: [`PHASE_19_1_REPORT.md`](PHASE_19_1_REPORT.md). Danh sách phase: [`PHASE_REGISTRY.md`](PHASE_REGISTRY.md). Frontend không đổi (checkpoint `ee7f3eb`).

### Đã làm
| Hạng mục | Kết quả |
|---|---|
| H-2 Hợp đồng API | `openapi.yaml` 0.2.0, 16 operation `x-implemented`; request body đồng bộ từ zod; mọi trao đổi integration được validate; route ↔ spec hai chiều — BD-27 |
| M-7 Trạng thái tài khoản | `AccountAccessService`, `SessionState` (PostgreSQL là nguồn sự thật), tạm ngưng/xóa thu hồi token ngay, throttle tách khỏi tạm ngưng — BD-29 |
| M-6 Đăng nhập OTP | `POST /auth/otp/login/start`, không bỏ qua tạm ngưng, không có mã chung — C15/C16 |
| M-1 SMS bất đồng bộ | Hàng đợi `sms-delivery`, mã niêm phong AES-256-GCM, không gửi mã hết hạn/bị thay thế — BD-28 |
| M-9 jose | `jose` 6.2 + `runbooks/jwt-key-rotation.md` — BD-23 |
| M-8 Phụ thuộc | `overrides` + image runtime không có Prisma CLI; spike Prisma 7: chưa nâng — BD-21 |
| M-3 Migration | Chỉ tiến, bất biến sau commit, test DB trống/nâng cấp/backup-restore, index A17-05 — `MIGRATION_POLICY.md` |
| M-10 Chống khóa tài khoản | Khóa theo (tài khoản, IP) + throttle tăng dần; audit `auth.password.change_failed` — BD-30 |
| M-5 Refresh (tài liệu) | FRONTEND_API_MAPPING §3.1; không grace period |
| M-2 Đồng bộ tài liệu | 14 tài liệu cập nhật; audit giữ nguyên làm bằng chứng lịch sử |
| Hardening | Test shutdown, test route public, CORS (SECURITY §1.6), hạ tầng dev, xóa mã không dùng |

### Giới hạn
- Workflow GitHub Actions **chưa chạy** (chưa push). Gitleaks/Trivy chạy cục bộ qua container — xem báo cáo.
- Nhà cung cấp SMS thật, quy trình xóa tài khoản đầy đủ (Phase 20), phân quyền gia đình (Phase 21) chưa làm.
- Chưa kiểm thử xâm nhập; không phải tuyên bố an toàn hay tuân thủ.


## Phase 20 — Identity, Health Profile, Consent and Audit — 🟡 Xong cục bộ, chờ review

Chi tiết, số liệu kiểm thử và ma trận tiêu chí: [`PHASE_20_REPORT.md`](PHASE_20_REPORT.md). Quyết định: BD-33…BD-36. CI GitHub chưa chạy (chưa push).

## Phase 21 — Access Control, Family Relationships and Data Sharing — 🟡 Xong cục bộ, chờ review

Chi tiết, ma trận truy vết, số liệu kiểm thử, sổ đăng ký lỗ hổng và đo hiệu năng: [`PHASE_21_REPORT.md`](PHASE_21_REPORT.md). Kiến trúc: [`ACCESS_CONTROL.md`](ACCESS_CONTROL.md). Quyết định: BD-37…BD-43.

### Đã làm
`AccessPolicy` (PDP, DENY mặc định), quan hệ gia đình, grant/preset, yêu cầu quyền, yêu cầu dữ liệu (phần trả lời), `/members/{id}/health-profile|medical-history`, audit đọc chéo, hook rút đồng thuận; email không còn là định danh; test thời gian có thành phần tất định; xóa tài khoản không cần Idempotency-Key (kiểm chứng đồng thời); Dockerfile gia cố.

### Đã kiểm chứng (chạy thật)
Unit 82, integration 216 (11 suite), lint/tsc/build/prisma validate/db:status/db:immutable/db:drift xanh, frontend 142/142, `npm audit --omit=dev` 0 lỗ hổng, Gitleaks sạch, Trivy `--ignore-unfixed` xanh.

### Chưa làm / giới hạn
17 phát hiện HIGH/CRITICAL OS chưa vá (chặn production); `care-tasks`/nudge; ghi `read_write`; đọc của cơ sở y tế; CI GitHub chưa chạy; văn bản đồng thuận pháp lý; quy trình xóa tài khoản thật.

## Phase 22 — Health Data Core — 🟡 Xong cục bộ, chờ review

Chi tiết, ma trận truy vết, 10 kiểm tra kế thừa Phase 21, kết quả gate và đo hiệu năng: [`PHASE_22_REPORT.md`](PHASE_22_REPORT.md). Kiến trúc: [`HEALTH_DATA_ARCHITECTURE.md`](HEALTH_DATA_ARCHITECTURE.md). Quyết định: BD-44…BD-49.

### Đã làm
`health_measurements` phân vùng tháng (+ partition mặc định, job tạo partition hằng ngày), sổ idempotency toàn cục, nhập tay CRUD + lịch sử (xóa mềm), ingest lô (chỉ fixture, mặc định `DEVICE_NOT_ASSIGNED`), provenance/chất lượng, rollup giờ/ngày tính lại từ dữ liệu thô, latest/series/baselines (`median_28d_v0`, không ngưỡng chẩn đoán), tích hợp `AccessPolicy` + audit, 8 operation OpenAPI mới (tổng 57).

### Đã kiểm chứng (chạy thật)
Unit 110, integration 295 (15 suite), lint/tsc/build/prisma validate/db:status/db:immutable/db:drift xanh, frontend 142/142, `npm audit --omit=dev` 0 lỗ hổng, Gitleaks sạch, Trivy `--ignore-unfixed` 0; hiệu năng trên ~0,7 triệu dòng tổng hợp (không suy diễn lên 50 triệu).

### Chưa làm / giới hạn
`npm audit` đầy đủ còn 20 moderate (devDependencies); 7 CVE OS không có bản vá; mục tiêu p95 ở 50M dòng chưa kiểm chứng; không kết nối thiết bị thật; CI GitHub chưa chạy. Phase 23 (thiết bị) chưa bắt đầu.

## Phase 23 — Devices & Ingestion thật — ⏸ HOÃN (HARDWARE UNAVAILABLE)

Quyết định của chủ dự án: hoãn **toàn bộ** phase (BD-50). Chi tiết phụ thuộc và phần còn lại của lộ trình: [`PHASE_23_DEFERRAL_REPORT.md`](PHASE_23_DEFERRAL_REPORT.md).

### Đã làm
Không có mã nào. Mốc hiện tại vẫn là Phase 22 (`a763c9c`); không migration mới; ingest Phase 22 và khóa production giữ nguyên.

### Chưa làm / lý do
Toàn bộ phạm vi Phase 23: chưa có phần cứng, tài liệu hay SDK; tiêu chí chấp nhận gốc chưa đạt; BD-14 mở.

## Phase 24 — Alerts, Notifications, Emergency — 🟡 Xong cục bộ có giới hạn, **chưa sẵn sàng production**

Chi tiết, ma trận truy vết, kết quả gate và bằng chứng hai tài khoản: [`PHASE_24_REPORT.md`](PHASE_24_REPORT.md). Quyết định: BD-51…BD-57.

### Đã làm
21 operation (tổng 78); migration `20261208000000_alerts_notifications_emergency`; registry quy tắc rỗng (không cảnh báo lâm sàng tự động); hộp thư thông báo thật phía máy chủ; adapter SMS/push trung thực (`not_supported`); SOS (đếm ngược → kích hoạt → kết thúc/hủy, `dispatchStatus` hằng `not_supported`); liên hệ khẩn cấp; thẻ y tế tự khai; vị trí theo đồng thuận; hàng đợi khẩn cấp ưu tiên + chỉ số giám sát; thông báo tái sử dụng refresh token (M-4).

### Chưa làm / giới hạn
Không SMS/push thật, không báo liên hệ ngoài PUSO, không điều phối cấp cứu; tiêu chí staging gốc chưa đạt; không cảnh báo thiết bị (Phase 23 hoãn); quy tắc lâm sàng chưa duyệt; chưa có cảnh báo vận hành hàng đợi; 17 phát hiện OS; CI GitHub chưa chạy. Phase 25 xem bên dưới.

## Phase 25 — Thuốc, hồ sơ y tế, tệp — 🟡 Xong cục bộ có giới hạn, **chưa sẵn sàng production**

Chi tiết, ma trận truy vết, kết quả gate, đo hiệu năng: [`PHASE_25_REPORT.md`](PHASE_25_REPORT.md). Quyết định: BD-57 (phụ lục), BD-58…BD-63.

### Đã làm
11 operation (tổng 89); migration `20261209000000_medications_records_files` (thứ 12); thuốc/lịch hằng ngày/dose events/tuân thủ 14 ngày/nhắc in-app; hồ sơ y tế `user_upload/unverified`; tải lên presigned → quarantine → ClamAV fail-closed → clean → tải xuống presigned 60 s; thẻ y tế có thuốc; rà soát BD-57 (cửa sổ đọc cấu hình được; xóa dữ liệu tắt mặc định).

### Đã kiểm chứng (chạy thật)
Unit 160, integration 445 (23 suite), frontend 142/142, lint/tsc/build/prisma validate/db:status/db:immutable/db:drift xanh, `npm audit --omit=dev` 0, Gitleaks sạch, Trivy `--ignore-unfixed` 0 (backend, migrate, minio, clamav digest mới); hiệu năng đo trên máy dev, không cam kết dịch vụ.

### Chưa làm / giới hạn
`npm audit` đầy đủ 20 moderate (devDependencies); 17 phát hiện HIGH/CRITICAL OS của image backend/migrate khi không `--ignore-unfixed` (chặn production); không sửa/xóa hồ sơ; presigned URL không thu hồi ≤ 60 s; ClamAV chưa giám sát chữ ký; chưa có nhà cung cấp S3 production; lỗi OTP nhạy tải chưa xác định nguyên nhân (không chắc chắn); CI GitHub chưa chạy; frontend chưa nối API. Phase 26 chưa bắt đầu.

## Phase 26 — Danh bạ, lịch hẹn, báo cáo, chương trình, mục tiêu — 🟡 Xong cục bộ có giới hạn, **chưa sẵn sàng production**

Chi tiết, ma trận truy vết, kết quả gate, phát hiện, phạm vi Phase 27: [`PHASE_26_REPORT.md`](PHASE_26_REPORT.md). Quyết định: BD-64…BD-69.

### Đã làm
31 operation (tổng 120); migration `20261210000000_directory_appointments_reports_programs` (thứ 13; 14 bảng; **không seed**: danh bạ và chương trình thật khởi đầu rỗng); danh bạ + lịch trống `source: none`; lịch hẹn là yêu cầu `pending` (đặt song song cùng slot ⇒ một thắng, một `SLOT_TAKEN`); báo cáo cá nhân/gia đình + snapshot bất biến **lọc lại theo quyền hiện tại** ở mọi lần đọc; link chia sẻ (token chỉ hash, hết hạn 410, thu hồi 404); chương trình duyệt-bất-biến + tiến độ; mục tiêu + check-in; `GET /me/provider-connections` + intake yêu cầu dữ liệu phía PUSO (không HTTP); CI khởi chạy MinIO + ClamAV (chưa chạy trên GitHub).

### Đã kiểm chứng (chạy thật)
Unit 170, integration 461 (25 suite, gồm 16 test Phase 26), frontend 142/142, lint/tsc/build/prisma validate/db:status/db:immutable/db:drift xanh, `npm audit --omit=dev` 0; kết quả Gitleaks/Trivy/Docker: xem `PHASE_26_REPORT.md` §2.

### Chưa làm / giới hạn
Không có phía cơ sở (xác nhận lịch, follow-up thật, đọc dữ liệu); nguồn danh bạ/lịch và nội dung chương trình được duyệt lâm sàng chưa có; chia sẻ báo cáo cho `user`/`provider` chưa hỗ trợ; mọi chặn production cũ giữ nguyên (17 phát hiện OS của image, CI GitHub chưa chạy, `npm audit` đầy đủ 20 moderate, frontend chưa nối API — Phase 29). Bài test Phase 25 `medications.spec` phụ thuộc kích thước DB test dùng chung (đã nới timeout 30 s; cách ly DB test là Phase 31).

## Phase 27 — Trợ lý AI và Insight — 🟡 Xong cục bộ có giới hạn, **chưa sẵn sàng production**

Chi tiết, truy vết, kết quả gate, ranh giới an toàn, phạm vi Phase 28: [`PHASE_27_REPORT.md`](PHASE_27_REPORT.md). Quyết định: BD-70…BD-74.

### Đã làm
5 operation (tổng 125); migration `20261211000000_ai_assistant_insights` (thứ 14; 3 bảng; không seed); cổng `LlmGateway` (mặc định **không có nhà cung cấp ⇒ 503 `AI_UNAVAILABLE`**); ngữ cảnh tối thiểu kiểm lại quyền + consent mỗi tin (trước và sau khi gọi mô hình); guardrail khẩn cấp/đầu ra/che định danh; hội thoại 90 ngày có xóa và purge; insight template có version (`not_available` khi chưa có ngưỡng duyệt).

### Đã kiểm chứng (chạy thật)
Unit 209, integration 488 (27 suite), frontend 142/142, lint/tsc/build/prisma validate/db:* xanh, `npm audit --omit=dev` 0, Trivy `--ignore-unfixed` 0, Gitleaks sạch (trừ `.env` dev cục bộ). **Chỉ dùng bộ điều hợp xác định: không có mô hình thật nào được gọi hay đánh giá.**

### Chưa làm / giới hạn
Nhà cung cấp LLM thật + đánh giá pháp lý (L2/L3); từ khóa khẩn cấp và ngưỡng insight chưa được clinical owner duyệt; deny-list đầu ra là nỗ lực tốt nhất; `risk-assessment` thuộc Phase 28; mọi chặn production cũ giữ nguyên.

## Phase 28 — Tích hợp nguy cơ (khung) — 🟡 Xong cục bộ có giới hạn, **chưa sẵn sàng production**

Chi tiết, truy vết, kết quả gate, giới hạn, phạm vi Phase 29: [`PHASE_28_REPORT.md`](PHASE_28_REPORT.md). Quyết định: BD-75…BD-78.

### Đã làm
2 operation (tổng 127); migration `20261212000000_risk_integration` (thứ 15; 2 bảng; không seed); registry model + trigger chặn kết quả từ model chưa duyệt; `GET /members/{id}/risk-assessment` (+ `/history`) mặc định `not_available`; cổng `RiskEngine`/client FastAPI; hợp đồng `risk-engine.openapi.yaml` + khung `risk-engine/`; purge hội thoại AI tắt mặc định.

### Chưa làm
Mô hình nguy cơ đã thẩm định (EXT); quy trình clinical owner; nối frontend (Phase 29); mọi chặn production cũ.

## Phase 29 — Frontend Integration — 🟡 Xong cục bộ một phần, **chưa sẵn sàng production**

Chi tiết, ma trận 75 màn, E2E, giới hạn, phạm vi Phase 30: [`PHASE_29_REPORT.md`](PHASE_29_REPORT.md). Quyết định: BD-79…BD-81.

### Đã làm
`apiClient` + `httpServices` cho 10 nhóm; refresh single-flight đa tab; trạng thái trung thực rủi ro/AI/SOS/thuốc; 7 E2E thật; ma trận 75 màn.

### Chưa làm
Nhóm user, health, appointment, record, report, device (Phase 23 hoãn); mời/phân quyền gia đình; tải tệp; báo cáo/link; mọi chặn production cũ.
