# PHASE 16–19 — RETROSPECTIVE AUDIT

> **Ngày:** 03/12/2026 • **Phạm vi:** `ee7f3eb` (Frontend RC) → `283570e` (HEAD, `main`) • **Người thực hiện:** Claude (tự kiểm toán mã do chính mình viết — xem §0.3).
> Đợt audit này **không sửa mã nguồn**, không rollback, không chạy migration phá hủy, không push. File duy nhất được tạo là tài liệu này.

---

## 0. Phương pháp và giới hạn

### 0.1 Cách kiểm
- **Đối chiếu tĩnh** tài liệu `docs/backend/*` với mã trong `backend/`: so DDL, module, endpoint, mã lỗi và OpenAPI bằng cách đọc file và dùng script.
- **Chạy lại toàn bộ lệnh kiểm** có trong `package.json` của frontend và backend (§6).
- **Khởi động thật** API và worker từ `dist/` với môi trường development, gọi các endpoint public và kiểm tra cấu hình production bị từ chối.
- **Quét bí mật** trong mọi commit `ee7f3eb..HEAD` bằng `git grep` với các mẫu khóa riêng, JWK `d` và pepper. Máy không cài `gitleaks`.

### 0.2 Thang phân loại
- **Trạng thái:**
  - **Implemented and verified** = có mã và có test hoặc lần chạy thật chứng minh.
  - **Implemented but unverified** = có mã nhưng chưa chạy hoặc chưa có bằng chứng.
  - **Partially implemented**, **Missing**, **Deferred** (thuộc phase sau theo plan), **Out of scope**.
- **Rủi ro:**
  - **Critical** = có thể khai thác ngay, gây mất dữ liệu hoặc chiếm tài khoản.
  - **High** = chặn nghiệm thu, hoặc lỗ hổng nghiêm trọng khi lên môi trường thật.
  - **Medium** = cần sửa trước khi tích hợp hoặc trước khi vận hành.
  - **Low** = cải thiện.

### 0.3 Giới hạn của đợt audit
- Người audit cũng là người viết mã Phase 18–19, nên dễ có điểm mù. Báo cáo này **không thay thế** review độc lập hay kiểm thử xâm nhập.
- GitHub Actions **chưa từng chạy**, vì chưa push. Mọi kết luận về CI là **unverified**.
- Không kiểm thử tải. Không kiểm thử trên Linux, ngoài phần build Docker image.
- Docker Desktop đã tắt khi bắt đầu audit (sau khi máy khởi động lại). Tôi đã bật lại; container `postgres`/`redis` được khởi động lại, không xóa volume.

---

## 1. Git history review

| Commit | Phase | Ngày (+07) | Thêm / Sửa / Xóa | Nội dung |
|---|---|---|---|---|
| `ee7f3eb` | 12–15 (mốc) | — | — | Frontend Release Candidate |
| `db89007` | 16–17 | 03/12 08:23 | 17 A / 4 M / 0 D (21 file, +13 846) | 17 tài liệu `docs/backend/` + `openapi.yaml`; sửa `CHANGELOG.md`, `README.md`, `docs/PROGRESS.md`, `docs/BACKEND_INTEGRATION_PLAN.md` |
| `7322901` | 18 | 03/12 10:24 | 49 A / 4 M / 0 D (53 file, +11 458) | `backend/` (NestJS, Prisma, BullMQ, Compose, Dockerfile, 2 migration, 46 test), `.github/workflows/backend-ci.yml`, cập nhật tài liệu |
| `283570e` | 19 | 03/12 10:49 | 28 A / 20 M / 0 D (48 file, +2 859 / −22) | Module auth/users, crypto/JWT/rate-limit/audit/SMS, migration `20261204000000_auth`, test (36 unit / 69 integration), tài liệu BD-23…26 |

**Kiểm tra phạm vi:**
- `git diff --name-status ee7f3eb HEAD` **không có thay đổi** trong `src/`, `public/`, `index.html`, `vite.config.ts` hay `package.json` của frontend. Frontend được bảo toàn tại `ee7f3eb` ✅.
- Thay đổi ngoài thư mục `backend/` và `docs/backend/`: `CHANGELOG.md`, `README.md`, `docs/PROGRESS.md`, `docs/BACKEND_INTEGRATION_PLAN.md` (chỉ tài liệu) và `.github/workflows/backend-ci.yml`.
- Không có commit xóa file. Không có commit nào chứa `.env`, `node_modules` hay `dist`.

**Thay đổi ngoài phạm vi hoặc lệch quy trình:**

| # | Mô tả | Đánh giá |
|---|---|---|
| G1 | Phase 19 sửa một test của Phase 18. `kernel.spec.ts` có test redaction bị flaky vì pid có thể chứa "141" | Hợp lý, đã ghi trong CHANGELOG. Low |
| G2 | Migration auth bị **sửa sau khi đã áp dụng** vào DB dev (thêm `dev_logged`, `password_reset`). Tôi đã xóa bảng auth và dòng `_prisma_migrations` trên DB dev rồi migrate lại. Thao tác này xảy ra trước commit | Không ảnh hưởng ai khác (chưa push). Tuy vậy, sửa migration đã áp dụng là thói quen cần cấm từ nay. Low |
| G3 | `audit_logs` và `AuditService` được đưa lên từ Phase 20 sang Phase 19 (BD-25) | Có ghi quyết định. Phase 20 cần trừ phần này khỏi kế hoạch. Low |
| G4 | Phase 18 được commit theo yêu cầu "commit" của người dùng. Tôi **bắt đầu** Phase 18 sau câu "Approve, start Phase 18". Phase 19 được bắt đầu theo câu "lam tiep phase 19 di". **Không có bước nghiệm thu riêng** cho Phase 18 trước khi làm Phase 19 | Đây là lý do của đợt audit này. Medium (quy trình) |
| G5 | Lời nhắn commit chính xác. Tài liệu tiến độ và quyết định được cập nhật cùng commit | OK |

---

## 2. Phase 16 — System Architecture review

