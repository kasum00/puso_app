# PHASE REGISTRY

Sổ đăng ký mọi phase của PUSO, đã xong và đã lên kế hoạch, tới phase cuối của `BACKEND_IMPLEMENTATION_PLAN.md` (Phase 31). Đây là nơi duy nhất ghi **số phase, tên, trạng thái và commit**. Nội dung chi tiết của từng phase vẫn nằm ở tài liệu kế hoạch tương ứng; registry không thay thế chúng.

**Quy tắc**
- Số và tên phase lấy nguyên văn từ kế hoạch đã duyệt (`docs/IMPLEMENTATION_PLAN.md` cho Phase 0–9, `docs/PROGRESS.md` cho Phase 10–17, `docs/backend/BACKEND_IMPLEMENTATION_PLAN.md` cho Phase 18–31).
- Phase chèn thêm dùng số thập phân (19.1) và **không** đánh số lại các phase sau. Lộ trình đã duyệt không bị thay đổi ngầm; mọi thay đổi phạm vi phải ghi ở cột "Ghi chú / hoãn lại" và trong `BACKEND_DECISIONS.md`.
- "✅ Xong" chỉ dùng khi có commit và kiểm chứng ghi trong `BACKEND_PROGRESS.md` / `docs/PROGRESS.md`. CI trên GitHub chưa từng chạy (chưa push), nên mọi phase backend đều mang trạng thái **"CI từ xa: chưa kiểm chứng"**.
- Trạng thái: ✅ Xong · 🟡 Xong cục bộ, chờ kiểm chứng từ xa · ⏳ Chưa bắt đầu · ⛔ Bị chặn bởi phụ thuộc ngoài · ⏸ Hoãn có chủ đích theo quyết định của chủ dự án (BD-50).

## 1. Tổng quan

| Phase | Tên | Trạng thái | Commit | Phụ thuộc |
|---|---|---|---|---|
| 0–9 | Frontend: đầu vào, scaffold, design system, domain/mock, các nhóm màn hình, trạng thái, trợ năng, test | ✅ | `3538030` (mốc trước Phase 10) | — |
| 10 | Business Requirements Audit | ✅ | `795b1f2` | 0–9 |
| 11 | Core functional completion (frontend) — 11.1–11.4 | ✅ | `95cb4a1`, `210bbc6` | 10 |
| 12 | Visual audit & refinement | ✅ | `e3c3ffb`, `ee7f3eb` | 11 |
| 13 | Route, journey, negative tests | ✅ | `e3c3ffb`, `ee7f3eb` | 12 |
| 14 | Performance, dependency, security, clinical safety | ✅ | `e3c3ffb`, `ee7f3eb` | 12 |
| 15 | Final verification & packaging (**Frontend RC**) | ✅ | `ee7f3eb` | 12–14 |
| 16–17 | System Architecture & Backend Design | ✅ | `db89007` | 15 |
| 18 | Backend Foundation | 🟡 | `7322901` | 16–17 |
| 19 | Authentication | 🟡 | `283570e` | 18 |
| **19.1** | **Backend Foundation and Authentication Hardening** (chèn thêm) | 🟡 | commit "Phase 19.1" (xem `git log --grep "Phase 19.1"`) | 19, audit `PHASE_16_19_AUDIT.md` |
| 20 | Identity, Consent, Audit | 🟡 | `9c5d4f7` | 19.1 |
| 21 | Access Control & Family | 🟡 | commit "Phase 21" (xem `git log --grep "Phase 21"`) | 20 |
| 22 | Health Data Core | 🟡 | commit "Phase 22" (xem `git log --grep "Phase 22"`) | 21 |
| 23 | Devices & Ingestion thật | ⏸ **HOÃN — chưa có phần cứng** (toàn bộ phase, BD-50; BD-14 vẫn mở) | — | 22 + EXT |
| 24 | Alerts, Notifications, Emergency | 🟡 (triển khai cục bộ có giới hạn; **không** sẵn sàng production: không có SMS/push thật, registry quy tắc rỗng, không điều phối cấp cứu) | commit "Phase 24" (xem `git log --grep "Phase 24"`) | 22 (23 hoãn) |
| 25 | Medications, Records, Files | ⏳ | — | 21 |
| 26 | Directory, Appointments, Reports, Programs | ⏳ | — | 21, 25 |
| 27 | AI Assistant & Insights | ⛔ (nhà cung cấp LLM + pháp lý) | — | 22 + EXT |
| 28 | Risk Integration (khung) | ⏳ (tính toán thật: ⛔ mô hình thẩm định) | — | 22 + EXT |
| 29 | Frontend Integration | ⏳ | — | 19–26 |
| 30 | Performance & Security Testing | ✅ cục bộ | `PHASE_30_REPORT.md` | 29 |
| 31 | Operations Readiness | 🟡 cục bộ (staging/production chưa đạt: hosting BD-15, pháp lý, pentest) | `PHASE_31_REPORT.md` | 30 |
| 32–38 | **Lifestyle Medicine** (đề xuất, `LIFESTYLE_MEDICINE_PLAN.md`): 32 nền tảng + vận động + giấc ngủ + dashboard · 33 dinh dưỡng · 34 căng thẳng + chất có hại · 35 kết nối xã hội + care-task/nudge · 36 mục tiêu/nhắc nhở · 37 báo cáo + dashboard · 38 tích hợp & QA | 32 🟡 xong cục bộ; 33–38 ⏳ chưa bắt đầu | `PHASE_32_REPORT.md` | 31 (cảm biến/AI vẫn chờ Phase 23) |

