# PHASE 26 — Danh bạ, lịch hẹn, báo cáo, chương trình, mục tiêu — Báo cáo

**Trạng thái:** 🟡 xong **cục bộ có giới hạn**, **chưa sẵn sàng production**. Commit cục bộ trên `91db69b`, chưa push. Phase 23 vẫn hoãn. Frontend RC `ee7f3eb` giữ nguyên (nối API là Phase 29).

## 1. Truy vết phạm vi → mã → kiểm chứng

| Phạm vi | Màn hình | Triển khai | Kiểm chứng (integration `phase26*.spec.ts`) |
|---|---|---|---|
| Danh bạ (cơ sở, bác sĩ, lịch trống) | 14, 15–15e | `modules/directory`; 5 operation | lịch trống ⇒ `source: none`; fixture chỉ hiện khi `CATALOG_FIXTURE_MODE`; tắt cờ ⇒ 404 mọi nơi; env từ chối cờ ở staging/production |
| Lịch hẹn + follow-up | 15c–15f, 75 | `modules/appointments`; 6 operation | **đặt song song cùng slot: một 201, một 409 `SLOT_TAKEN`**; sở hữu (người lạ 404, người thân chỉ đọc 403 khi không/hết scope); vòng đời pending→đổi giờ→hủy, trạng thái cuối bất biến, DB chặn nhảy trạng thái |
| Báo cáo cá nhân/gia đình + snapshot | 18c, 72, 73 | `modules/reports` (`ReportBuilder`); 4 operation | lọc theo scope, `excluded` công bố; **snapshot lọc lại sau khi thu hồi quyền** (cả báo cáo live); snapshot bất biến (`puso_app` không UPDATE/DELETE) |
| Link chia sẻ an toàn | 18c | `reports.service` (4 operation, 1 công khai) | **hết hạn 410, thu hồi/không rõ 404**, token chỉ hash (không có trong DB và audit), đếm lượt xem, chủ bị khóa ⇒ 404, `no-store`, chỉ link/chỉ báo cáo cá nhân |
| Chương trình + tiến độ | 16, 17–17b | `modules/programs`; 6 operation | **chỉ `approved` đăng ký được**, nội dung duyệt bất biến (trigger) và chỉ `→retired`, `CONSENT_REQUIRED`, một đăng ký active, tiến độ theo hành động, thu hồi scope ⇒ mất quyền đọc |
| Mục tiêu + check-in | 16, 16a | `GoalsService`; 5 operation | tiến độ theo check-in, `achieved` không nhận check-in, người thân chỉ đọc, người lạ 404 |
| Yêu cầu dữ liệu cơ sở do PUSO quản lý | 21a, 69 | `DataRequestsService.createByOperator` + `GET /me/provider-connections` | **không có HTTP intake**; kiểm tra cơ sở/chủ thể/scope; audit `system`; chỉ chủ thể thấy/trả lời; kết nối biến mất khi rút consent |
| CI MinIO + ClamAV | — | `.github/workflows/backend-ci.yml`, `.env.example` | chỉ rà soát tĩnh; **chưa chạy trên GitHub** |

Tổng: 31 operation `x-implemented` mới (120), migration `20261210000000_directory_appointments_reports_programs` (13, 14 bảng, **không seed**), BD-64…BD-69.

## 2. Kết quả kiểm chứng (chạy thật trên máy dev, Windows)
Lần chạy cuối (sau mọi sửa), mã thoát thật:

| Kiểm tra | Kết quả |
|---|---|
| backend lint, typecheck, build, `openapi:sync`, `prisma validate`, `db:status`, `db:immutable`, `db:drift` | tất cả exit 0 |
| backend unit | 170/170 |
| backend integration (`test:int`, gồm contract + độ phủ hợp đồng + migrations) | **461/461, 25 suite, exit 0** (16 test Phase 26: `phase26.spec.ts`, `phase26-isolation.spec.ts`) |
| frontend lint, typecheck, test | exit 0; 142/142 |
| `npm audit --omit=dev` | 0 lỗ hổng |
| `npm audit` đầy đủ | exit 1: 20 moderate (devDependencies, không đổi) |
| Docker build `runtime` và `migrate` | exit 0; runtime không chứa prisma/typescript/jest |
| Gitleaks (thư mục `src`, `docs`, `.github`; git history 16 commit) | sạch |
| Gitleaks (thư mục `backend`) | 5 phát hiện **chỉ** ở `backend/.env` — tệp dev cục bộ, **gitignored, không nằm trong git**; không có phát hiện ở mã/test/migration mới |
| Trivy `--ignore-unfixed` HIGH/CRITICAL (backend, migrate, MinIO digest, ClamAV digest) | 0 / 0 / 0 / 0 |
| Trivy **không** `--ignore-unfixed` | backend 17 (HIGH 16, CRITICAL 1) và migrate 17 — phát hiện OS chưa có bản vá, **vẫn chặn production**; MinIO 0, ClamAV 0 |

