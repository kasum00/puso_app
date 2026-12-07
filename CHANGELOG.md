# CHANGELOG

## Unreleased — Phase 28: Risk Integration (khung; triển khai cục bộ có giới hạn, chưa sẵn sàng production)

### Thêm
- 2 operation `x-implemented` (tổng 127): `GET /members/{id}/risk-assessment` (+ `/history`); mặc định `not_available`, không có mô hình/ngưỡng/điểm nào.
- Migration `20261212000000_risk_integration`: `risk_model_versions`, `risk_assessments` (append-only, trigger chỉ nhận model `approved`); cổng `RiskEngine`, client FastAPI; `docs/backend/risk-engine.openapi.yaml`; khung `risk-engine/` (dev/staging).
- Mã lỗi 503 `RISK_ENGINE_UNAVAILABLE`; biến `RISK_ENGINE_*`.

### Đổi
- `PURGE_AI_CONVERSATIONS_ENABLED` mặc định `false` (BD-73, carry-over Phase 27).

## Unreleased — Phase 27: AI Assistant & Insights (triển khai cục bộ có giới hạn, chưa sẵn sàng production)

### Thêm
- 5 operation `x-implemented` (tổng 125): `insights/latest`, `ai/conversations` (tạo, tin nhắn GET/POST, xóa).
- Migration `20261211000000_ai_assistant_insights` (3 bảng, không seed): hội thoại 90 ngày, tin nhắn, insight template có version.
- Cổng `LlmGateway` (mặc định không nhà cung cấp ⇒ 503 `AI_UNAVAILABLE`; bộ điều hợp xác định chỉ dev/test, env từ chối ở staging/production), ngữ cảnh tối thiểu kiểm lại quyền/consent mỗi tin, guardrail vào/ra, job `purge-ai-conversations`.
- Biến môi trường `LLM_PROVIDER`, `LLM_TIMEOUT_MS`, `AI_EXTERNAL_TRANSMISSION_APPROVED`, `PURGE_AI_CONVERSATIONS_ENABLED`.
- `docs/backend/PHASE_27_REPORT.md`, BD-70…BD-74; bổ sung rà soát Phase 26 (`PHASE_26_REPORT.md` §8).

## Unreleased — Phase 26: Directory, Appointments, Reports, Programs (triển khai cục bộ có giới hạn, chưa sẵn sàng production)

### Thêm
- 31 operation `x-implemented` (tổng 120): directory 5, appointments 6, reports 8 (1 công khai), programs 6, goals 5, `me/provider-connections` 1 (xem `docs/backend/PHASE_26_REPORT.md` §1).
- Migration `20261210000000_directory_appointments_reports_programs` (14 bảng, không seed): danh bạ, lịch hẹn, báo cáo bất biến, link chia sẻ, chương trình, đăng ký, mục tiêu.
- `CATALOG_FIXTURE_MODE` (fixture giả lập; bị từ chối ở staging/production), `REPORT_SHARE_BASE_URL`.
- CI backend khởi chạy MinIO và ClamAV trước test tích hợp (chưa chạy trên GitHub).
- `docs/backend/PHASE_26_REPORT.md`, BD-64…BD-69.

### Sửa
- `GET /me/provider-connections` lỗi SQL (GROUP BY) phát hiện bằng test tích hợp; `ProgramDetail` OpenAPI sai (`allOf` + `additionalProperties:false`); link chia sẻ không còn đi qua sổ idempotency.
- `medications.spec` (Phase 25): timeout 30 s vì chi phí sinh liều tăng theo DB test dùng chung.

## Unreleased — Phase 25: Medications, Records and Files (triển khai cục bộ có giới hạn, chưa sẵn sàng production)

### Thêm
- 11 operation `x-implemented` (tổng 89): medications 3, dose-events 2, adherence 1, records 5.
- Migration `20261209000000_medications_records_files` (7 bảng, không seed): thuốc, lịch hằng ngày, dose events + revisions, `file_objects` (máy trạng thái quét), `health_records`.
- Hạ tầng tệp: client S3 SigV4 + MinIO (dev/test), ClamAV `clamd` cục bộ, hàng đợi quét fail-closed, presigned PUT/GET, cách ly `quarantine/` → `clean/`.
- Tuân thủ thuốc 14 ngày (`taken/(taken+missed)`, `null` khi mẫu số 0), nhắc uống in-app, thẻ y tế có thuốc đang dùng.
- `docs/backend/PHASE_25_REPORT.md`, BD-58…BD-63, phụ lục rà soát BD-57 và `PHASE_24_REPORT.md`.

### Thay đổi
- Cửa sổ đọc sau SOS cấu hình được (`EMERGENCY_READ_WINDOW_HOURS`); hạn lưu giữ thông báo/vị trí cấu hình được và job xóa **tắt mặc định** (`PURGE_NOTIFICATIONS_ENABLED`, `PURGE_EMERGENCY_LOCATIONS_ENABLED`).
- Image ClamAV ghim digest mới (digest cũ có 3 CVE HIGH có bản vá).