## 2. Chi tiết từng phase

### Phase 0–15 — Frontend (đã xong)
- **Phạm vi:** ứng dụng React/Vite 75 màn hình chạy dữ liệu mock; kiểm toán yêu cầu (10), hoàn thiện chức năng (11), kiểm toán hình ảnh (12), test route/hành trình (13), hiệu năng/bảo mật/an toàn lâm sàng (14), đóng gói RC (15).
- **Sản phẩm:** `src/`, `docs/PROGRESS.md`, `docs/TEST_REPORT.md`, `docs/VISUAL_AUDIT.md`, `docs/SECURITY_REVIEW.md`.
- **Tiêu chí chấp nhận (đã đạt):** lint, typecheck, 142 unit, build, 11 E2E (TEST_REPORT.md).
- **Hoãn lại / giới hạn:** `docs/KNOWN_LIMITATIONS.md`. Frontend giữ nguyên ở RC `ee7f3eb` cho tới Phase 29.

### Phase 16–17 — System Architecture & Backend Design
- **Phạm vi / sản phẩm:** 17 tài liệu trong `docs/backend/` (kiến trúc, module, DB, API, OpenAPI, bảo mật, threat model, mapping 75 màn, kế hoạch 18–31).
- **Tiêu chí chấp nhận:** OpenAPI 3.1 hợp lệ; mapping trích từ mã frontend (đã đạt).
- **Hoãn lại:** độ lệch tài liệu ↔ mã sau Phase 18–19 (audit M-2) — xử lý ở 19.1.

### Phase 18 — Backend Foundation
- **Phạm vi:** khung NestJS/Prisma/BullMQ, kernel dùng chung, migration khung + role DB, Docker Compose, CI.
- **Tiêu chí chấp nhận:** xem BACKEND_IMPLEMENTATION_PLAN §Phase 18. Đạt cục bộ; **CI chưa chạy trên GitHub** (audit H-1).
- **Hoãn lại:** sinh OpenAPI từ mã (thay bằng kiểm thử hợp đồng ở 19.1, BD-27).

### Phase 19 — Authentication
- **Phạm vi:** 12 endpoint auth + `PUT /me/password` + `GET /me`; argon2id, OTP HMAC, JWT EdDSA, refresh rotation, audit.
- **Tiêu chí chấp nhận:** ca test SECURITY §1 tự động (đạt cục bộ).
- **Hoãn lại → 19.1:** các phát hiện H-1…H-3, M-1…M-10 của audit.