| ID | Yêu cầu | Trạng thái | Bằng chứng | Test | Hạn chế | Rủi ro | Hành động đề xuất |
|---|---|---|---|---|---|---|---|
| A16-01 | Tài liệu kiến trúc hệ thống (context, container) | Implemented and verified (tài liệu) | `SYSTEM_ARCHITECTURE.md` | Mermaid render được (Phase 16–17) | Chỉ là thiết kế | Low | — |
| A16-02 | Modular monolith, 2 process api/worker | Implemented and verified | `src/main.ts`, `src/worker.ts`, `app.module.ts` | Smoke test api + worker (§6.3) | — | Low | — |
| A16-03 | Stack: NestJS, PostgreSQL 16, Redis/BullMQ, Prisma, zod, pino | Implemented and verified | `backend/package.json` (pin phiên bản chính xác), `docker-compose.yml` | Integration test trên PG 16.10 và Redis 7.4 | Prisma 6 còn cảnh báo audit (BD-21) | Medium | Spike Prisma 7 (BD-21) |
| A16-04 | Ranh giới module: import chéo chỉ qua `index.ts` | Implemented and verified | `eslint.config.mjs` (rule boundary), `modules/*/index.ts` | `npm run lint` sạch | Chỉ chặn đường dẫn tương đối `../x/...` | Low | — |
| A16-05 | Cấu trúc thư mục module `controllers/ application/ domain/ infrastructure/ dto/` (MODULE_DESIGN §3) | Partially implemented | `src/modules/auth/*`: cấu trúc phẳng | — | Lệch quy ước đã viết | Low | Chọn một: cập nhật quy ước theo cấu trúc phẳng cho module nhỏ, hoặc tái cấu trúc trước khi có module lớn |
| A16-06 | Tên và vị trí module: `identity`, `audit`, `notifications` | Partially implemented | Mã dùng `modules/users` (thay `identity`), `common/audit` (thay `modules/audit`), `infra/sms` (thay `notifications`) | — | Tài liệu và mã gọi khác tên | Low | Cập nhật MODULE_DESIGN, hoặc đổi tên `users` → `identity` ở Phase 20 |
| A16-07 | Public interface `AuthService.verifyAccessToken`, `SessionService.revokeAllForUser` | Partially implemented | Thực tế là `AccessTokenService.verify` (common) và `SessionsService.revoke` (chưa export qua `modules/auth/index.ts`) | — | Module khác (Phase 20 deletion-request) chưa có API công khai để thu hồi phiên | Medium | Export `SessionsService` (hoặc `revokeAllForUser`) qua index trước Phase 20 |
| A16-08 | Luồng dữ liệu: outbox → BullMQ → worker | Implemented and verified | `outbox.service.ts`, `outbox.relay.ts`, `worker/event-router.ts` | `database.spec.ts` (transactional outbox, worker process) | Chưa có consumer nghiệp vụ | Low | — |
| A16-09 | Sự kiện auth `auth.user.registered`, `auth.session.created/revoked`, `auth.refresh_token.reuse_detected` (MODULE_DESIGN §4.1) | Missing | Chỉ ghi `audit_logs`, **không** phát outbox event | — | Không có kênh cho `notifications` | Medium | Phát outbox event khi xây `notifications` |
| A16-10 | Kiến trúc bảo mật (SECURITY_ARCHITECTURE) | Implemented and verified cho phần auth §1–§2; phần còn lại Deferred | Xem §5 | — | §3 (mã hóa trường), §6 (tệp), §7 (backup), §8 (sự cố) chưa triển khai | — | Theo plan |
| A16-11 | Kiến trúc triển khai: Compose dev, Dockerfile, CI | Implemented; **CI unverified** | `docker-compose.yml`, `Dockerfile`, `.github/workflows/backend-ci.yml` | `docker build` thành công (Phase 18, 19); argon2 native chạy trong image | Chưa có staging/prod, TLS hay reverse proxy | High (CI) | Push lên nhánh và chạy CI (cần người dùng cho phép) |
| A16-12 | Kiến trúc AI | Deferred (chỉ có tài liệu) | `AI_INTEGRATION_ARCHITECTURE.md` | — | Không có mã | — | Phase plan sau |
| A16-13 | Kiến trúc thiết bị | Deferred (chỉ có tài liệu) | `DEVICE_INTEGRATION_ARCHITECTURE.md` | — | Thiếu 10 tài liệu phần cứng [EXT] | — | Phase plan sau |
| A16-14 | Tài liệu và mã nhất quán | Partially | Xem A16-05/06/07/09, A17-03, A17-11 | — | Tài liệu thiết kế chưa cập nhật theo các thay đổi của Phase 19 | Medium | Cập nhật DATABASE_DESIGN, MODULE_DESIGN §4.1 và API_DESIGN/openapi |

---

## 3. Phase 17 — Database & API design review

### 3.1 Phần đã triển khai so với phần mới thiết kế

| Hạng mục | Thiết kế | Đã triển khai (có trong DB/mã) |
|---|---|---|
| Bảng | 64 (`DATABASE_DESIGN.md`) | **10**: `metric_definitions`, `consent_purposes`, `idempotency_keys`, `outbox_events`, `users`, `user_profiles`, `otp_challenges`, `auth_sessions`, `refresh_tokens`, `audit_logs` (+ partition) — kiểm bằng `pg_class` trên DB dev |
| Hàm SQL | `ensure_monthly_partitions` | 1 hàm, cùng trigger `audit_logs_append_only` |
| Operation API | 133 operation / 117 path / 145 schema (`openapi.yaml`, validator xanh) | **13** endpoint nghiệp vụ (12 `/auth/*` + `PUT /me/password`) + `GET /me`, cùng `/healthz` `/readyz` |
| Prisma model | — | 10 model tương ứng; `db:drift` sạch |

54 bảng và khoảng 119 operation còn lại **chỉ là thiết kế** cho Phase 20–31.

### 3.2 Bảng đánh giá

