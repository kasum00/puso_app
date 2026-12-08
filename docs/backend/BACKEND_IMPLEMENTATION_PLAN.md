# BACKEND IMPLEMENTATION PLAN (Phase 18–31)

> Lộ trình đề xuất để review. Không phase nào bắt đầu trước khi kiến trúc Phase 16–17 được duyệt. Mỗi phase kết thúc bằng code đã merge, test xanh trong CI, tài liệu cập nhật (`BACKEND_PROGRESS.md`), và **không** tuyên bố chức năng hoạt động thật khi phụ thuộc bên ngoài chưa có.
>
> **DoD chung (áp dụng mọi phase):** lint + typecheck sạch; unit + integration test xanh; endpoint mới có trong `docs/backend/openapi.yaml` với `x-implemented: true` và qua kiểm thử hợp đồng (BD-27: request body đồng bộ từ zod, mọi trao đổi integration được validate, route ↔ spec hai chiều); test phân quyền cho mọi endpoint đọc/ghi dữ liệu sức khỏe; audit cho thao tác nhạy cảm; không có bí mật trong repo; migration chỉ tiến, không sửa migration đã commit, qua test DB trống + nâng cấp có dữ liệu + backup/restore (`MIGRATION_POLICY.md`, BD-31); không sửa frontend ngoài phase 29.

## Tổng quan

| Phase | Tên | Phụ thuộc | Ước lượng (người-tuần) |
|---|---|---|---|
| 18 | Backend Foundation | — | 2 |
| 19 | Authentication | 18 | 2 |
| 19.1 | Backend Foundation and Authentication Hardening (chèn thêm sau audit, không đánh số lại) | 19 | 1.5 |
| 20 | Identity, Consent, Audit | 19 | 1.5 |
| 21 | Access Control & Family | 20 | 2.5 |
| 22 | Health Data Core | 21 | 3 |
| 23 | Devices & Ingestion | 22 + tài liệu phần cứng | ⏸ HOÃN (BD-50) |
| 24 | Alerts, Notifications, Emergency | 22 | 3 |
| 25 | Medications, Records, Files | 21 | 2.5 |
| 26 | Directory, Appointments, Reports, Programs | 21, 25 | 3 |
| 27 | AI Assistant & Insights | 22 + LLM provider | 2 |
| 28 | Risk Integration | 22 + mô hình được thẩm định | 1 (khung) |
| 29 | Frontend Integration | 19–26 | 3 |
| 30 | Performance & Security Testing | 29 | 2 |
| 31 | Operations Readiness | 30 | 2 |

Ước lượng là thô cho 1 kỹ sư backend có kinh nghiệm NestJS, cần hiệu chỉnh sau Phase 18.

---

## Phase 18 — Backend Foundation
- **Mục tiêu:** khung dự án chạy được, chuẩn hóa mọi quy ước để các phase sau chỉ thêm module.
- **Phạm vi:** thư mục `backend/` trong repo hiện tại (monorepo, không đụng `src/` frontend); NestJS 11 + TS strict; Prisma; Docker Compose dev; `common` kernel.
- **Phụ thuộc:** duyệt kiến trúc.
- **Công việc:** scaffold NestJS; cấu hình zod-validated env; pino + redaction; request id; problem+json filter + danh mục mã lỗi; `ZodValidationPipe`; cursor pagination helper; `Idempotency-Key` interceptor + bảng `idempotency_keys`; outbox table + relay job; BullMQ worker process; `/healthz`, `/readyz`; Docker Compose (postgres, redis, minio, clamav); migration khung + roles DB (`puso_app`, `puso_migrator`, `puso_readonly`); `metric_definitions` + `consent_purposes` seed; GitHub Actions `backend-ci`; `.env.example`; module boundary lint (eslint `no-restricted-imports` giữa module).
- **Deliverables:** `backend/` chạy `docker compose up` + `npm run start:dev`; CI xanh; README backend.
- **Tests:** unit cho error filter, pagination, idempotency (lặp/khác body/đang xử lý); integration `/readyz`; test redaction log.
- **Tiêu chí chấp nhận:** dev mới khởi động được trong < 15 phút theo README; CI chạy < 10 phút; không bí mật trong repo (gitleaks).
- **Rủi ro:** Prisma + partition/raw SQL phức tạp → spike sớm ở phase này với `health_measurements`.
- **DoD:** DoD chung + quyết định BD-05 được kiểm chứng bằng một migration partition thật.

