# PHASE 28 — Risk Integration (khung) — Báo cáo

**Trạng thái:** 🟡 xong **cục bộ có giới hạn**, **chưa sẵn sàng production**. Commit cục bộ trên `f2214bc`, chưa push. Phase 23 vẫn hoãn; frontend RC `ee7f3eb` giữ nguyên (nối API là Phase 29).

> **Điều quan trọng nhất:** **không có mô hình nguy cơ nào** — không được huấn luyện, tích hợp hay thẩm định. Registry rỗng, không seed. Mọi kết quả thật là `not_available`. Không có xác suất, ngưỡng lâm sàng hay điểm nào do PUSO tạo ra. Engine trong test là **stub HTTP cục bộ** (test double), không phải mô hình.

## 1. Truy vết phạm vi → mã → kiểm chứng

| Yêu cầu | Triển khai | Kiểm chứng |
|---|---|---|
| Registry `risk_model_versions` | migration `20261212000000_risk_integration` (thứ 15, 2 bảng, **không seed**); CHECK duyệt đủ trường; trigger chuyển trạng thái một chiều + bất biến sau duyệt; role ứng dụng chỉ SELECT | `risk-default.spec.ts`: unique `(code,version)`, duyệt cần owner/model card/min completeness/input spec/ngày, development không nhảy thẳng `approved`, nội dung đã duyệt bất biến, retired là cuối, không xóa được bản đã rời development, quyền role |
| Trigger chặn kết quả từ model chưa duyệt | `risk_assessment_guard`; `risk_assessments` append-only | từ chối kết quả từ model `development`/`clinical_validation`/`suspended`/`retired`; completeness dưới `min_data_completeness` bị từ chối; UPDATE/DELETE bị từ chối; model bị suspend sau đó không nhận thêm kết quả |
| `GET /members/{id}/risk-assessment` (+ `/history`, có trong hợp đồng gốc) | `modules/risk` (`RiskService`, `RiskController`); resource `risk_assessment` (scope `insights` + `vitals_latest`) | mặc định `not_available`; `consent_required`; người lạ 404, thiếu scope 403, có `insights`+`vitals` 200 và ghi audit `data.risk_assessment.read`; thu hồi grant/consent có hiệu lực ngay |
| Tích hợp độc lập nhà cung cấp | cổng `RiskEngine`; `NoRiskEngine` (mặc định); `FastApiRiskEngine`; chọn ở một chỗ (`RiskModule`) | engine `none` + model approved ⇒ vẫn `not_available` |
| Hợp đồng FastAPI riêng | `docs/backend/risk-engine.openapi.yaml` (`POST /v1/assess`) | client kiểm schema nghiêm ngặt (không trường thừa, không số, category chỉ khi `computed`) |
| Khung FastAPI dev/staging | `risk-engine/` (luôn `withheld_low_confidence`, `validation_status=development`, từ chối chạy ở production, không log thân yêu cầu) | smoke-test bằng `fastapi.testclient` (healthz 200, thiếu token 401, kết quả đúng, trường thừa 422); **image Docker chưa build** |
| Màn 07/07a | `FRONTEND_API_MAPPING.md` (Phase 28) | hợp đồng backend; frontend chưa nối |

Tổng: 2 operation `x-implemented` mới (127), BD-75…BD-78, mã lỗi 503 `RISK_ENGINE_UNAVAILABLE`.