| ID | Yêu cầu | Trạng thái | Bằng chứng | Test | Hạn chế | Rủi ro | Hành động |
|---|---|---|---|---|---|---|---|
| A17-01 | Schema, ERD (thiết kế) | Implemented and verified (tài liệu) | `DATABASE_DESIGN.md`, `ERD.md` | Kiểm tự động khi sinh (Phase 16–17) | — | Low | — |
| A17-02 | Prisma model khớp migration | Implemented and verified | `prisma/schema.prisma` | `npx prisma validate` ✅, `npm run db:drift` ✅ | `migrate diff` bỏ qua CHECK, partial index và hàm (BD-05) | Low | — |
| A17-03 | DDL triển khai khớp DDL thiết kế | Partially implemented | So `DATABASE_DESIGN.md` với `20261204000000_auth/migration.sql` | — | **Lệch chưa ghi lại vào DATABASE_DESIGN:** `users.email` là `text` có CHECK lowercase (thiết kế ghi `citext`); `otp_challenges.delivery_status` thêm `suppressed` và `dev_logged`; `attempts BETWEEN 0 AND 5`; `auth_sessions.revoke_reason` thêm `password_reset` và CHECK cặp `revoked_at`/`revoke_reason`; `audit_logs.actor_type` thêm `anonymous` và CHECK định dạng `action`; `users` có thêm CHECK `active ⇒ phone_verified_at`; `puso_app` **không** có DELETE trên `users`/`user_profiles` (chặt hơn thiết kế) | Medium | Cập nhật DATABASE_DESIGN theo migration thực tế |
| A17-04 | Constraint (CHECK, UNIQUE, FK) | Implemented and verified | migration SQL | `database.spec.ts`, `auth.spec.ts` (append-only, quyền role) | — | Low | — |
| A17-05 | Index | Partially implemented | `otp_challenges_phone_created_idx`, `auth_sessions_user_active_idx` (partial), `refresh_tokens_session_idx`, `audit_logs_*` | — | **Thiếu index** cho FK `otp_challenges.user_id` và `refresh_tokens.replaced_by` (cascade xóa user/session sẽ quét tuần tự), cho `otp_challenges.created_at` và `auth_sessions.expires_at/revoked_at` (job dọn). `retire()` lọc theo `user_id` | Low (dev), Medium khi có dữ liệu lớn | Thêm index bằng migration mới (không sửa migration cũ) |
| A17-06 | Foreign key / ON DELETE | Implemented and verified | `ON DELETE CASCADE` user→profile/otp/session→refresh_token; `audit_logs` cố ý không có FK | `database.spec` (cascade refresh token khi purge session) | — | Low | — |
| A17-07 | Data ownership (bảng thuộc module) | Implemented (auth/identity) | `password_hash` chỉ đọc trong `modules/auth` | — | Chưa có test tự động chặn module khác đọc `password_hash` | Low | Có thể thêm rule lint sau |
| A17-08 | Data provenance (nguồn số đo, thiết bị) | Deferred | Chỉ có thiết kế (`health_measurements.source`…) | — | — | — | Phase 22 |
| A17-09 | Authorization matrix | Deferred | `AUTHORIZATION_MATRIX.md`; mã mới có **xác thực** (AuthGuard) | — | **Chưa có `access` module, `@RequireScope`, AccessPolicy.** Test auth **không** chứng minh phân quyền dữ liệu sức khỏe hay gia đình | High nếu bị hiểu nhầm là đã có | Phase 21 (trước mọi endpoint `/members/{id}/…`) |
| A17-10 | OpenAPI 3.1, versioning `/api/v1` | Implemented (tài liệu + prefix) | `openapi.yaml`; `API_PREFIX = 'api/v1'` (`bootstrap.ts`) | Test `/healthz` ngoài prefix | — | Low | — |
| A17-11 | Endpoint triển khai khớp `openapi.yaml` (DoD chung: "OpenAPI sinh từ code và khớp") | **Missing** (không sinh OpenAPI từ code) / có lệch | Không có `@nestjs/swagger` hay contract test | — | **Mã lỗi hoặc status có trong mã nhưng thiếu trong spec:** refresh `403 FORBIDDEN` (CSRF) và `429`; otp/resend `400 OTP_INVALID`, `422`; recovery/start `422`; recovery/complete `429 OTP_ATTEMPTS_EXCEEDED`; `PUT /me/password` `423 ACCOUNT_LOCKED` và `429`; mọi endpoint có token đều có thể trả `429` (300/user/phút); login `422`. `Me.onboardingCompletedAt` không được trả về (optional) | **High** (DoD chưa đạt) | Trước Phase 20: thêm contract test so response thực với `openapi.yaml`, cập nhật spec. Có thể sinh OpenAPI từ zod sau |
| A17-12 | Quy ước lỗi RFC 9457 + 38 mã | Implemented and verified | `error-codes.ts`, `problem.filter.ts` | Unit test so danh mục với API_DESIGN §5; integration 404/413/422 | — | Low | — |
| A17-13 | Frontend API mapping cho 75 màn | Implemented and verified (tài liệu) | `FRONTEND_API_MAPPING.md` §2: đếm lại đúng **75** màn | Kiểm khi sinh (Phase 16–17) | Màn 02 có link **"Đăng nhập bằng OTP"** nhưng thiết kế §6.1 **không có** endpoint bắt đầu đăng nhập OTP (`purpose=login` chỉ có trong schema). Frontend `verifyOtp(code)` không gửi `challengeId`. Gợi ý mật khẩu "từ 6 ký tự" trái với backend (≥ 8) | Medium | Quyết định sản phẩm: bỏ link hoặc thêm `POST /auth/otp/login/start`; ghi vào mục C-list của mapping |
| A17-14 | Lưu giữ / xóa dữ liệu | Partially implemented | Job: idempotency 24 h, outbox 7 ngày, OTP 24 h, session 90 ngày sau hết hạn/thu hồi (`worker/maintenance.ts`) | `database.spec` (auth retention, purge) | `audit_logs` giữ ≥ 2 năm [CẦN XÁC NHẬN pháp lý] — chưa có job lưu trữ lạnh; xóa tài khoản (30 ngày) thuộc Phase 20 | Low | Phase 20/sau |
| A17-15 | Đáp ứng 75 màn frontend | Thiết kế: đủ (75/75 có dòng mapping). Triển khai: chỉ phủ 01–02b, 20 (logout), 21 (đổi mật khẩu, phiên) | — | — | Các màn còn lại vẫn chạy mock | — | Theo plan |

---

## 4. Phase 18 — Backend Foundation review