### Giới hạn trung thực
- Không sửa/xóa hồ sơ; chỉ lịch hằng ngày; chỉ chủ ghi; presigned URL không thu hồi trong ≤ 60 s; chưa có S3 production; 17 phát hiện HIGH/CRITICAL OS của image backend/migrate chưa vá; CI GitHub chưa chạy; frontend không đổi và chưa nối API.

## Unreleased — Phase 24: Alerts, Notifications and Emergency (triển khai cục bộ có giới hạn, chưa sẵn sàng production)

### Thêm
- 21 operation `x-implemented` (tổng 78): alerts 4, emergency 11 (gồm `POST /emergency/events/{id}/acknowledge` bổ sung), notifications 6.
- Migration `20261208000000_alerts_notifications_emergency` (11 bảng, không seed): registry quy tắc **rỗng**, vòng đời cảnh báo, thông báo (tạo ≠ gửi ≠ xác nhận), SOS, liên hệ khẩn cấp, thẻ y tế, đồng thuận vị trí `emergency_location`.
- Hàng đợi/worker `emergency-events` + relay lấy hàng khẩn trước; chỉ số `puso_queue_*`, `puso_outbox_*`, `/internal/queue-stats`; job xóa thông báo (180 ngày) và vị trí SOS (30 ngày).
- Thông báo bảo mật khi phát hiện tái sử dụng refresh token (M-4).
- `docs/backend/PHASE_24_REPORT.md`, BD-51…BD-57.

### Giới hạn trung thực
- Không có nhà cung cấp SMS/push: kênh ngoài báo `not_supported`; `dispatchStatus` luôn `not_supported`; không điều phối cấp cứu; tiêu chí staging gốc (giao thực tế qua kênh ngoài) **chưa đạt**; cảnh báo kỹ thuật thiết bị hoãn cùng Phase 23; 17 phát hiện HIGH/CRITICAL OS chưa vá; CI GitHub chưa chạy. Frontend không đổi.

## Unreleased — Phase 22: Health Data Core

### Thêm
- 8 operation: `POST|GET /members/{id}/measurements`, `PATCH|DELETE /measurements/{id}`, `GET /members/{id}/vitals/latest`, `GET /members/{id}/vitals/{metric}/series`, `GET /members/{id}/baselines`, `POST /ingest/batches` (tổng 57 operation `x-implemented`).
- Migration `20261207000000_health_data`: `health_measurements` (partition tháng + DEFAULT), `measurement_keys`, `measurement_revisions`, `ingestion_batches`, `measurement_rollups_hourly|daily`; hàm `ensure_health_partitions`; cột `stale_after_hours`, `variant_kind`, `variants` cho `metric_definitions`.
- Module `health-data`; worker: xử lý `health.measurements.changed` (tính lại rollup idempotent) + job tạo partition hằng ngày.
- Cấu hình `HEALTH_INGEST_FIXTURE_MODE` (cấm ở staging/production), `HEALTH_BASELINE_MIN_DAYS` (chưa đặt ⇒ baseline `not_available`).
- `docs/backend/PHASE_22_REPORT.md`, BD-44…BD-49, ánh xạ màn hình 04–06e/71 (`FRONTEND_API_MAPPING.md` §3.4).

### Thay đổi
- `AccessPolicy`: cờ `granteeWrite` (mọi tài nguyên `false`) — grant `read_write` không còn cho phép **bất kỳ** thao tác ghi nào của người được cấp quyền (BD-46). Test Phase 21 cũ khẳng định ngược lại đã được cập nhật.
- `PHASE_21_REPORT.md` §9: sửa "8 CVE" → **7 CVE phân biệt** (17 phát hiện) sau khi quét lại image `p21`.
- Test `access-flow` "substituting another member’s id": không còn so khớp `172` trên `requestId`/`instance` ngẫu nhiên (flake hiếm).

### Chưa làm / ghi chú
- Ingest từ thiết bị thật (Phase 23); baseline cần tham số lâm sàng; rollup tuần/tháng; chính sách lưu giữ; frontend vẫn dùng mock (Phase 29). 17 phát hiện HIGH/CRITICAL OS Debian chưa vá (chặn production). CI GitHub chưa chạy.

## Unreleased — Phase 21: Access Control, Family Relationships and Data Sharing

### Thêm
- `AccessPolicy` (PDP tập trung, mặc định từ chối); quan hệ gia đình (`/family/invitations*`, `/family/members*`); grant/preset (`/me/grants*`); yêu cầu quyền (`/access-requests*`, `/members/{id}/access-requests`); yêu cầu dữ liệu (`/me/data-requests`, `/data-requests/{id}/respond`); `GET /members/{id}/health-profile|medical-history`, `/members/{id}/access`. 23 operation mới.
- Migration `20261206000000_email_not_identifier`, `20261206000100_access_family`, `20261206000200_grants_cascade_erasure`.
- `ConsentWithdrawalHooks` (rút đồng thuận thu hồi grant cùng giao dịch); audit đọc chéo có `scope` và giới hạn khuếch đại.
- `docs/backend/ACCESS_CONTROL.md`, `PHASE_21_REPORT.md` (ma trận truy vết, sổ đăng ký lỗ hổng, hiệu năng), BD-37…BD-43.