### Tests bắt buộc
| Yêu cầu | Test |
|---|---|
| Production không trả `available` khi không có model approved | `risk-engine.spec.ts`: model `development/clinical_validation/suspended/retired` + engine sẵn sàng trả lời ⇒ `not_available`, engine **không được gọi**, không lưu gì; engine trả lời cho model khác/phiên bản khác/`validation_status=development`/`environment=development` (model thật) ⇒ 503 |
| Kết quả từ model chưa duyệt bị từ chối ở DB | `risk-default.spec.ts` (4 trạng thái × INSERT bằng migrator) |
| Thiếu dữ liệu / thiếu model | completeness dưới `min_data_completeness` **của model** ⇒ `insufficient_data` + `missingData`, không gọi engine; model đổi ngưỡng ⇒ kết quả đổi (ngưỡng không nằm trong mã); `input_spec` hỏng ⇒ `not_available`; không có model ⇒ `not_available` |
| Toàn vẹn phiên bản model | xem trên |
| Phân quyền, rút consent | stranger 404 / thiếu scope 403 / thu hồi grant / rút consent ⇒ `consent_required`, history rỗng; **rút consent trong lúc engine đang tính** ⇒ không lưu, không hiển thị |
| FastAPI timeout, không sẵn sàng, sai phản hồi | stub: timeout (1 s ở test, 5 s ở hợp đồng), 500, ngắt kết nối, 7 dạng phản hồi sai ⇒ 503 `RISK_ENGINE_UNAVAILABLE`, có `Retry-After`, không lộ chi tiết nội bộ, không lưu gì |
| Cô lập fixture dev | model `synthetic_fixture` vô hình khi tắt fixture; câu trả lời `environment=development` chỉ chấp nhận cho fixture ngoài staging/production; cấu hình từ chối URL ngoài mạng riêng nếu chưa duyệt pháp lý |

Đặc trưng gửi engine: chỉ trung bình theo ngày của metric theo `input_spec`; test xác nhận body không chứa user id/SĐT và `Idempotency-Key = featureHash`. Kết quả idempotent theo (subject, feature_hash, model): gọi lại không gọi engine lần hai.

## 2. Kết quả kiểm chứng (chạy thật, Windows dev)

| Kiểm tra | Kết quả |
|---|---|
| backend lint, typecheck, build, `openapi:sync`, `prisma validate`, `db:status`, `db:immutable`, `db:drift` | tất cả exit 0 |
| backend unit | **209/209** (sau khi thêm mã lỗi vào `API_DESIGN.md` §5; lần đầu 1 test lệch catalog đã sửa) |
| backend integration, cấu hình mặc định | **chưa xanh trong một lần chạy**: 4 lần chạy đầy đủ, mỗi lần 1–2 test lỗi **do timeout 5 s** ở các test khởi động/dừng worker hoặc chờ OTP (`alerts`, `database`, `notifications`, `BD-57`, `api close`), **khác nhau mỗi lần**, đều **qua khi chạy riêng**; một lần chạy **loại trừ** hai suite `risk-*` cũng lỗi tương tự ⇒ không do mã Phase 28. Nguyên nhân gốc **chưa xác định** (cùng loại "lỗi OTP/timeout nhạy tải" đã ghi từ Phase 25–27); không tắt/bỏ qua kiểm tra nào |
| backend integration với `--testTimeout=30000` (chỉ cờ CLI, không đổi mã/cấu hình) | **526/526, 29 suite, exit 0** (gồm contract + độ phủ hợp đồng + `migrations.spec`; 38 test mới: `risk-default` 17, `risk-engine` 21) |
| Một lỗi thật được sửa | `ai-assistant.spec.ts` quét toàn bảng audit tìm chuỗi `12345` ⇒ UUID ngẫu nhiên trong `details` có thể chứa chuỗi này; đổi sang dấu hiệu riêng (`zq9xk4mw`) |
| frontend lint, typecheck, test | exit 0; 142/142 |
| `npm audit --omit=dev` | 0 lỗ hổng |
| `npm audit` đầy đủ | exit 1: 20 moderate (devDependencies, không đổi) |
| Docker build `runtime` và `migrate` | exit 0 |
| Gitleaks (`src`, `docs`, `.github`, git history; thêm: `backend/src`, `backend/test`, `backend/prisma`, `risk-engine`, `docs` cho mã mới) | sạch |
| Gitleaks `backend` (cả thư mục) | không chạy lại; 5 phát hiện đã biết chỉ ở `backend/.env` cục bộ (gitignored) — xem `PHASE_26_REPORT.md` §8 |
| Trivy `--ignore-unfixed` HIGH/CRITICAL (backend, migrate) | 0 / 0 |
| Trivy không `--ignore-unfixed` | backend 17 (HIGH 16, CRITICAL 1), migrate 17 — OS chưa có bản vá, **vẫn chặn production** |

Lưu ý môi trường: Docker Desktop phải khởi động lại đầu phiên (các container dev được `docker start`). CI GitHub **chưa chạy**; không có mô hình thật nào được gọi.