## Phase 19 — Authentication
- **Mục tiêu:** đăng ký/OTP/đăng nhập/refresh rotation/logout/phiên/khôi phục.
- **Phạm vi:** module `auth`, `identity` tối thiểu (`users`); `SmsSender` port với adapter `log` (dev) — adapter nhà cung cấp thật khi chọn được.
- **Phụ thuộc:** 18.
- **Công việc:** argon2id; OTP HMAC + giới hạn; JWT EdDSA + JWKS + `kid`; refresh opaque + rotation + reuse detection; cookie `__Host-`; revoked sid trong Redis; rate limit Redis; endpoint §6.1 API_DESIGN; audit sự kiện auth.
- **Deliverables:** 12 endpoint auth hoạt động trên dev.
- **Tests:** rotation, reuse → thu hồi, OTP hết hạn/quá lượt, không dò tài khoản (phản hồi + thời gian), cookie flags, logout vô hiệu access token ngay, rate limit.
- **Tiêu chí chấp nhận:** toàn bộ ca test bảo mật auth trong SECURITY §1 có test tự động.
- **Rủi ro:** chưa có nhà cung cấp SMS → staging/production từ chối khởi động (BD-26; phương án "danh sách số thử nghiệm" không dùng); **không** giả lập "đã gửi".
- **DoD:** DoD chung.

## Phase 19.1 — Backend Foundation and Authentication Hardening (chèn thêm)
- **Lý do:** audit hồi cứu `PHASE_16_19_AUDIT.md`. Lộ trình Phase 20–31 giữ nguyên số và phạm vi (`PHASE_REGISTRY.md`).
- **Phạm vi:** kiểm thử hợp đồng OpenAPI (H-2); trạng thái tài khoản + thu hồi phiên tức thời + `AccountAccessService` (M-7); `POST /auth/otp/login/start` (M-6); SMS qua hàng đợi (M-1); `jose` + runbook xoay khóa (M-9); xử lý cảnh báo audit + spike Prisma 7 (M-8); chính sách migration chỉ tiến + backup/restore + index A17-05 (M-3); yêu cầu refresh cho frontend (M-5, chỉ tài liệu); chống khóa tài khoản (M-10); các mục Low; đồng bộ tài liệu (M-2); chạy tương đương CI cục bộ (H-1).
- **Ngoài phạm vi:** quy trình xóa tài khoản đầy đủ, hồ sơ, gia đình, dữ liệu sức khỏe, nhà cung cấp SMS thật, sửa frontend.
- **Kết quả:** `PHASE_19_1_REPORT.md`.

## Phase 20 — Identity, Consent, Audit
- **Mục tiêu:** hồ sơ tài khoản, onboarding lưu được, sổ đồng thuận, audit append-only.
- **Phạm vi:** `identity`, `health-profile`, `consent`, `audit`.
- **Phụ thuộc:** 19.
- **Công việc:** `PATCH /me`, `/me/health-profile`, `/me/medical-history`, `/me/consents*`, `/me/access-log`; yêu cầu xóa tài khoản dựa trên `AccountAccessService` (19.1). *(`audit_logs` + `AuditService` ghi đã làm sớm ở Phase 19 — BD-25; Phase 20 làm phần đọc.)*
- **Tests:** audit không UPDATE/DELETE được; consent history; PATCH chỉ trường cho phép (mass assignment).
- **Tiêu chí chấp nhận:** dữ liệu 02c–02f lưu và đọc lại đúng.
- **Rủi ro:** yêu cầu pháp lý về đồng thuận (L1) có thể đổi mô hình purpose → giữ purpose là dữ liệu có version.
- **DoD:** DoD chung.
- **Kết quả (Phase 20, cục bộ):** `PHASE_20_REPORT.md`; BD-33…BD-36. Bổ sung `GET /me/health-profile`, `GET /me/medical-history`; yêu cầu xóa cần mật khẩu và chưa xóa dữ liệu; hủy yêu cầu và worker xóa **chưa** làm (chờ câu hỏi mở 10).