| ID | Yêu cầu | Trạng thái | Bằng chứng | Test | Hạn chế | Rủi ro | Hành động |
|---|---|---|---|---|---|---|---|
| B18-01 | Cấu trúc NestJS | Implemented and verified | `backend/src/{config,common,infra,modules}` | build / lint | — | Low | — |
| B18-02 | TypeScript strict | Implemented and verified | `tsconfig.json` (`strict`, CommonJS, decorators) | `npm run typecheck` ✅ | — | Low | — |
| B18-03 | Modular + DI | Implemented and verified | `CoreModule` @Global, `AuthModule`, `UsersModule` | Integration test khởi tạo app thật | `consistent-type-imports` tắt (bắt buộc cho DI) | Low | — |
| B18-04 | PostgreSQL + role tối thiểu quyền | Implemented and verified | `docker/postgres/init/01-roles.sh`; GRANT trong từng migration | `database.spec` "database roles (least privilege)"; app không TRUNCATE hay DELETE được audit/users | — | Low | — |
| B18-05 | Prisma + migration SQL viết tay | Implemented and verified | `prisma/migrations/*`, `scripts/prisma-as-migrator.js` | `migrate status`: 3 migration, up to date; drift sạch | **Không có migration lùi và không test lùi** (DoD chung yêu cầu "migration tiến/lùi được test") | Medium | Viết `down.sql` cho từng migration và test trên DB tạm, hoặc sửa DoD (chính sách chỉ tiến + backup) có lý do |
| B18-06 | Docker Compose | Implemented and verified | `docker-compose.yml` (cổng chỉ bind 127.0.0.1) | Chạy lại trong audit; container healthy | MinIO/ClamAV khai báo nhưng chưa dùng | Low | — |
| B18-07 | Env config + validation | Implemented and verified | `config/env.ts` (zod, superRefine) | Unit: thiếu biến, không in giá trị, từ chối log SMS ở production. Chạy thật `NODE_ENV=production` → thoát với lỗi tên biến | — | Low | — |
| B18-08 | Global validation pipe | Partially implemented | `ZodValidationPipe` gắn **từng route** (không global) | Unit + integration (422, unknown field) | Route mới quên gắn pipe sẽ nhận body chưa kiểm | Low | Có thể thêm test hoặc lint bắt buộc khi có nhiều module |
| B18-09 | Exception filter | Implemented and verified | `problem.filter.ts` | Integration: 404, 413, JSON hỏng → 422, requestId | — | Low | — |
| B18-10 | Quy ước request/response | Implemented and verified | prefix, `no-store`, problem+json | `http.spec.ts` | — | Low | — |
| B18-11 | Logging + redaction | Implemented and verified | `logger.ts`: serializer chỉ id/method/path, không IP, không query; `REDACT_PATHS` | Unit test redaction (đã khử flaky ở Phase 19) | Pepper hash "xoay theo năm" (SECURITY §5) chưa có cơ chế | Low | — |
| B18-12 | Nền tảng audit log | Implemented and verified (từ Phase 19) | `common/audit/audit.service.ts`, bảng `audit_logs` | `auth.spec` "audit log" (append-only, không có SĐT/mật khẩu/token/IP) | Audit đọc qua outbox chưa có (Phase 20) | Low | — |
| B18-13 | Request correlation ID | Implemented and verified | `requestIdFor` | Test propagate / replace `X-Request-Id` | — | Low | — |
| B18-14 | `/healthz`, `/readyz` | Implemented and verified | `health.controller.ts` (`@Public`) | Test; chạy thật: `ready`, db/redis `up` | — | Low | — |
| B18-15 | Swagger / OpenAPI từ code | **Missing** | Không có `@nestjs/swagger`; `openapi.yaml` viết tay, không được serve | — | DoD chung chưa đạt (xem A17-11) | High | Như A17-11 |
| B18-16 | CORS | Implemented and verified | `bootstrap.ts`: origin khớp chính xác | Integration; chạy thật: Origin lạ → không có `Access-Control-Allow-Origin` | `credentials: true` bật **toàn cục**; API_DESIGN ghi chỉ cho `/auth/refresh`, `/auth/logout` | Low | Ghi lại quyết định hoặc thu hẹp |
| B18-17 | Security header | Implemented and verified | `securityHeaders` (nosniff, DENY, CSP, no-referrer, CORP) | Integration | HSTS/TLS để ở proxy — chưa có proxy | Low | Khi triển khai |
| B18-18 | Graceful shutdown | Implemented but unverified (một phần) | `enableShutdownHooks`, `PrismaService.onModuleDestroy`, Redis `quit`, worker `SIGTERM` | Test đóng app (`app.close()`) gián tiếp | Chưa test SIGTERM với request đang chạy | Low | — |
| B18-19 | Vòng đời kết nối DB | Implemented and verified | Prisma kết nối lười, `/readyz` báo down khi DB chết (Phase 18) | Phase 18 (readyz IPv6) | — | Low | — |
| B18-20 | Hạ tầng test | Implemented and verified | Jest project unit/integration, `global-setup.ts` | 36 unit / 69 integration ✅ | — | Low | — |
| B18-21 | DB test cách ly | Implemented and verified | `puso_test` + Redis DB 15; `test-env.ts` từ chối chạy ngoài `puso_test` | — | Test auth `flushdb` Redis DB 15 (chỉ DB test) | Low | — |
| B18-22 | CI workflow | **Implemented but unverified** | `.github/workflows/backend-ci.yml` (lint, typecheck, unit, migrate, drift, integration, build, audit, gitleaks, Trivy) | **Chưa từng chạy** | "CI xanh < 10 phút" của Phase 18 chưa đạt | **High** | Push lên nhánh riêng và chạy CI (cần người dùng đồng ý) |
| B18-23 | Quản lý dependency | Implemented; có cảnh báo | Pin phiên bản chính xác; `allowScripts` | `npm audit --omit=dev`: **4 high** (`effect`, `deepmerge-ts` qua Prisma 6 CLI). Tính cả dev: 22 (18 moderate, 4 high). Không dùng `--force` | Fix chỉ có ở Prisma 7 | Medium | BD-21: spike Prisma 7 trước Phase 22 |
| B18-24 | Quản lý bí mật | Implemented and verified (local) | `.env` gitignore; `.env.example` chỉ có placeholder `change-me-*`; khóa JWT chỉ trong `.env` local; test tự sinh khóa tạm | Quét `git grep` mọi commit: không có khóa riêng hay pepper thật (chỉ khớp placeholder `.env.example`, mật khẩu CI dùng một lần trong workflow) | gitleaks chưa chạy; chưa có secret manager (thiết kế BD) | Medium | Chạy gitleaks trong CI |
| B18-25 | Spike partition BD-05 với migration thật | Implemented and verified | Spike Phase 18 nằm trong test (`spike_measurements`); Phase 19 có partition thật `audit_logs` qua migration | `database.spec` (pruning, SECURITY DEFINER) | — | Low | — |
| B18-26 | "Dev mới khởi động < 15 phút theo README" | Implemented but unverified | `backend/README.md` | Chưa đo với người mới | Docker Desktop không tự khởi động lại sau reboot (gặp trong audit) | Low | Thêm ghi chú README |

---

## 5. Phase 19 — Authentication & Identity review

### 5.1 Xác thực