### Phase 19.1 — Backend Foundation and Authentication Hardening (chèn thêm)
- **Lý do chèn:** audit hồi cứu `PHASE_16_19_AUDIT.md` tìm thấy lỗ hổng phải xử lý trước khi xây Identity (Phase 20) lên trên.
- **Phạm vi:** H-1 (chạy tương đương CI cục bộ), H-2 (kiểm thử hợp đồng OpenAPI), M-1 (SMS bất đồng bộ), M-3 (chính sách migration tiến + backup/restore), M-5 (yêu cầu frontend cho refresh), M-6 (đăng nhập bằng OTP), M-7 (trạng thái tài khoản + thu hồi phiên + giao diện công khai), M-8 (cảnh báo Prisma), M-9 (`jose`), M-10 (chống khóa tài khoản), các mục Low, M-2 (đồng bộ tài liệu). H-3 (module phân quyền) **không** thuộc 19.1 — là Phase 21.
- **Sản phẩm:** xem `PHASE_19_1_REPORT.md`.
- **Tiêu chí chấp nhận:** 12 tiêu chí của yêu cầu Phase 19.1; ma trận đóng phát hiện trong báo cáo.
- **Ngoài phạm vi:** quy trình xóa tài khoản đầy đủ, hồ sơ, phân quyền gia đình, dữ liệu sức khỏe, nhà cung cấp SMS thật, thay đổi frontend.
- **Chặn ngoài:** CI GitHub chưa chạy (cần quyền push); nhà cung cấp SMS (BD-26).

### Phase 20 — Identity, Consent, Audit
- **Phạm vi (kế hoạch, giữ nguyên):** `identity`, `health-profile`, `consent`, `audit`: `/me` (PATCH), `/me/health-profile`, `/me/medical-history`, `/me/consents*`, `/me/access-log`; yêu cầu xóa tài khoản (`/me/deletion-request`) dựa trên `AccountAccessService.setAccountStatus('deletion_pending')`.
- **Đã làm (cục bộ):** 10 operation (8 theo thiết kế + `GET /me/health-profile`, `GET /me/medical-history` bổ sung) với `x-implemented`; migration `20261205000000_identity_consent`, `20261205000100_medical_history_status`; sổ đồng thuận chỉ-thêm; yêu cầu xóa = ghi nhận + ngắt truy cập (xem BD-33). Báo cáo: `PHASE_20_REPORT.md`.
- **Tiêu chí chấp nhận:** dữ liệu 02c–02f lưu và đọc lại đúng (trừ năm sinh/cân nặng — xem FRONTEND_API_MAPPING §3.2); audit không sửa/xóa được; PATCH chỉ trường cho phép.
- **Chặn ngoài / chưa làm:** văn bản đồng thuận được duyệt (L1; hiện version 0); quy trình xóa thật + hủy yêu cầu + lưu giữ pháp lý + xóa trong backup (câu hỏi mở 10); xác minh email; CI GitHub chưa chạy.

### Phase 21 — Access Control & Family
- **Phạm vi (kế hoạch, giữ nguyên):** PDP `AccessPolicy`, quan hệ gia đình, grant/preset/request, data request (audit H-3).
- **Đã làm (cục bộ):** 23 operation `x-implemented`; migration `20261206000000…000200`; `AccessPolicy`, `access`/`family`, đọc `/members/{id}/health-profile|medical-history`; xử lý nợ 3.1–3.4. Báo cáo: `PHASE_21_REPORT.md`; kiến trúc: `ACCESS_CONTROL.md`; BD-37…BD-43.
- **Tiêu chí chấp nhận:** 100 % endpoint có `memberId` nằm trong test ma trận — đạt (`access-grants`, `access-flow`, unit PEP).
- **Chưa làm / chặn ngoài:** `care-tasks`/nudge, `provider-connections`, `resources/{kind}/{id}/owner`; thao tác ghi `read_write` (BD-11); người dùng/đọc của cơ sở y tế (Phase 26+); 17 phát hiện HIGH/CRITICAL OS của image (`PHASE_21_REPORT.md` §9 — chặn production); CI GitHub chưa chạy.