### Thay đổi
- Email chưa xác minh không còn là định danh (không duy nhất; `Me.emailVerified` luôn `false`; `PATCH /me` không còn 409 email).
- Lời mời gia đình không có token: người được mời phải là chủ số điện thoại đã xác thực. `InvitationAccept` bị bỏ khỏi OpenAPI.
- Test thời gian dùng giá trị nhỏ nhất + test cấu trúc tất định; Dockerfile gia cố (nâng cấp OS, bỏ npm/npx/corepack, bỏ setuid/setgid).

### Chưa làm / ghi chú
- 17 phát hiện HIGH/CRITICAL OS Debian chưa có bản vá (chặn production). `care-tasks`/nudge, ghi `read_write`, đọc của cơ sở y tế chưa có. CI GitHub chưa chạy.

## Unreleased — Phase 20: Identity, Health Profile, Consent and Audit

### Thêm
- `PATCH /me` (allowlist, onboarding), `GET/PUT /me/health-profile`, `GET/PUT /me/medical-history`, `GET /me/consents`, `PUT /me/consents/{purpose}`, `GET /me/consents/history`, `GET /me/access-log`, `POST /me/deletion-request` (cần mật khẩu; chỉ ghi nhận + ngắt truy cập).
- Migration `20261205000000_identity_consent`, `20261205000100_medical_history_status`: `health_profiles`, `medical_history_items`, `consent_records` (chỉ-thêm), `deletion_requests`, `user_profiles.onboarding_completed_at`.
- `AccountAccessService.confirmPassword`, hook giao dịch của `setAccountStatus`; `PHASE_20_REPORT.md`, BD-33…BD-36.

### Thay đổi
- `Me` có `onboardingCompletedAt`; `Me`/`toMe` chuyển sang `common/identity`; test migration có kịch bản nâng cấp từ Phase 19 và từ Phase 19.1.

## Unreleased — Phase 19.1: Backend Foundation and Authentication Hardening

### Thêm
- `POST /api/v1/auth/otp/login/start` (đăng nhập bằng OTP; không bỏ qua tạm ngưng, luôn 202).
- `AccountAccessService` (`revokeAllSessions`, `setAccountStatus`); trạng thái `suspended`; thu hồi phiên có hiệu lực ngay cho tài khoản bị tạm ngưng/xóa.
- Gửi SMS qua hàng đợi `sms-delivery`; mã OTP niêm phong AES-256-GCM trong job.
- Kiểm thử hợp đồng OpenAPI (zod ↔ spec, validate mọi trao đổi integration, route ↔ spec); `npm run openapi:sync`.
- Migration `20261204000100_auth_hardening` (trạng thái, lý do thu hồi, `delivery_status`, index A17-05); `npm run db:immutable`; test migration (DB trống, nâng cấp, backup/restore).
- Docker target `migrate`; CI chặn cảnh báo production audit; runbook xoay khóa JWT; `PHASE_REGISTRY.md`, `MIGRATION_POLICY.md`, `PHASE_19_1_REPORT.md`.

### Thay đổi
- JWT dùng `jose`. Khóa đăng nhập theo (tài khoản, IP) + throttle tăng dần thay cho khóa tài khoản sau 5 lần sai. `locked` → `suspended`.
- `openapi.yaml` 0.2.0. 14 tài liệu thiết kế đồng bộ với mã (audit M-2). Image runtime không chứa Prisma CLI.

### Bỏ
- `session-revocation.ts` (thay bằng `SessionState`), `sessionForRefreshToken` (không dùng).

## Unreleased — Phase 19: Authentication (backend)

### Thêm
- 12 endpoint `/api/v1/auth/*` theo API_DESIGN §6.1 cùng `PUT /me/password` và `GET /me` (chỉ đọc).
- Mật khẩu băm bằng argon2id; OTP lưu dưới dạng HMAC, giới hạn lượt nhập và hết hạn; access token JWT EdDSA có `kid`; refresh token opaque, xoay vòng và phát hiện tái sử dụng; cookie `__Host-puso_rt`; danh sách session bị thu hồi trong Redis; rate limit trên Redis; khóa tài khoản tạm thời.
- Migration `20261204000000_auth`: các bảng `users`, `user_profiles`, `otp_challenges`, `auth_sessions`, `refresh_tokens`, `audit_logs` (partition, append-only).
- `SmsSender` có adapter `log` (chỉ dev/test, không gửi tin thật). Worker có thêm job dọn OTP và session, và job tạo trước partition audit.
- Test: 36 unit, 69 integration.

### Thay đổi
- Guard xác thực áp dụng toàn cục: mọi route đều yêu cầu access token, trừ route gắn `@Public()` (`/healthz`, `/readyz` và các endpoint công khai của auth).
- `Principal` có thêm trường `role`.
- Sửa test redaction log bị flaky (trước đây có thể trượt khi pid chứa "141").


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