| ID | Yêu cầu | Trạng thái | Bằng chứng (file / class / hàm) | Test | Hạn chế | Rủi ro | Hành động |
|---|---|---|---|---|---|---|---|
| C19-01 | Đăng ký | Implemented and verified | `AuthService.register`, `AuthController.register` | `auth.spec` "registration + OTP" | Email trùng tài khoản khác bị bỏ qua, không báo (BD-24) | Low | Báo trong UI khi tích hợp |
| C19-02 | Đăng nhập mật khẩu | Implemented and verified | `AuthService.login` | "login, lockout…" | — | Low | — |
| C19-03 | Chuẩn hóa SĐT | Implemented and verified (VN) | `identifiers.ts: normalizePhone/parseLogin` | Unit "identifiers" | Login/recovery nhận `0xxxxxxxxx`; **register chỉ nhận E.164** (theo openapi) → frontend phải chuyển đổi | Low | Ghi vào mapping |
| C19-04 | Sinh OTP | Implemented and verified | `OtpService.create`: `randomInt` 6 chữ số | Integration | — | Low | — |
| C19-05 | Xác minh OTP | Implemented and verified | `checkCode` (HMAC + `timingSafeEqual`) + `consume` trong transaction | Integration | — | Low | — |
| C19-06 | Hết hạn OTP (5 phút) | Implemented and verified | `OTP_TTL_MS` | "expired OTP → 410" | — | Low | — |
| C19-07 | Chống phát lại OTP | Implemented and verified | `consume` (updateMany `consumedAt IS NULL`), `retire()` khi resend hoặc đăng ký lại | "consumed challenge…", "re-registering…" | — | Low | — |
| C19-08 | Giới hạn lượt OTP (5) | Implemented and verified | Đếm nguyên tử, commit riêng | "5 wrong codes…", "concurrent guesses…" | — | Low | — |
| C19-09 | Kiểm mật khẩu | Implemented and verified | `passwordPolicyError` (8–128 ký tự, khoảng 70 mật khẩu phổ biến) | Unit + 422 | Danh sách nhỏ; chưa kiểm mật khẩu đã lộ (HIBP) | Low | Mở rộng sau |
| C19-10 | argon2id | Implemented and verified | `PasswordHasher` (m = 19456, t = 2, p = 1), `needsRehash` | Unit; argon2 native chạy trong Docker image | — | Low | — |
| C19-11 | Chống dò tài khoản | Implemented and verified (với adapter log) | Luôn 202 + challenge mồi; dummy verify | "no account enumeration" (5 test, gồm so thời gian) | **(a)** Test thời gian dùng biên rộng 0,5–2× trung vị 7 mẫu, không phát hiện được chênh lệch nhỏ. **(b) Lỗ hổng tiềm ẩn:** SMS gửi **đồng bộ**, và `recovery/start` cho số không tồn tại **bỏ qua bước gửi** (`suppressed`). Khi có nhà cung cấp SMS thật (độ trễ hàng trăm ms), thời gian phản hồi sẽ tiết lộ số nào có tài khoản. Với adapter log hiện tại thì không khai thác được | Medium (High trước khi tích hợp SMS thật) | Chuyển gửi SMS sang hàng đợi (outbox/BullMQ — đúng sequence trong SECURITY §1.4 "hàng đợi, retry") **trước** khi bật nhà cung cấp thật |
| C19-12 | Khôi phục tài khoản | Implemented and verified | `startRecovery`, `completeRecovery` (thu hồi mọi phiên) | "password recovery…" | Mất SĐT: chưa có quy trình [CẦN XÁC NHẬN] | Low | — |
| C19-13 | Đăng nhập bằng OTP (`purpose=login`) | Missing (không có trong API_DESIGN §6.1) | — | — | Màn 02 có link "Đăng nhập bằng OTP" | Medium | Quyết định sản phẩm (A17-13) |
| C19-14 | `GET /me` | Implemented and verified (chỉ đọc) | `MeController` | "login by phone…" | Không trả `onboardingCompletedAt` | Low | Phase 20 |

### 5.2 Token và phiên

| ID | Yêu cầu | Trạng thái | Bằng chứng | Test | Hạn chế | Rủi ro | Hành động |
|---|---|---|---|---|---|---|---|
| C19-20 | JWT EdDSA | Implemented and verified | `common/auth/jwt.ts: AccessTokenService` | Unit "access tokens (EdDSA)" | Tự cài JWS (BD-23), chưa có review mật mã độc lập | Medium | Review độc lập |
| C19-21 | Kiểm thuật toán | Implemented and verified | Chỉ nhận `alg=EdDSA`, `typ=JWT`; từ chối header thừa | Unit: `alg=none`, `jku` | — | Low | — |
| C19-22 | Issuer / audience | Implemented and verified | `TOKEN_ISSUER/AUDIENCE` | Unit (claims) | — | Low | — |
| C19-23 | Hết hạn token | Implemented and verified | `exp > now`, không leeway; `exp − iat ≤ 3600` | Unit; integration "expired access token" | — | Low | — |
| C19-24 | Lưu refresh token | Implemented and verified | `refresh_tokens.token_hash` | "verify → … stored only as SHA-256" | — | Low | — |
| C19-25 | Băm refresh token | Implemented and verified | `sha256Hex` (token 256-bit nên không cần pepper) | — | — | Low | — |
| C19-26 | Xoay vòng | Implemented and verified | `SessionsService.refresh` | "rotates…" | — | Low | — |
| C19-27 | Phát hiện tái sử dụng | Implemented and verified | Thu hồi phiên + Redis + audit | "reuse of a used refresh token…" | **Không thông báo người dùng** (SECURITY §1.2 yêu cầu) | Medium | Thêm khi có `notifications` |
| C19-28 | Refresh đồng thời | Implemented and verified | `updateMany usedAt IS NULL` | "concurrent use… exactly one wins" | 2 tab refresh cùng lúc sẽ thu hồi phiên thật. Frontend bắt buộc gom về một luồng (single-flight) | Medium | Ghi vào FRONTEND_API_MAPPING §3; cân nhắc cửa sổ ân hạn vài giây (quyết định bảo mật) |
| C19-29 | Thu hồi phiên | Implemented and verified | `SessionsService.revoke`, `SessionRevocation` | logout, revoke-one, revoke-others | Redis mất dữ liệu → token đã thu hồi còn sống tối đa 10 phút | Low | — |
| C19-30 | Logout | Implemented and verified | `AuthController.logout` | "logout invalidates the access token immediately…" | Cần access token còn hạn; method `sessionForRefreshToken` **không dùng** (mã chết) | Low | Xóa mã chết hoặc hỗ trợ logout bằng cookie |
| C19-31 | Nhiều thiết bị | Implemented and verified | `GET /auth/sessions`, `DELETE …/{id}`, `revoke-others` | "lists own sessions…", "revoke-others…" | — | Low | — |
| C19-32 | Quản lý khóa | Implemented and verified (env) | `JWT_SIGNING_KEYS`, `scripts/generate-jwt-key.js` | Unit validate env | Khóa trong biến môi trường, chưa dùng KMS hay secret manager | Medium (vận hành) | Khi chọn hạ tầng |
| C19-33 | Chiến lược xoay khóa | Implemented and verified | Khóa đầu ký, mọi khóa xác minh | Unit "supports rotation" | Thủ công; chưa có runbook | Low | Viết runbook |
| C19-34 | Trạng thái tài khoản trong guard | Partially implemented | `AuthGuard` **không** kiểm `users.status`; `GET /me` và `refresh` có kiểm | — | Tài khoản bị khóa hoặc xóa vẫn dùng được access token tới 10 phút, nếu quy trình đổi trạng thái không thu hồi phiên | Medium | Phase 20 (`deletion-request`) phải gọi revoke mọi phiên |