Lịch sử các lần chạy (không che): lần đầu `test:int` lỗi teardown `DROP DATABASE … WITH FORCE` của `migrations.spec` (461/461 test qua) — không tái hiện (3 lần chạy riêng và các lần đầy đủ sau đều qua); lần hai lỗi độ phủ hợp đồng: `GET /reports/family` và `GET /program-enrollments` chưa có phản hồi 2xx được kiểm chứng ⇒ bổ sung test; lần ba `medications.spec` (Phase 25) quá 5 s — xem §3 mục 5. Không tắt/bỏ qua kiểm tra nào. CI GitHub **chưa chạy**.

## 3. Phát hiện trong lúc làm (đã sửa, có test)
1. **Rò bí mật qua sổ idempotency:** `POST /reports/{id}/shares` còn `@Idempotent()` ⇒ URL (bí mật trả một lần) sẽ nằm trong bảng idempotency. Đã bỏ; OpenAPI bỏ tham số; test kiểm tra token không có trong DB/audit.
2. **Lỗi 500 thật:** `GET /me/provider-connections` lỗi SQL (cột chưa GROUP BY) — chỉ test tích hợp bắt được.
3. **Hợp đồng sai:** `ProgramDetail` dùng `allOf` + `additionalProperties:false` ⇒ mọi phản hồi hợp lệ bị coi sai; viết lại thành một schema phẳng.
4. **Độ phủ hợp đồng:** teardown buộc mỗi operation có ít nhất một phản hồi 2xx được kiểm chứng; bổ sung `GET /reports/family` và `GET /program-enrollments` vào test.
5. **Test Phase 25 phụ thuộc kích thước DB test:** `generateAllDoses` quét MỌI thuốc đang dùng trong DB test dùng chung (chỉ lớn lên theo mỗi lần chạy: 380 thuốc, ~20 nghìn người dùng); vài test của `medications.spec` vượt giới hạn mặc định 5 s và lỗi lặp lại. Không sửa logic: nới timeout 30 s cho tệp đó (`jest.setTimeout`), ghi chú trong mã; cách ly/dọn DB test là Phase 31.

## 4. Hành vi cần biết (không phải lỗi)
- Bác sĩ **chưa có slot** ⇒ yêu cầu giờ mong muốn được nhận như yêu cầu `pending` (không bịa giờ kết thúc); khi đã có slot ⇒ chỉ được yêu cầu đúng slot (`SLOT_UNAVAILABLE`).
- Người thân đã có quan hệ nhưng thiếu/bị thu hồi scope nhận **403** `PERMISSION_DENIED`; người lạ nhận 404 (chính sách Phase 21).
- Cơ sở/bác sĩ/slot/chương trình thật **rỗng** cho đến khi PUSO nhập nguồn đã xác minh; `rating` luôn `null`.

## 5. Giới hạn và chặn production còn lại
- Không tích hợp bệnh viện: không xác nhận lịch, không follow-up thật (`source: none`), không đọc dữ liệu phía cơ sở; `shareScopes` kèm lịch bị từ chối (422).
- Nguồn danh bạ/lịch đối tác và nội dung chương trình được duyệt lâm sàng **chưa có** (BD-64, BD-67).
- Chia sẻ báo cáo cho `user`/`provider` chưa hỗ trợ (BD-66). Người cầm link đọc được tới khi hết hạn/thu hồi.
- Mọi chặn production cũ giữ nguyên: 17 phát hiện HIGH/CRITICAL OS của image backend/migrate (khi không `--ignore-unfixed`), CI GitHub chưa chạy (kể cả bước MinIO/ClamAV mới), nhà cung cấp S3/SMS/push production, frontend chưa nối API, `npm audit` đầy đủ 20 moderate (devDependencies).