### Phase 22 — Health Data Core
- **Phạm vi (kế hoạch, giữ nguyên):** `health-data`: partition, nhập tay, ingest lô, rollup, latest/series/baselines.
- **Tiêu chí chấp nhận (giữ nguyên):** màn 04–06e, 71 có dữ liệu qua API (contract test).
- **Đã làm (cục bộ):** 8 operation `x-implemented` (tổng 57); migration `20261207000000_health_data` (bảng partition tháng + DEFAULT, đăng ký idempotency toàn cục, revisions, lô ingest, rollup giờ/ngày); nhập tay (tạo/đọc/sửa/xóa mềm/lịch sử); ingest lô **chỉ ở chế độ fixture** (BD-45); latest/series/rollup/baseline; `AccessPolicy` mở rộng (`granteeWrite=false`, BD-46); 10 mục mang sang từ Phase 21. Báo cáo: `PHASE_22_REPORT.md`; BD-44…BD-49; ánh xạ màn hình: `FRONTEND_API_MAPPING.md` §3.4.
- **Đạt tiêu chí chấp nhận ở mức nào:** mỗi lời gọi `health.*` của màn 04–06e, 71 có operation đã triển khai với trao đổi 2xx và negative được kiểm chứng hợp đồng. Frontend **chưa** nối API (Phase 29).
- **Chưa làm / chặn ngoài:** ingest từ thiết bị thật (Phase 23, BD-14); tham số lâm sàng `HEALTH_BASELINE_MIN_DAYS` (baseline mặc định `not_available`); rollup tuần/tháng; chính sách lưu giữ; thao tác ghi thay người thân (BD-11); 17 phát hiện HIGH/CRITICAL OS của image; CI GitHub chưa chạy.

### Phase 23 — Devices & Ingestion thật — ⏸ HOÃN: HARDWARE UNAVAILABLE
- **Phạm vi (không đổi):** `devices`, pairing, assignment, status, firmware. **Chặn:** tài liệu phần cứng (DEVICE_INTEGRATION §12), BD-14.
- **Quyết định của chủ dự án (BD-50):** hoãn **toàn bộ** Phase 23, kể cả phần "độc lập phần cứng" (không có 23A/23B; không ghi nhận chia nhỏ). Lý do: chưa có PUSO Watch thật, tài liệu phần cứng chính thức hay SDK của nhà sản xuất. Tiêu chí chấp nhận gốc (thiết bị thật hoặc trình mô phỏng của nhà sản xuất đồng bộ end-to-end) **chưa đạt**.
- **Giữ nguyên:** toàn bộ triển khai Phase 22 (nhập tay, ingest chế độ fixture, rollup, baseline); khóa ingest ở staging/production (`HEALTH_INGEST_FIXTURE_MODE` bị từ chối bởi kiểm tra môi trường; mặc định `403 DEVICE_NOT_ASSIGNED`); không có bảng `devices`, không có trình mô phỏng hay giao thức đoán trước. BD-14 vẫn **mở**.
- **Điều kiện mở lại:** có tài liệu phần cứng (§12) hoặc trình mô phỏng/SDK của nhà sản xuất, và quyết định BD-14. Phân tích phụ thuộc và phần có thể/không thể làm: `PHASE_23_DEFERRAL_REPORT.md`.

### Phase 24 — Alerts, Notifications, Emergency
- **Phạm vi:** `alerts`, `notifications`, `emergency`. **Chặn một phần:** kênh SMS/push; rule lâm sàng được duyệt.
- **Quyết định của chủ dự án:** registry quy tắc được duyệt **rỗng** (không cảnh báo lâm sàng tự động); cảnh báo kỹ thuật thiết bị hoãn cùng Phase 23 (BD-50); thông báo trong ứng dụng là thật phía máy chủ; nhà cung cấp SMS/push hoãn; không điều phối cấp cứu thật.
- **Đã làm (cục bộ):** 21 operation `x-implemented` mới (tổng 78): alerts 4, emergency 11, notifications 6; migration `20261208000000_alerts_notifications_emergency` (11 bảng, không seed); vòng đời cảnh báo, đường ống thông báo (tạo ≠ gửi ≠ xác nhận), hộp thư trong ứng dụng, ranh giới adapter SMS/push trung thực (`not_supported`), vòng đời SOS (`dispatchStatus` hằng `not_supported`), mô hình người nhận, đồng thuận vị trí, liên hệ khẩn cấp, thẻ y tế, thông báo tái sử dụng refresh token (đóng M-4), hàng đợi `emergency-events` ưu tiên + chỉ số giám sát; BD-51…BD-57. Báo cáo: `PHASE_24_REPORT.md`.
- **Tiêu chí chấp nhận gốc (staging, giao thực tế qua kênh ngoài): CHƯA ĐẠT.** Chỉ có bài test hai tài khoản trong ứng dụng (kịch bản A/B/C).
- **Chưa làm / chặn ngoài:** SMS/push thật (nhà cung cấp), báo liên hệ ngoài PUSO, điều phối cấp cứu, quy tắc cảnh báo được duyệt lâm sàng, cảnh báo vận hành khi hàng đợi chậm (Phase 31), `PUT /me/push-tokens`; 17 phát hiện OS của image; CI GitHub chưa chạy.