### 5.3 Bảo mật

| ID | Yêu cầu | Trạng thái | Bằng chứng | Test | Hạn chế | Rủi ro | Hành động |
|---|---|---|---|---|---|---|---|
| C19-40 | Chống brute-force | Implemented and verified | Khóa 5 lần/15 phút, gồm cả định danh không tồn tại | "locks the account…", "unknown identifiers lock…" | Ai biết SĐT đều có thể khóa tài khoản nạn nhân (DoS) — đánh đổi đã chấp nhận; chưa có CAPTCHA. Đổi mật khẩu sai cũng dùng chung bộ đếm khóa | Medium | Xem xét CAPTCHA hoặc backoff theo IP |
| C19-41 | Rate limit | Implemented and verified | `RateLimiter` (ZSET + Lua), `RATE_LIMITS` | OTP 3/15 phút, login 30/IP, public 60/IP, refresh 30/phiên | 300/user/phút chưa có test riêng; fail closed (Redis chết thì mọi request lỗi 500) | Low | — |
| C19-42 | Guard xác thực | Implemented and verified | `AuthGuard` (APP_GUARD) | "requires a valid bearer…" | — | Low | — |
| C19-43 | Mặc định từ chối | Implemented and verified | Toàn cục; `@Public()` chỉ ở health, các route public của auth và fixture test | grep `@Public()`: 7 route auth (register, otp/verify, otp/resend, login, refresh, recovery/start, recovery/complete — khớp API_DESIGN "public"/"cookie") + `HealthController` + `FixtureController` (chỉ trong test) | Chưa có test tự động liệt kê route public | Low | Thêm test snapshot danh sách route `@Public` |
| C19-44 | Lộ dữ liệu nhạy cảm | Implemented and verified | `toMe` không có hash hay status; audit chặn khóa nhạy cảm | Test `passwordHash` undefined; audit không chứa SĐT/IP | — | Low | — |
| C19-45 | Lộ mật khẩu hoặc OTP | Implemented and verified | Redaction; OTP chỉ in log khi `development` (SĐT che) | Smoke: SĐT không xuất hiện trong log | Log dev **có chứa mã OTP** (thiết kế cho dev) | Low | — |
| C19-46 | Lộ token | Implemented and verified | Cookie HttpOnly; redaction `authorization`/`cookie`/`set-cookie` | Unit redaction | — | Low | — |
| C19-47 | Bypass xác thực | Implemented and verified (trong phạm vi test) | Verifier chặt; `TestPrincipalGuard` chỉ ở `test/` (grep `src` không có) | Unit giả mạo / khóa lạ | Chưa pentest | Medium | Pentest trước staging |
| C19-48 | Replay | Implemented and verified | OTP dùng 1 lần; refresh xoay; CSRF (header + Origin) | Tests | Access token không theo dõi `jti` (stateless, TTL 10 phút) | Low | — |
| C19-49 | Race condition | Implemented and verified | Conditional update (OTP attempts, consume, refresh) | 2 test đồng thời | — | Low | — |
| C19-50 | Rò rỉ thông tin qua thời gian | Partially | Xem C19-11 | Test thời gian biên rộng | Khóa: SMS `account_locked` gửi đồng bộ chỉ cho tài khoản thật ở lần sai thứ 5 → chênh thời gian nhỏ; sẽ lớn khi có SMS thật | Medium | Gửi SMS bất đồng bộ (như C19-11) |
| C19-51 | Audit sự kiện auth | Implemented and verified | 9 loại action | Kiểm theo action trong test | Đổi mật khẩu sai được ghi là `auth.login.failed` với `actorType=anonymous` (sai ngữ nghĩa) | Low | Sửa action/actor |
| C19-52 | Cấu hình prod vs dev | Implemented and verified | `SMS_PROVIDER=log` bị từ chối ở staging/production | Unit; chạy thật `NODE_ENV=production` → thoát | Staging/prod **không khởi động được** tới khi có SMS thật (BD-26) | — | Chọn nhà cung cấp SMS |
| C19-53 | OTP/SMS thật hay mô phỏng | **Mô phỏng (adapter log). Chưa tích hợp dịch vụ thật.** | `infra/sms/sms-sender.ts: LogSmsSender` trả `dev_logged`, không bao giờ `sent` | Unit "never reports an SMS as sent"; integration `delivery_status = dev_logged` | Thông báo khóa / "đã có tài khoản" cũng chỉ là log | — | Chọn nhà cung cấp [EXT]; xử lý C19-11 trước |
| C19-54 | Phân quyền dữ liệu sức khỏe / gia đình | **Out of scope Phase 19 / Missing** | Không có module `access` | **Không có** | Test auth **không** chứng minh phân quyền | High nếu mở endpoint dữ liệu trước Phase 21 | Không mở endpoint `/members/{id}` trước khi có `access` |

---

## 6. Kết quả kiểm thử thực tế (chạy lại trong đợt audit, 03/12/2026)

### 6.1 Frontend (thư mục gốc, mã tại `ee7f3eb`, không đổi)

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | ✅ exit 0 |
| `npm run typecheck` | ✅ exit 0 |
| `npm test` (Vitest) | ✅ 6 file, **142/142** |
| `npm run build` | ✅ built (2,2 s) |
| `npm run test:e2e` (Playwright) | ✅ **11/11** (56 s) |
| `npm audit` / `--omit=dev` | ✅ 0 vulnerabilities |