## 3. Quyết định thiết kế đáng chú ý
- **`input_spec`** (bổ sung so với DATABASE_DESIGN): không có nó thì không biết "đủ dữ liệu" nghĩa là gì mà không bịa ngưỡng; cùng `min_data_completeness` đều do clinical owner đặt khi duyệt.
- Completeness = share ngày hợp lệ (chất lượng good/fair) theo feature trong cửa sổ, làm tròn **xuống**; khoảng trống không nội suy.
- Engine lỗi ⇒ 503 (không giả `not_available`), để UI phân biệt "chưa có" và "tạm thời hỏng".
- Mức "cao" **không** tự gửi thông báo khẩn cấp.

## 4. Carry-over Phase 27 (đã xử lý)
`PURGE_AI_CONVERSATIONS_ENABLED` mặc định `false` (env, `.env.example`, BD-73, DEPLOYMENT, test cấu hình); hết hạn vẫn 404, `DELETE` của chủ vẫn hoạt động. Disclaimer trợ lý chuyển Phase 29. Giữ nguyên: chưa kiểm chứng mô hình thật, từ khóa khẩn cấp tạm thời, chưa có ngân sách token/giám sát lạm dụng. Nguyên nhân các lần timeout/treo chưa được xác định (không khẳng định). Chi tiết: `PHASE_27_REPORT.md` §9, BD-78.

## 5. Giới hạn và chặn production còn lại
- **Không có mô hình thẩm định [EXT]**; clinical owner chưa duyệt `min_data_completeness`, `input_spec`, quy trình cảnh báo mức cao; engine thật, mTLS/secret manager chưa có.
- Khung `risk-engine/` chưa build image, không dùng ở production.
- `risk_assessments` giữ suốt đời tài khoản (Loại A, theo thiết kế); chưa có chính sách xóa/lưu giữ được duyệt.
- Engine tính theo yêu cầu khi đọc (tối đa một lần/tập đặc trưng); chưa có rate-limit riêng cho endpoint (lỗi engine không bị khuếch đại vì không retry).
- Mọi chặn production cũ giữ nguyên: 17 phát hiện HIGH/CRITICAL OS, CI GitHub chưa chạy, `npm audit` đầy đủ 20 moderate (dev), S3/SMS/push production, test tích hợp nhạy tải (timeout 5 s, §2), frontend chưa nối API.

## 6. Phạm vi chính xác của Phase 29 (không bắt đầu)
**Phase 29 — Frontend Integration.** Phụ thuộc: 19–26 (27–28 song song). Phạm vi: `httpServices` + `apiClient` + adapter; `VITE_API_MODE`; MSW handlers sinh từ OpenAPI; chuyển từng nhóm theo FRONTEND_API_MAPPING §4; nhóm Devices (03, 03a–03c, 19–19b) giữ mock (Phase 23 hoãn). Với Phase 27–28: màn 04/12/08/08a (trợ lý/insight: `generator.kind`, gắn disclaimer từ UI cho tới khi API có) và 05/07/07a (hiển thị trung thực theo `status`: `not_available`, `insufficient_data` + `missingData`, `withheld_low_confidence`, `consent_required`, 503; **không** chuyển điểm nguy cơ seed của mock sang backend). Tests: test frontend hiện có chạy với MSW; E2E Playwright cho luồng chính. Chấp nhận: không hồi quy giao diện trong 75 màn. Rủi ro: thay đổi hành vi 12c/21a cần UX duyệt.

## 7. Bổ sung sau rà soát (xử lý ở Phase 29)
- Image `risk-engine/` **đã build** (`puso-risk-engine:p29`) và smoke-test: `/healthz` 200, thiếu token 401, kết quả `withheld_low_confidence` + `validation_status=development`, chạy uid 10001; `APP_ENV=production` ⇒ từ chối khởi động (exit 1), token < 16 ký tự bị từ chối. Dockerfile mặc định `APP_ENV=development` (chỉ dev/staging). Khung vẫn không dùng ở production.
- Lỗi timeout 5 s của `test:int` mặc định: chẩn đoán ở `PHASE_29_REPORT.md` §1 (`testTimeout: 30_000` trong project integration **không có hiệu lực**; nguyên nhân chậm gián đoạn chưa xác định).