### Phase 25 — Medications, Records, Files — 🟡 xong cục bộ có giới hạn, **chưa sẵn sàng production**
- **Phạm vi:** `medications`, `records`, `files` (presigned, ClamAV).
- **Đã làm (cục bộ):** 11 operation `x-implemented` mới (tổng 89); migration `20261209000000_medications_records_files` (migration thứ 12; 7 bảng, không seed); thuốc + lịch hằng ngày + dose events + tuân thủ 14 ngày (`taken/(taken+missed)`, `null` khi mẫu số 0) + nhắc in-app; hồ sơ y tế `user_upload/unverified`; tải lên presigned → quarantine → ClamAV fail-closed → `clean` → tải xuống presigned 60 s; thẻ y tế có thuốc; rà soát BD-57 (3 sai khác đã sửa); BD-58…BD-63. Báo cáo: `PHASE_25_REPORT.md`. Ánh xạ màn hình 66–68, 18–18b: `FRONTEND_API_MAPPING.md`.
- **Kiểm chứng:** unit 160, integration 445, frontend 142 (không đổi); Gitleaks sạch; `npm audit --omit=dev` 0.
- **Chưa làm / chặn ngoài:** sửa/xóa hồ sơ và chính sách lưu giữ y tế (chờ pháp lý); lịch theo thứ/khi cần; ghi thay người thân (BD-11); nhà cung cấp S3 production (MinIO chỉ dev/test); giám sát chữ ký ClamAV và hàng đợi (Phase 31); presigned URL không thu hồi trong ≤ 60 s; 17 phát hiện HIGH/CRITICAL OS của image backend/migrate (chặn production); CI GitHub chưa chạy; frontend chưa nối API (Phase 29).

### Phase 26 — Directory, Appointments, Reports, Programs — 🟡 xong cục bộ có giới hạn, **chưa sẵn sàng production**
- **Phạm vi:** `care-directory`, `appointments`, `reports`, `programs` (+ mục tiêu, yêu cầu dữ liệu cơ sở do PUSO quản lý). **Chặn một phần:** nguồn danh bạ đã duyệt, nội dung chương trình được duyệt lâm sàng — hai danh mục thật **khởi đầu rỗng** (hợp lệ).
- **Đã làm (cục bộ):** 31 operation `x-implemented` mới (tổng 120); migration `20261210000000_directory_appointments_reports_programs` (migration thứ 13; 14 bảng, không seed); danh bạ + lịch trống `source: none`; lịch hẹn là yêu cầu `pending` (đặt trùng slot ⇒ `SLOT_TAKEN`); báo cáo cá nhân/gia đình + snapshot bất biến lọc lại theo quyền hiện tại; link chia sẻ (hash, hết hạn/thu hồi); chương trình duyệt-bất-biến + tiến độ; mục tiêu + check-in; `GET /me/provider-connections` + intake yêu cầu dữ liệu phía PUSO; CI có MinIO + ClamAV; BD-64…BD-69. Báo cáo: `PHASE_26_REPORT.md`. Ánh xạ màn hình 14–17b, 18c, 69, 70, 72–75: `FRONTEND_API_MAPPING.md`.
- **Chưa làm / chặn ngoài:** nguồn danh bạ/lịch đối tác thật; nội dung chương trình được duyệt lâm sàng; phía cơ sở (xác nhận lịch, follow-up, đọc dữ liệu); chia sẻ báo cáo cho `user`/`provider`; mọi chặn production cũ (17 phát hiện OS của image, CI GitHub chưa chạy, v.v.); frontend chưa nối API (Phase 29).

### Phase 27 — AI Assistant & Insights — 🟡 xong cục bộ có giới hạn, **chưa sẵn sàng production**
- **Chặn ngoài:** nhà cung cấp LLM hợp lệ + đánh giá pháp lý (L2, L3) — **chưa có**; mặc định giữ `AI_UNAVAILABLE`.
- **Đã làm (cục bộ):** 5 operation `x-implemented` mới (tổng 125): `insights/latest`, 4 operation `ai/conversations`; migration `20261211000000_ai_assistant_insights` (migration thứ 14; 3 bảng, không seed); cổng `LlmGateway` + `NoLlmGateway` (mặc định) + bộ điều hợp xác định chỉ dev/test; ngữ cảnh tối thiểu kiểm lại quyền/consent mỗi tin; guardrail khẩn cấp/đầu ra/che định danh; hội thoại 90 ngày + xóa + purge; insight template có version (`not_available` khi chưa có ngưỡng duyệt); BD-70…BD-74. Báo cáo: `PHASE_27_REPORT.md`.
- **Không kiểm chứng:** không có mô hình thật nào được gọi hay đánh giá; red-team chạy trên guardrail và bộ điều hợp xác định.
- **Chưa làm:** nhà cung cấp LLM thật; danh sách từ khóa khẩn cấp và ngưỡng insight được clinical owner duyệt; `risk-assessment` (Phase 28); mọi chặn production cũ.