## Phase 21 — Access Control & Family
- **Mục tiêu:** Policy Decision Point, quan hệ gia đình, grant/preset/request, data request.
- **Phạm vi:** `access`, `family` (kể cả care tasks, nudges).
- **Phụ thuộc:** 20.
- **Công việc:** `AccessPolicy.check/assert/scopesFor`, `AccessQuery.visibleSubjects` (SQL); `@RequireScope` decorator; serializer redaction (`FamilyMember`); lời mời + token; grants có hạn; thu hồi khi gỡ quan hệ/rút consent; endpoint §6 `family`, `access`.
- **Tests:** chuyển 23 ca `src/tests/permissions.test.tsx` thành test API; ma trận endpoint × vai trò (AUTHORIZATION_MATRIX §5) sinh tự động; IDOR mọi `{id}`; 403 vs 404; grant hết hạn; caregiver không sửa được grant.
- **Tiêu chí chấp nhận:** 100 % endpoint có `memberId` nằm trong test ma trận.
- **Rủi ro:** các mục [CẦN XÁC NHẬN] (BD-11 read_write, preset mặc định) → triển khai theo mặc định an toàn, cấu hình được.
- **Kết quả (Phase 21, cục bộ):** `PHASE_21_REPORT.md`, `ACCESS_CONTROL.md`; BD-37…BD-43. Khác kế hoạch: lời mời không token (BD-38); `care-tasks`/nudge và `AccessQuery`/`@RequireScope`/serializer redaction không làm — PEP gọi `AccessPolicy.authorize` trực tiếp; thao tác ghi chưa có.
- **DoD:** DoD chung.

## Phase 22 — Health Data Core
- **Mục tiêu:** lưu/đọc số đo, nhập tay, rollup, baseline tạm thời.
- **Phạm vi:** `health-data`.
- **Phụ thuộc:** 21.
- **Công việc:** partition tháng + job tạo partition; manual CRUD + revisions; `/ingest/batches` (chưa cần thiết bị thật — dùng seed/ fixture); rollup hourly/daily qua outbox; latest/series/baselines; kiểm tra phạm vi kỹ thuật; seed dữ liệu giả cho dev.
- **Tests:** idempotency lô + bản ghi; late data tính lại rollup; series đúng resolution; `RANGE_TOO_LARGE`; partition pruning (EXPLAIN); p95 series 90 ngày < 200 ms trên 50 triệu dòng giả.
- **Tiêu chí chấp nhận:** màn 04–06e, 71 có đủ dữ liệu qua API (kiểm bằng contract test).
- **Rủi ro:** hiệu năng rollup → đo sớm; ngưỡng TimescaleDB (BD-04).
- **DoD:** DoD chung.
- **Kết quả (Phase 22, cục bộ):** `PHASE_22_REPORT.md`; BD-44…BD-49; 8 operation. Khác kế hoạch: `/ingest/batches` chạy **chỉ ở chế độ fixture** vì chưa có danh tính thiết bị (BD-45); idempotency toàn cục bằng bảng `measurement_keys` (BD-44); baseline tính lúc đọc, mặc định `not_available` (BD-48); **mục tiêu "p95 series 90 ngày < 200 ms trên 50 triệu dòng" chưa được kiểm chứng** — chỉ đo trên ≈ 0,7 triệu dòng tổng hợp (series ngày 60 ngày p95 ≈ 13 ms); không tuyên bố scale (Phase 30).

## Phase 23 — Devices & Ingestion thật — ⏸ HOÃN (HARDWARE UNAVAILABLE)
> **Trạng thái (BD-50):** chủ dự án hoãn toàn bộ phase vì chưa có PUSO Watch, tài liệu phần cứng hay SDK. Không làm phần "chỉ server", không có 23A/23B, không mô phỏng thiết bị. Nội dung dưới đây là kế hoạch gốc, giữ nguyên để mở lại; **tiêu chí chấp nhận chưa đạt**. Phase 24–31 không đánh số lại. Chi tiết phụ thuộc: `PHASE_23_DEFERRAL_REPORT.md`.

- **Mục tiêu:** ghép đôi, gán, trạng thái, firmware info.
- **Phạm vi:** `devices`; xác thực phương án A (DEVICE_INTEGRATION §5).
- **Phụ thuộc:** 22; **tài liệu phần cứng §12 [EXT]**; quyết định web/native (BD-14).
- **Công việc:** manifest import; pairing; assignment lịch sử; status-reports; cảnh báo kỹ thuật (sự kiện cho phase 24); firmware releases.
- **Tests:** không gán trùng; ingest ngoài khoảng assignment bị từ chối; chuyển chủ.
- **Tiêu chí chấp nhận:** một thiết bị thật (hoặc trình mô phỏng do nhà sản xuất cung cấp) đồng bộ end-to-end.
- **Rủi ro:** **chặn bởi EXT** — nếu thiếu tài liệu, phase chỉ làm phần server và đánh dấu "chưa kiểm chứng với phần cứng".
- **DoD:** DoD chung + ghi rõ phần chưa kiểm chứng.