### 6.2 Backend (`backend/`)

| Lệnh | Kết quả |
|---|---|
| `npx prisma validate` | ✅ valid |
| `prisma migrate status` (migrator) | ✅ 3 migration, up to date (chỉ đọc — không chạy migration phá hủy) |
| `npm run db:drift` | ✅ không lệch |
| `npm run lint` / `typecheck` / `build` | ✅ |
| `npm test` (unit) | ✅ **36/36** |
| `npm run test:int` | ✅ **69/69** (lần chạy đầu ❌ vì Docker Desktop đang tắt — lỗi môi trường, không phải lỗi mã; chạy lại sau khi bật Docker thì xanh) |
| `npm audit --omit=dev` | ⚠️ 4 high (Prisma 6 CLI, BD-21); toàn bộ: 22 (18 moderate, 4 high) |
| E2E backend | Không có (chưa định nghĩa trong repo) |

### 6.3 Khởi động thật (development)
- `node dist/main.js`: `/readyz` trả `{"status":"ready","checks":{"database":"up","redis":"up"}}`; `/healthz` 200; `GET /api/v1/me` không token trả 401; Origin lạ không nhận header CORS.
- `node dist/worker.js`: `/healthz` 200; Redis có đủ 5 job lặp (idempotency, outbox, otp, sessions, audit partitions).
- `NODE_ENV=production`: thoát ngay, báo `SMS_PROVIDER: the log adapter … allowed only in development/test`.

### 6.4 Chưa xác minh
- **GitHub Actions** (lint/test/migrate/drift/audit/gitleaks/Trivy) **chưa chạy lần nào**.
- Pentest, kiểm thử tải, staging. Thời gian onboarding < 15 phút.

---

## 7. Tổng hợp phát hiện theo mức rủi ro

**Critical:** không phát hiện.

**High**
1. **H-1** CI chưa từng chạy; gitleaks và Trivy chưa thực thi (B18-22, B18-24).
2. **H-2** DoD chung "OpenAPI sinh từ code và khớp `openapi.yaml`" chưa đạt; spec thiếu status/mã lỗi mà mã thực tế trả (A17-11, B18-15).
3. **H-3** (điều kiện) Chưa có phân quyền dữ liệu (module `access`). Không được coi test auth là bằng chứng phân quyền; không mở endpoint dữ liệu người khác trước Phase 21 (A17-09, C19-54).

**Medium**
1. **M-1** Timing oracle tiềm ẩn ở `recovery/start` và khi khóa tài khoản, do SMS gửi đồng bộ. Sẽ thành High khi gắn nhà cung cấp SMS thật (C19-11, C19-50).
2. **M-2** Tài liệu thiết kế lệch mã: DATABASE_DESIGN (A17-03), MODULE_DESIGN §4.1 (thiết kế ghi client được báo khi SMS lỗi; thực tế không báo theo BD-24), tên và cấu trúc module (A16-05/06).
3. **M-3** Không có migration lùi hay test lùi (DoD chung) (B18-05).
4. **M-4** Không thông báo người dùng khi phát hiện tái sử dụng refresh token; không phát outbox event auth (C19-27, A16-09).
5. **M-5** Refresh đa tab dẫn tới thu hồi phiên thật. Cần quy ước single-flight cho frontend (C19-28).
6. **M-6** Màn 02 có "Đăng nhập bằng OTP" nhưng không có API (A17-13, C19-13).
7. **M-7** `AuthGuard` không kiểm trạng thái tài khoản; `SessionsService` chưa export cho module khác (C19-34, A16-07).
8. **M-8** 4 cảnh báo high của Prisma 6 (B18-23).
9. **M-9** JWS tự cài chưa được review độc lập; khóa nằm trong env (C19-20, C19-32).
10. **M-10** Lockout có thể bị lạm dụng thành DoS; chưa có CAPTCHA (C19-40).
11. **M-11** Không có bước nghiệm thu giữa các phase (G4).

**Low:** G1, G2, A16-05, A17-05 (index), B18-08, B18-16, B18-18, B18-26, C19-30 (mã chết), C19-41, C19-43, C19-51, pepper chưa xoay, danh sách mật khẩu nhỏ.

---

## 8. Báo cáo theo phase

### Phase 16 — System Architecture
1. **Đã làm:**
   - Bộ tài liệu kiến trúc (system, module, security, deployment, AI, device, threat model).
   - Kiến trúc modular monolith đã được hiện thực đúng ở Phase 18–19.
2. **Chưa làm:**
   - AI, device, files, notifications và phần lớn security/deployment mới ở mức thiết kế.
3. **Quyết định kỹ thuật:**
   - BD-01…BD-20: modular monolith, 2 process, NestJS, PostgreSQL, partition theo tháng, outbox, BullMQ, cookie refresh, EdDSA, v.v.
4. **Lỗi / thiếu sót:**
   - Lệch tên và cấu trúc module so với mã (A16-05/06/07).
   - Sự kiện auth chưa được phát qua outbox (A16-09).
5. **Kiểm thử:**
   - Tài liệu đã được kiểm bằng script lúc sinh. Mã hiện thực kiến trúc đều xanh (§6).
6. **Cần sửa trước Phase 20:**
   - Cập nhật MODULE_DESIGN cho khớp thực tế (tên module, public interface, kịch bản SMS lỗi).
7. **Để sau:** cấu trúc thư mục module (A16-05).
8. **Tài liệu còn thiếu:**
   - Runbook xoay khóa JWT/pepper.
   - 10 tài liệu phần cứng [EXT].
   - Thông tin nhà cung cấp SMS/LLM/hosting [EXT].
9. **Commit:** `db89007`.
10. **Sẵn sàng:** đạt, với điều kiện cập nhật tài liệu.

### Phase 17 — Database & API Design
1. **Đã làm:**
   - DDL 64 bảng, ERD, ma trận phân quyền, OpenAPI 133 operation, 38 mã lỗi.
   - Mapping đủ 75 màn.
   - 10 bảng và 13 endpoint (+ `/me`, health) đã được hiện thực.
2. **Chưa làm:**
   - 54 bảng và khoảng 119 operation (thuộc phase sau).
   - OpenAPI sinh từ code.
3. **Quyết định kỹ thuật:**
   - Cursor pagination, RFC 9457, `/api/v1`, `Idempotency-Key`, chủ dữ liệu nằm trong URL (`/members/{id}`).