### Phase 28 — Risk Integration (khung) — 🟡 xong cục bộ có giới hạn, **chưa sẵn sàng production**
- **Đã làm (cục bộ):** 2 operation `x-implemented` mới (tổng 127): `risk-assessment`, `risk-assessment/history`; migration `20261212000000_risk_integration` (thứ 15; 2 bảng, **không seed**, trigger chặn kết quả từ model chưa `approved`); cổng `RiskEngine` + `NoRiskEngine` (mặc định ⇒ `not_available`) + client FastAPI (timeout 5 s, kiểm hợp đồng); `docs/backend/risk-engine.openapi.yaml` + khung `risk-engine/` (dev/staging, không model); carry-over Phase 27: purge hội thoại tắt mặc định; BD-75…BD-78. Báo cáo: `PHASE_28_REPORT.md`.
- **Không kiểm chứng/không có:** **không có mô hình nguy cơ nào** (không huấn luyện, không tích hợp); engine trong test là stub cục bộ; không ngưỡng/điểm/xác suất nào được tạo.
- **Chưa làm:** mô hình đã thẩm định + clinical owner duyệt (`min_data_completeness`, `input_spec`, quy trình cảnh báo mức cao); mọi chặn production cũ.
- **Chặn (phần tính toán):** mô hình đã thẩm định; khung trả `not_available`.

### Phase 29 — Frontend Integration — 🟡 xong cục bộ (Phase 29 + 29.1), **chưa sẵn sàng production**
- **Phạm vi:** nối frontend với API; refresh single-flight (FRONTEND_API_MAPPING §5, audit M-5); thay đổi hành vi C1–C14.
- **Phase 29:** `apiClient` tập trung, 10 nhóm service, trạng thái trung thực rủi ro/AI/SOS, 7 E2E thật.
- **Phase 29.1 (hoàn thiện, `PHASE_29_1_REPORT.md`):** nối thêm `user, health, family (mời/quyền/yêu cầu), appointment, program, record, report`; ma trận 75 màn: R 21→61, P 6→2, U 4→2, D 33→0, D23 7, L 4→3; BD-80 giải quyết bằng cửa sổ phục hồi refresh phía máy chủ (BD-85); Jest timeout (BD-83); 7 E2E thật mới (tổng 14); kiểm tra tràn ngang 4 khổ.
- **Còn lại:** BD-84 (care-task, thanh toán, `/resources/.../owner`, nội dung chương trình, danh mục cơ sở), Phase 23 hoãn, và mọi chặn production cũ.

### Phase 30 — Performance & Security Testing
- **Phạm vi:** k6, OWASP ASVS L2, pentest bên ngoài (khuyến nghị).
- **Kết quả (cục bộ):** `PHASE_30_REPORT.md`; BD-86…BD-89. Pentest bên ngoài vẫn chưa làm [EXT]; CVE OS chưa vá vẫn chặn production.

### Phase 31 — Operations Readiness
- **Kết quả (cục bộ):** `PHASE_31_REPORT.md`; BD-90…BD-94; `RELEASE_READINESS.md`, `HANDOVER.md`, `RETENTION_POLICY.md`, `runbooks/`. Chỉ đạt mức **sẵn sàng cục bộ**; staging/production **chưa đạt** (phụ thuộc ngoài, xem checklist).
- **Chặn:** hosting (BD-15) sau đánh giá pháp lý; diễn tập PITR thật (19.1 chỉ kiểm chứng backup/restore logic bằng `pg_dump`).