## Phase 24 — Alerts, Notifications, Emergency
- **Mục tiêu:** inbox thông báo, khung cảnh báo có version, SOS trung thực.
- **Phạm vi:** `alerts`, `notifications`, `emergency`.
- **Phụ thuộc:** 22 (23 cho cảnh báo kỹ thuật thiết bị — **hoãn cùng Phase 23**; Phase 24 vẫn làm được phần còn lại, xem `PHASE_23_DEFERRAL_REPORT.md`).
- **Công việc:** `alert_rules` registry (chỉ rule `approved` chạy; MVP chỉ rule kỹ thuật); dedup/cooldown; máy trạng thái; recipients theo grant; notifications in-app + SMS adapter; ưu tiên khẩn cấp; SOS lifecycle + timeline + vị trí theo consent; liên hệ khẩn cấp; thẻ y tế.
- **Tests:** dedup; người nhận đúng tại thời điểm tạo và đọc; SOS kích hoạt kép đồng thời; timeline ghi "chưa gửi được" khi kênh lỗi; push không chứa giá trị đo.
- **Tiêu chí chấp nhận:** SOS end-to-end trên staging với 2 tài khoản; giám sát tuổi job thông báo.
- **Rủi ro:** không có rule lâm sàng được duyệt → không có cảnh báo lâm sàng (đúng thiết kế, phải được chủ sản phẩm chấp nhận); kênh SMS/push (EXT).
- **DoD:** DoD chung.
- **Kết quả (Phase 24, cục bộ có giới hạn):** `PHASE_24_REPORT.md`; BD-51…BD-57; 21 operation (tổng 78); migration `20261208000000_alerts_notifications_emergency`. Khác kế hoạch: registry quy tắc **rỗng** theo quyết định chủ dự án (không cảnh báo lâm sàng/kỹ thuật tự động); SMS/push chỉ có ranh giới adapter trung thực (`not_supported`), không nhà cung cấp; thêm `POST /emergency/events/{id}/acknowledge`; **tiêu chí "SOS end-to-end trên staging với 2 tài khoản" chưa đạt** — chỉ có test hai tài khoản trong ứng dụng; giám sát tuổi job có chỉ số, chưa có cảnh báo/ngưỡng vận hành.

## Phase 25 — Medications, Records, Files
- **Phạm vi:** `medications`, `records`, `files`.
- **Phụ thuộc:** 21.
- **Công việc:** thuốc + lịch + sinh dose events theo múi giờ; job đánh dấu missed; adherence; presigned upload; magic bytes; ClamAV; EXIF strip; presigned GET ngắn hạn.
- **Tests:** dose events qua đổi giờ/ DST-free VN; adherence 14 ngày; tệp infected không tải được; URL hết hạn; IDOR.
- **Tiêu chí chấp nhận:** màn 66–68, 18–18b chạy với API.
- **Rủi ro:** ClamAV tốn RAM (~1 GB) → cân nhắc dịch vụ quét managed ở prod.
- **DoD:** DoD chung.
- **Kết quả (Phase 25, cục bộ có giới hạn):** `PHASE_25_REPORT.md`; BD-58…BD-63; 11 operation (tổng 89); migration `20261209000000_medications_records_files`. Khác kế hoạch: gỡ metadata chỉ cho ảnh (PDF giữ nguyên, tải dạng attachment); `missed` chỉ do hệ thống và nghĩa là "không xác nhận"; chỉ lịch hằng ngày; không sửa/xóa hồ sơ (hợp đồng gốc không có); ClamAV cục bộ (không dịch vụ quét managed); chỉ chủ ghi. Tiêu chí "màn 66–68, 18–18b chạy với API": **chưa đạt ở frontend** (không nối API trong Phase 25; Phase 29) — chỉ đạt ở mức hợp đồng backend.