4. **Lỗi / thiếu sót:**
   - Spec lệch so với mã (A17-11).
   - DDL lệch so với migration (A17-03).
   - Thiếu index FK (A17-05).
   - Màn 02 có "Đăng nhập bằng OTP" nhưng không có API (A17-13).
5. **Kiểm thử:**
   - `openapi.yaml` hợp lệ.
   - Prisma validate ✅, drift ✅.
6. **Cần sửa trước Phase 20:**
   - H-2: cập nhật spec auth và thêm contract test.
   - M-2: cập nhật DATABASE_DESIGN.
   - Quyết định về đăng nhập bằng OTP (M-6).
7. **Để sau:** index FK/purge (migration mới); data provenance; lưu giữ audit 2 năm.
8. **Tài liệu còn thiếu:**
   - Chính sách migration lùi.
   - Ghi chú single-flight refresh trong FRONTEND_API_MAPPING §3.
9. **Commit:** `db89007` (thiết kế), triển khai một phần trong `7322901`, `283570e`.
10. **Sẵn sàng:** đạt có điều kiện (H-2).

### Phase 18 — Backend Foundation
1. **Đã làm:**
   - Khung NestJS strict; env zod; lỗi RFC 9457; validation; logging có redaction; request id; idempotency; outbox và worker; health.
   - Compose, Dockerfile, role DB, 2 migration, test cách ly, CI viết sẵn.
2. **Chưa làm:**
   - Swagger hoặc OpenAPI từ code.
   - Migration lùi.
   - Validation pipe toàn cục (đang gắn theo route).
   - CI chưa chạy.
3. **Quyết định kỹ thuật:**
   - BD-05 (SQL viết tay cùng drift check).
   - BD-20 (thư mục `backend/`).
   - BD-21 (giữ Prisma 6).
   - BD-22 (SECURITY DEFINER).
   - Bind 127.0.0.1:55432.
4. **Lỗi / thiếu sót:**
   - H-1 (CI chưa chạy), H-2 (OpenAPI), M-3 (không có migration lùi), M-8 (Prisma 6).
   - Một test redaction từng flaky (đã sửa ở `283570e`).
5. **Kiểm thử:**
   - Lint, typecheck, build ✅.
   - Unit và integration xanh (nằm trong 36/69 hiện tại).
   - Khởi động dev thật ✅.
6. **Cần sửa trước Phase 20:**
   - H-1: chạy CI. Cần người dùng cho phép push lên một nhánh.
   - H-2.
   - M-3: viết migration lùi, hoặc sửa DoD (chọn chính sách chỉ tiến, có lý do).
7. **Để sau:** M-8 (trước Phase 22); global pipe; test SIGTERM.
8. **Tài liệu còn thiếu:**
   - Ghi chú khởi động Docker Desktop trong README.
   - Chính sách migration.
9. **Commit:** `7322901`.
10. **Sẵn sàng:** chưa nghiệm thu đầy đủ vì DoD "CI xanh" chưa đạt.

### Phase 19 — Authentication & Identity
1. **Đã làm:**
   - 12 endpoint auth, `PUT /me/password`, `GET /me`.
   - argon2id, OTP HMAC, JWT EdDSA có `kid`, refresh xoay vòng và phát hiện tái sử dụng, cookie `__Host-`, thu hồi phiên qua Redis.
   - Rate limit, khóa tài khoản, chống dò tài khoản, audit append-only, job dọn dẹp.
   - 21 unit và 38 integration test mới.
2. **Chưa làm:**
   - SMS thật (hiện mô phỏng bằng adapter log).
   - Đăng nhập bằng OTP; đổi SĐT.
   - JWKS công khai.
   - Thông báo người dùng khi phát hiện tái sử dụng token.
   - Outbox event auth; phân quyền dữ liệu (thuộc phase sau).
3. **Quyết định kỹ thuật:** BD-23…BD-26.
4. **Lỗi / thiếu sót:**
   - M-1 (timing oracle tiềm ẩn), M-4 (không thông báo), M-5 (refresh đa tab), M-7 (guard không kiểm trạng thái).
   - C19-30 (mã chết), C19-51 (sai ngữ nghĩa audit).
   - Spec lệch (H-2).
5. **Kiểm thử:**
   - 36/36 unit, 69/69 integration.
   - Khởi động dev thật; production fail fast.
6. **Cần sửa trước Phase 20:**
   - Cập nhật spec auth (H-2).
   - Export API thu hồi phiên cho module identity (M-7), vì `POST /me/deletion-request` của Phase 20 cần dùng.
   - Ghi quyết định về refresh đa tab (M-5) và đăng nhập bằng OTP (M-6).
7. **Để sau:**
   - M-1 (bắt buộc trước khi có SMS thật).
   - M-4 (khi có module `notifications`).
   - C19-30, C19-51, CAPTCHA.
8. **Tài liệu còn thiếu:**
   - Runbook xoay khóa.
   - Cập nhật SECURITY §1.1 (staging không dùng danh sách số thử nghiệm, theo BD-26).
9. **Commit:** `283570e` (HEAD).
10. **Sẵn sàng:** chức năng đạt trên dev; còn các điều kiện ở mục 6.

---

## 9. Đánh giá mức sẵn sàng cho Phase 20

**Kết luận: CÓ ĐIỀU KIỆN.** Không có lỗi Critical. Mọi test cục bộ đều xanh, và frontend được bảo toàn. Phase 18–19 vẫn **chưa đạt đầy đủ DoD chung**.

**Nên làm trước khi bắt đầu Phase 20** (cần người dùng quyết định):
1. Cho phép push lên một nhánh để chạy GitHub CI lần đầu (H-1).
2. Cập nhật `openapi.yaml` cho 13 endpoint đã có và thêm contract test (H-2).
3. Chọn chính sách migration (viết migration lùi, hoặc chỉ tiến kèm backup) và ghi vào DoD (M-3).
4. Đồng bộ DATABASE_DESIGN và MODULE_DESIGN với mã (M-2).
5. Quyết định về "Đăng nhập bằng OTP" (M-6) và về refresh đa tab (M-5).
6. Export API thu hồi phiên cho module identity (M-7).

**Ràng buộc khi làm Phase 20:** điều chỉnh plan Phase 20 vì `audit_logs` và `AuditService` đã có từ Phase 19 (BD-25). Không mở endpoint đọc dữ liệu của người khác trước khi có module `access` (Phase 21).