### Phase 32–38 — Lifestyle Medicine (32–37 xong cục bộ; 38 chỉ là kế hoạch)
- **Phase 32 (`PHASE_32_REPORT.md`):** migration #16, scope `lifestyle`, consent `lifestyle_self_report`, module `lifestyle` (6 operation), vận động + giấc ngủ tự khai, 3 màn bổ sung (L1–L3), BD-95/96. Không cảm biến/AI; chặn production cũ giữ nguyên.
- **Phase 33 (`PHASE_33_REPORT.md`):** migration #18 `20261214000000_lifestyle_nutrition`, dinh dưỡng tự khai (bữa ăn + thói quen trong ngày), tóm tắt đếm tất định, sửa/xóa, BD-100. Không thêm operation (133), không ảnh, không calo.
- **Phase 34 (`PHASE_34_REPORT.md`):** migration #19 `20261215000000_lifestyle_sensitive`, scope `lifestyle_sensitive` (12 scope, không preset), căng thẳng/tâm trạng/thư giãn và thuốc lá/vape/rượu bia/khói thuốc tự khai, tóm tắt đếm tất định, chống lộ gián tiếp, BD-101. Không thêm operation (133); check-in tuần/`lifestyle_instruments` chưa làm (chờ từ ngữ duyệt, BD-99).
- **Phase 35 (`PHASE_35_REPORT.md`):** migration #20 `20261216000000_social_care_tasks`, trụ cột `social` (kết nối xã hội tự khai, nhạy cảm, `lifestyle_sensitive`), scope `care_requests` (13 scope, không preset; quyền *hỏi* tách khỏi quyền đọc), purpose `lifestyle_family_checkin` (v0 nháp), bảng `care_tasks`/`care_nudges`, 5 operation (`/care-tasks` ×4, `POST /members/{id}/nudges`; 138/147), thông báo `care.*` trong ứng dụng (không SMS/push), 12d/11 nối API thật, BD-102. Không ghi thay (BD-11 vẫn mở).
- **Phase 36 (`PHASE_36_REPORT.md`):** migration #21 `20261217000000_lifestyle_goals_reminders`, bảng `lifestyle_goals` (tiến độ suy ra từ ghi nhận, không lưu) và `lifestyle_reminders`, 7 operation (`/members/{id}/lifestyle/goals` ×2, `PATCH /lifestyle/goals/{id}`, `/lifestyle/reminders` ×4; `x-implemented` 147/154), job worker `send-lifestyle-reminders` (không gửi đôi, bỏ qua nhắc trễ > 3 giờ, kiểm lại consent, theo múi giờ hiện tại), mẫu thông báo `lifestyle.reminder`, màn L6 + mục tiêu ở L2, BD-103. Không scope mới, không nội dung chương trình mới.
- **Phase 37 (`PHASE_37_REPORT.md`):** không migration, không operation mới (`x-implemented` vẫn 147/154): mục báo cáo `lifestyle` / `lifestyle_sensitive` (opt-in) trong `ReportBuilder`, tham số `sections`/`memberIds`/`days` cho báo cáo trực tiếp, kiểm lại quyền và consent ở mỗi lần đọc/chia sẻ, liên kết không bao giờ có trụ cột riêng tư; màn L7, dashboard L1 hoàn thiện, lối vào ở hồ sơ người thân; BD-104.
- **Nguồn:** `PUSO_Hardware_BOM_IMU_Radar_Rev4.xlsx` › `Lifestyle_Pillars`. **Phạm vi:** chỉ phần mềm, tự khai; 6 trụ cột; +6 route (75→81); hoàn thiện care-task/nudge qua Kết nối xã hội (không ghi thay). Chi tiết, truy vết, phụ thuộc, riêng tư, kiểm thử và **phạm vi chính xác Phase 32**: `LIFESTYLE_MEDICINE_PLAN.md`.
- **Hoãn/giữ nguyên:** Phase 23, cảm biến, CV, LLM, mô hình nguy cơ, điểm/ngưỡng lâm sàng; mọi chặn production cũ.

## 3. Phát hiện được hoãn có chủ đích