## Phase 26 — Directory, Appointments, Reports, Programs
- **Phạm vi:** `care-directory`, `appointments`, `reports`, `programs`; provider data requests (dữ liệu do PUSO nhập ở MVP).
- **Phụ thuộc:** 21, 25.
- **Công việc:** danh bạ seed **đã được duyệt nguồn**; availability (`source=none` khi không có đối tác); đặt lịch pending + chống trùng; follow-up; báo cáo cá nhân/gia đình + snapshot + share link; programs/goals.
- **Tests:** đặt song song cùng slot (một thắng, một `SLOT_TAKEN`); báo cáo không chứa scope bị thu hồi; share hết hạn 410; tiến độ chương trình.
- **Tiêu chí chấp nhận:** 14–17b, 18c, 69, 70, 72–75 chạy với API.
- **Rủi ro:** nội dung chương trình cần duyệt lâm sàng; HIS (EXT).
- **DoD:** DoD chung.
- **Kết quả (Phase 26, cục bộ có giới hạn):** `PHASE_26_REPORT.md`; BD-64…BD-69; 31 operation (tổng 120); migration `20261210000000_directory_appointments_reports_programs`. Khác kế hoạch: danh bạ/chương trình thật **khởi đầu rỗng** (không seed) với fixture giả lập tách biệt bằng `CATALOG_FIXTURE_MODE`; yêu cầu dữ liệu cơ sở chỉ có đường vào phía PUSO (không HTTP); link chia sẻ chỉ cho báo cáo cá nhân.

## Phase 27 — AI Assistant & Insights
- **Phụ thuộc:** 22; lựa chọn LLM provider + đánh giá pháp lý (L2, L3).
- **Công việc:** `LlmGateway` port; context builder lọc quyền; guardrails vào/ra; lưu hội thoại 90 ngày; insight template có version (`not_available` khi chưa có ngưỡng duyệt); red-team test suite.
- **Tests:** prompt injection, rò rỉ dữ liệu người không có quyền, không xuất xác suất/chẩn đoán/liều, `AI_UNAVAILABLE`.
- **Tiêu chí chấp nhận:** 100 % ca red-team đạt.
- **Rủi ro:** không chọn được nhà cung cấp hợp lệ → giữ `AI_UNAVAILABLE` (UI đã hỗ trợ).
- **DoD:** DoD chung.
- **Kết quả (Phase 27, cục bộ có giới hạn):** `PHASE_27_REPORT.md`; BD-70…BD-74; 5 operation (tổng 125); migration `20261211000000_ai_assistant_insights`. Khác kế hoạch: không có nhà cung cấp thật nên không có bộ điều hợp LLM thật — chỉ `NoLlmGateway` (mặc định, 503) và bộ điều hợp xác định chỉ dev/test; "100 % red-team" đạt trên guardrail + bộ điều hợp xác định, **không** chứng minh an toàn của mô hình thật.

## Phase 28 — Risk Integration (khung)
- **Phụ thuộc:** 22; **mô hình đã thẩm định [EXT]** cho phần tính toán thật.
- **Công việc:** `risk_model_versions` registry; endpoint trả `not_available`; hợp đồng gọi FastAPI (OpenAPI riêng); FastAPI skeleton chỉ dev/staging với model `development`; trigger chặn ghi kết quả từ model chưa `approved`.
- **Tests:** prod không bao giờ trả `available` khi không có model approved; completeness dưới ngưỡng → `insufficient_data`.
- **Tiêu chí chấp nhận:** 07/07a hiển thị trạng thái trung thực.
- **Rủi ro:** áp lực hiển thị điểm "cho đẹp" → bị chặn bởi thiết kế (trigger + test).
- **DoD:** DoD chung.
- **Kết quả (Phase 28, cục bộ có giới hạn):** `PHASE_28_REPORT.md`; BD-75…BD-78; 2 operation (tổng 127; thêm `risk-assessment/history`, có trong hợp đồng gốc); migration `20261212000000_risk_integration`. Khác kế hoạch: thêm cột `input_spec` vào registry (cần để tính "đủ dữ liệu" mà không bịa ngưỡng); 503 `RISK_ENGINE_UNAVAILABLE` cho engine lỗi/timeout/sai hợp đồng; không có model nào, nên mọi kết quả thật là `not_available`.