## 6. Phát hiện bảo mật/toàn vẹn chuyển sang Phase 30–31
> **Cập nhật Phase 30:** lỗi OTP chập chờn đã xác định nguyên nhân (BD-88); TOCTOU vé tải lên không khai thác được (có test); presigned không thu hồi, trust proxy và giám sát link vẫn còn (`PHASE_30_REPORT.md` §6).
- **Từ Phase 25 (giữ nguyên, chưa xử lý):** presigned URL không thu hồi ≤ 60 s; giám sát chữ ký ClamAV và hàng đợi quét; nhà cung cấp S3 production; lỗi OTP nhạy tải chưa xác định nguyên nhân; sửa/xóa hồ sơ chờ pháp lý; 17 phát hiện OS của image.
- **Mới từ Phase 26:** (a) giới hạn tốc độ link công khai theo IP phụ thuộc cấu hình `trust proxy` đúng ở production; (b) cần cảnh báo/giám sát số lượt xem bất thường của link và tỷ lệ 404 trên `/reports/shared/*`; (c) rà soát lại `appointments` khi có phía cơ sở (xác nhận/follow-up) — cần mô hình danh tính vận hành (BD-69); (d) chính sách lưu giữ snapshot báo cáo (hiện giữ vô thời hạn, không có DELETE) chờ pháp lý/kiểm toán; (e) `migrations.spec` có một lần lỗi teardown `DROP DATABASE … WITH FORCE` (permission denied to terminate process), không tái hiện — theo dõi; (f) DB test dùng chung tăng không giới hạn làm test chậm dần (§3 mục 5) — cần DB test cô lập/dọn ở Phase 31; (g) `backend/.env` cục bộ chứa thông tin dev (đã gitignore): đảm bảo không bao giờ vào image/commit (Gitleaks `dir` luôn báo).

## 7. Phạm vi chính xác của Phase 27 (không bắt đầu)
Phase 27 — **AI Assistant & Insights**. Phụ thuộc: 22; **chặn:** nhà cung cấp LLM hợp lệ + đánh giá pháp lý (L2, L3) — khi chưa có, giữ `AI_UNAVAILABLE`. Công việc: cổng `LlmGateway`, bộ dựng ngữ cảnh lọc theo quyền (AccessPolicy), guardrail, lưu hội thoại 90 ngày, mẫu insight có phiên bản (`not_available` khi chưa có ngưỡng được duyệt), bộ red-team. Chấp nhận: 100% red-team đạt.

## 8. Bổ sung sau rà soát (làm ở Phase 27)
- **Link chia sẻ — thử lại/tạo trùng:** đã kiểm chứng bằng test (`phase26.spec.ts`): `POST /reports/{id}/shares` **cố ý không idempotent**; gọi lại (kể cả cùng `Idempotency-Key`) tạo link thứ hai độc lập, thu hồi riêng được; URL không nằm trong sổ idempotency. Hệ quả: nếu mất phản hồi, link "mồ côi" tồn tại tới khi hết hạn/thu hồi — danh sách trả `url: null` nên chủ chỉ có thể **thu hồi**, không lấy lại URL. Giới hạn 50 link hoạt động/người. Chấp nhận có chủ ý (bí mật không được lưu); ghi vào Phase 30.
- **Phát hiện Gitleaks ở `backend/.env`:** đã xác minh — 5 dòng là biến mật khẩu dev cục bộ (`POSTGRES_PASSWORD`, `PUSO_MIGRATOR_PASSWORD`, `PUSO_APP_PASSWORD`, `MINIO_ROOT_PASSWORD`, `S3_SECRET_ACCESS_KEY`); tệp **không** nằm trong git (`git ls-files` rỗng, gitignored, không có trong lịch sử), bị `.dockerignore` loại, và **không có** trong image runtime. Không phải rò rỉ; vẫn là thông tin dev cục bộ cần giữ ngoài repo.
- **DB test tăng không giới hạn và lỗi teardown `migrations.spec`:** giữ ở backlog Phase 31 (cô lập/dọn DB test; theo dõi lỗi teardown).