| Phát hiện | Hoãn tới | Lý do |
|---|---|---|
| H-3 Module phân quyền | Phase 21 | **Đã xử lý ở Phase 21** (`AccessPolicy`, PEP đọc thành viên) |
| 17 phát hiện HIGH/CRITICAL OS (Debian 12) trong image | Phase 31 (quyết định image nền) | Chưa có bản vá (CVE-2023-45853 `will_not_fix`); không triệt tiêu; chặn production |
| `care-tasks`/nudge, `provider-connections`, `resources/owner`, thao tác ghi thay người thân | Sau khi BD-11 được quyết / Phase 24+ (care-tasks), 26+ (provider) | Không giả lập; chưa có quyền ghi được duyệt; Phase 22 chủ động chặn mọi ghi của người được cấp quyền (BD-46) |
| Xác minh CI trên GitHub (H-1) | Khi được phép push | Không push khi chưa có ủy quyền |
| Nhà cung cấp SMS thật | Khi có hợp đồng | BD-26; không tích hợp nhà cung cấp trả phí |
| 20 cảnh báo moderate trong devDependencies (jest → glob/minimatch) | Phase 30 hoặc khi Jest phát hành bản vá | Chỉ ở công cụ test, không có trong image runtime |
| Xóa dữ liệu thật sau 30 ngày, hủy yêu cầu xóa, xử lý bản sao lưu | Chờ quyết định pháp lý (câu hỏi mở 10); không sớm hơn Phase 31 | Phase 20 chỉ ghi nhận yêu cầu và ngắt truy cập (BD-33) |
| Văn bản đồng thuận được duyệt | Khi có tài liệu pháp lý (L1) | Hiện version 0 = bản nháp, chặn khi cấp ở staging/production |
| `CONSENT_LOCKED`, `preferredProviderId`, `weight` onboarding | Phase 23 (**hoãn**) / 26 / 29 | Cần devices, directory; `weight` số đo đã có (Phase 22) nhưng onboarding vẫn là thuộc tính hồ sơ — nối ở Phase 29 |
| `FamilyMember.status`/`device` | Phase 23 (**hoãn**; `device` giữ `null`), chưa có bộ phân loại cho status | Không bịa phân loại: giữ `null` |
| Ingest thật, danh tính thiết bị, `deviceClockOffsetMs`, `DEVICE_NOT_ASSIGNED_AT_TIME` | Phase 23 (**hoãn**, BD-50) | Chặn bởi tài liệu phần cứng (BD-14); Phase 22 chỉ có chế độ fixture |
| Hiệu năng baseline: tính lúc đọc (`median_28d_v0`, ≈ 83 ms SQL ở bộ ~44k dòng/28 ngày) đang là nút cổ chai của `latest`; cân nhắc baseline tính sẵn | Phase 30 (hiệu năng) | Chỉ đánh giá; giữ nguyên ngữ nghĩa trung vị trên số đo thô (không dùng trung vị của trung bình ngày); không tối ưu sớm |
| Tham số lâm sàng của baseline (`HEALTH_BASELINE_MIN_DAYS`), ngưỡng `stale_after_hours` được duyệt | Khi clinical owner / sản phẩm quyết | Mặc định `not_available`; ngưỡng tạm thời (BD-48/49) |
| Chính sách lưu giữ/xóa số đo, rollup tuần/tháng | Phase 31 / 29 | Không bịa thời hạn lưu giữ |
| ~~Thông báo cho người dùng khi phát hiện tái sử dụng refresh token (M-4)~~ | **Đã làm ở Phase 24** (BD-56) | Thông báo bảo mật `security.refresh_reuse` trong ứng dụng; không có kênh ngoài |
| Nhà cung cấp SMS/push, báo liên hệ ngoài PUSO, điều phối cấp cứu, quy tắc cảnh báo được duyệt, cảnh báo vận hành hàng đợi | Khi có nhà cung cấp/quyết định lâm sàng/Phase 31 | Không giả lập; trạng thái kênh `not_supported`; staging acceptance gốc của Phase 24 chưa đạt |
- **Phase 38 (`PHASE_38_REPORT.md`, `FINAL_ACCEPTANCE.md`):** tích hợp cuối, QA, bàn giao — **nghiệm thu CỤC BỘ** (staging/production chưa đạt). Không migration, không operation mới. Sửa: `Retry-After` thật tới nửa đêm VN, che log lối sống, test chập chờn giờ/UUID, đích chạm và cấp tiêu đề, sao lưu đối chiếu bảng lối sống. Bổ sung: `phase38.spec.ts` (biên giờ + ma trận quyền), `phase38-perf.spec.ts`, E2E thật `phase38.spec.ts`. BD-105. Gói phát hành cục bộ + `SHA256SUMS`.