## Phase 29 — Frontend Integration
- **Phạm vi:** `httpServices` + `apiClient` + adapter trong frontend; thứ tự FRONTEND_API_MAPPING §4; thay đổi hành vi C1–C14.
- **Phụ thuộc:** 19–26 (27–28 có thể song song). **Nhóm màn Devices (03, 03a–03c, 19–19b) giữ mock cho tới khi Phase 23 được mở lại.**
- **Công việc:** `VITE_API_MODE`; MSW handlers sinh từ OpenAPI cho test; chuyển từng nhóm; giữ mock cho nhóm chưa có API.
- **Tests:** toàn bộ test frontend hiện có chạy với MSW; E2E Playwright với backend staging cho luồng chính (đăng ký → onboarding → xem số đo → mời người thân → cấp quyền → người thân xem → SOS).
- **Tiêu chí chấp nhận:** không màn nào trong 75 màn bị hồi quy giao diện (so ảnh với audit Phase 12–15).
- **Rủi ro:** thay đổi hành vi 12c/21a cần UX duyệt.
- **DoD:** DoD chung + visual regression.
- **Kết quả (Phase 29, cục bộ một phần):** `PHASE_29_REPORT.md`; BD-79…BD-81. Khác kế hoạch: không dùng MSW (test client dùng fetch giả; E2E dùng backend thật); chỉ 10/16 nhóm service đã nối; 21 màn Real, 33 màn còn Deferred; 12c/21a chưa đổi hành vi (cần UX duyệt).
- **Kết quả (Phase 29.1, cục bộ):** `PHASE_29_1_REPORT.md`; BD-82…BD-85. 61/75 màn Real, 2 Partial, 2 Unavailable (backend không có), 7 hoãn hợp lệ (Phase 23), 3 cục bộ; BD-80 giải quyết (BD-85, grace 3 s); Jest timeout là lỗi cấu hình đã sửa.

## Phase 30 — Performance & Security Testing
- **Kết quả (cục bộ):** `PHASE_30_REPORT.md`; BD-86…BD-89 (k6 đọc/ingest, quét authz/IDOR theo OpenAPI, sửa mất liều + chi phí quét toàn cục, tách khóa refresh, nguyên nhân lỗi OTP). Pentest [EXT] chưa làm.
- **Công việc:** k6 load test (ingest, series, list); kiểm thử theo OWASP ASVS L2 checklist + API Top 10; pentest bên ngoài **[EXT, khuyến nghị]**; rà soát threat model; dependency + image scan.
- **Tiêu chí chấp nhận:** p95 < 300 ms cho đọc chính ở tải mục tiêu; không còn lỗ hổng mức cao/nghiêm trọng mở.
- **Rủi ro:** phát hiện cần thay đổi thiết kế → ghi decision mới.
- **DoD:** báo cáo kiểm thử + danh sách rủi ro còn lại được chủ sản phẩm chấp nhận.

## Phase 31 — Operations Readiness
- **Kết quả (cục bộ):** `PHASE_31_REPORT.md`; BD-90…BD-94. Làm được cục bộ: cảnh báo vận hành, độ tươi chữ ký ClamAV, sao lưu/khôi phục có kiểm chứng, xác thực env, cô lập DB test, khóa xóa dữ liệu, runbook, checklist, bàn giao. **Không làm được (phụ thuộc ngoài):** hosting (BD-15), IaC, secret manager, PITR thật, pager/dashboard, on-call, game day có người, CI từ xa, pentest.
- **Công việc:** chọn hosting (BD-15) sau đánh giá pháp lý; IaC; secret manager; PITR + diễn tập khôi phục; runbook sự cố; on-call; dashboard + cảnh báo; quy trình break-glass; chính sách lưu giữ chạy tự động; xuất audit sang storage bất biến.
- **Tiêu chí chấp nhận:** diễn tập khôi phục đạt RTO/RPO mục tiêu; runbook được thử bằng game day.
- **Rủi ro:** yêu cầu lưu trữ trong nước (L2) giới hạn lựa chọn nhà cung cấp.
- **DoD:** checklist go-live ký duyệt bởi kỹ thuật + pháp lý + clinical owner (cho các tính năng lâm sàng).

## Phase 32–38 — Lifestyle Medicine (Phase 32 và 33 xong cục bộ — `PHASE_32_REPORT.md`, `PHASE_33_REPORT.md`; 34–38 chưa bắt đầu)
- **Kế hoạch:** `LIFESTYLE_MEDICINE_PLAN.md` (truy vết sheet `Lifestyle_Pillars`, thiết kế, lộ trình 32→38, phạm vi chính xác Phase 32). Quyết định chờ duyệt: BD-95…BD-99.
- **Phụ thuộc:** Phase 31 (xong cục bộ). Cảm biến/AI/LLM/rủi ro vẫn chờ Phase 23 và các phụ thuộc ngoài; không chặn 32–38 vì chỉ dùng dữ liệu tự khai.
- **DoD:** DoD chung + kiểm thử riêng tư theo scope (kể cả `lifestyle_sensitive`) + gate đầy đủ; không push/deploy.
