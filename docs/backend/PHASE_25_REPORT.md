# PHASE 25 — Thuốc, hồ sơ y tế và tệp — Báo cáo

> **Trạng thái: 🟡 xong cục bộ có giới hạn; chưa sẵn sàng production.** Chưa push; chưa chạy CI GitHub (**không** khẳng định CI từ xa đã đạt). Frontend **không** bị sửa (vẫn dùng dịch vụ mô phỏng; tích hợp thật là Phase 29). Quyết định: BD-57 (phụ lục rà soát), BD-58…BD-63.

## 1. Phạm vi đã làm

- 11 operation `x-implemented` mới (**tổng 89**): medications 3, dose-events 2, adherence 1, records 5.
- Migration `20261209000000_medications_records_files` (**migration thứ 12**; chỉ-tiến, 7 bảng, không seed): `medications`, `medication_schedules`, `dose_events`, `dose_event_revisions`, `medication_revisions`, `file_objects`, `health_records`.
- Hạ tầng: client S3 (SigV4 tự viết) + MinIO (dev/test), ClamAV `clamd` cục bộ, hàng đợi/worker quét tệp, job sinh liều/`missed`/nhắc/dọn upload bỏ dở.
- Thẻ y tế (Phase 24) trả thuốc đang dùng, cần scope `meds` cho người khác (BD-63).
- Rà soát BD-57 (10 quyết định MVP đã duyệt) và các mục mang sang từ Phase 24 (§6).

**Không làm (đúng phạm vi):** SMS/push thật, điều phối cấp cứu, sửa/xóa hồ sơ, danh mục/đơn thuốc/tương tác thuốc, AI đọc hồ sơ, tích hợp bệnh viện, thay đổi frontend, push, Phase 26.

## 2. Ma trận truy vết yêu cầu → triển khai → bằng chứng

| # | Yêu cầu | Triển khai | Kiểm chứng (test chạy thật) |
|---|---|---|---|
| R1 | Xác minh BD-57 từng điểm với code/test; không tin báo cáo cũ | BD-57 phụ lục (BACKEND_DECISIONS); 4 sai khác đã sửa (#6 #7 #8) hoặc bổ sung test (#2 #4 #5 #10) | `emergency-sos.spec` (31, gồm khối BD-57) |
| R2 | Giữ sửa lỗi timestamp tất định (Phase 24) | Không đụng; thêm test chạy lại trong gate | `emergency-sos.spec`, full run |
| R3 | Thứ tự ưu tiên hàng đợi khẳng định tất định, không retry tùy tiện/nới dung sai | `queue-priority.spec`: test **thứ tự relay chính xác** (relay chạy tay, hàng đợi ghi lại); bài đo thời gian giữ nguyên chỉ là phép đo | `queue-priority.spec` (4) |
| R4 | Ghi nhận không chắc chắn về lỗi OTP nhạy tải; không khẳng định chạy lại nhiều lần = nguyên nhân gốc | §6.2 | — (không có tái hiện) |
| R5 | Thuốc: tạo/liệt kê/sửa/ngừng, lịch hằng ngày, múi giờ VN, đổi lịch giữ lịch sử | `modules/medications`; BD-60 | `medications.spec` (25) + `phase25.spec` |
| R6 | Dose events: sinh idempotent, xác nhận, `missed` do hệ thống, hiệu chỉnh có ghi vết | BD-61; `dose_events_recorded_ck`; `dose_event_revisions` | `medications.spec` |
| R7 | Tuân thủ 14 ngày: công thức công khai, mẫu số 0 ⇒ `null`, tương lai không là "bỏ lỡ" | §3 | số liệu tính tay độc lập (18 uống/3 bỏ qua/5 không xác nhận/1 chờ/1 chưa tới ⇒ 18/23) |
| R8 | Nhắc uống: in-app, một nhắc/lần, không nhắc liều đã xử lý, không tuyên bố đã tới | pipeline thông báo Phase 24, `source_key = dose:<id>:reminder` | `medications.spec` (reminders) |
| R9 | Hồ sơ y tế: danh sách/chi tiết/tạo từ tệp, nguồn `user_upload` + `unverified` | `modules/records`; BD-62 | `records.spec` (38) |
| R10 | Phân quyền bằng `AccessPolicy` + scope `records`/`meds`; chỉ chủ ghi; IDOR ⇒ 404 | AUTHORIZATION_MATRIX; BD-46 | `medications.spec`, `records.spec` (người lạ, thiếu scope, thu hồi, `read_write` vẫn 403 ghi) |
| R11 | Object storage riêng tư, khóa do server sinh, quarantine/clean | BD-58; `infra/storage`; CHECK `file_objects_*_ck` | `files-worker.spec` (5), `records.spec`, `migrations.spec` |
| R12 | Presigned PUT ràng buộc loại/kích thước, hết hạn; hoàn tất kiểm bằng HEAD | `files.service` | `records.spec` (413/415/422/409/hết hạn) |
| R13 | ClamAV fail-closed; EICAR bị chặn; scanner/storage hỏng không bao giờ `clean` | `scan` (AV trước mọi phân tích); retry rồi `failed` | `files-worker.spec`, `phase25-perf.spec` (hành vi khi hỏng) |
| R14 | Presigned GET ngắn hạn, kiểm quyền mỗi lần, `infected`/`failed` ⇒ 410 | BD-59 | `records.spec` (gồm thu hồi: URL mới bị từ chối, URL cũ còn sống ≤ TTL) |
| R15 | Audit/riêng tư: không ghi tên thuốc, liều, tên tệp, URL, nội dung | BD-62 audit | `medications.spec`, `medications.spec`, `records.spec` (kiểm các dòng audit không chứa tên/liều/tên tệp; chưa có test riêng cho nội dung log ứng dụng) |
| R16 | Migration chỉ-tiến; nâng cấp/drift/bất biến/backup-restore/quyền role | migration 12 | `migrations.spec` (9), `db:immutable`, `db:drift`, `db:status` |
| R17 | OpenAPI: mọi op có 2xx kiểm chứng; mã lỗi nằm trong ERROR_CODES; 429 có `Retry-After` | `openapi.yaml` + `request-bodies.ts` (`openapi:sync`) | unit contract (`phase25.spec`, contract suite) |
| R18 | FRONTEND_API_MAPPING màn 66–68, 18–18b; không đổi frontend | mục "Phase 25" | frontend 142/142 (không đổi) |
| R19 | Đo hiệu năng, không cam kết SLA | §5 | `phase25-perf.spec` (3) |
| R20 | Gate chất lượng đầy đủ, không giấu lỗi qua pipeline | §7 | mã thoát từng lệnh |
| R21 | Bộ tài liệu cập nhật | §10 | — |

## 3. Công thức tuân thủ (BD-61)

`rate = taken / (taken + missed)` trên **14 ngày lịch địa phương kết thúc hôm nay** (múi giờ người dùng; `from`/`to` đổi được, tối đa 92 ngày).
- `taken`: đã xác nhận đã uống. `missed` (API hiển thị `unconfirmed`): quá `MEDICATION_MISSED_AFTER_MINUTES` (120, **tham số tạm**) không có xác nhận — **không phải bằng chứng đã không uống**; người dùng sửa được, có ghi vết.
- Loại khỏi mẫu số: `skipped`, `pending` (còn trong cửa sổ), `upcoming` (chưa tới hạn), thuốc không lịch, lần uống ngoài hiệu lực lịch.
- Mẫu số 0 ⇒ `rate: null` (không phải 0%/100%). Phản hồi luôn kèm các thành phần và `formula`. **Không** có ngưỡng "tốt/xấu".

## 4. Luồng tải lên / tải xuống

**Tải lên (3 bước):** (1) `POST …/records/uploads {fileName,mime,size}` → server tạo `file_objects(pending_upload)`, khóa `quarantine/<uuid>`, trả presigned PUT (300 s, ràng buộc `Content-Type` + `Content-Length`). (2) Client `PUT` thẳng tới storage. (3) `POST …/records {fileId,…}` → server HEAD kiểm tồn tại + đúng kích thước ⇒ `pending_scan` (thiếu ⇒ 409 `FILE_NOT_UPLOADED`), tạo hồ sơ `user_upload/unverified`. **Quét bất đồng bộ** (worker): nhận việc nguyên tử → ClamAV → magic bytes ↔ MIME → gỡ EXIF/XMP ảnh → ghi `clean/<uuid>` → DB `clean` (CHECK cưỡng chế) → xóa quarantine. Lỗi ⇒ retry có backoff, quá `FILE_SCAN_MAX_ATTEMPTS` ⇒ `failed`.

**Tải xuống:** `GET /records/{id}/file` → `AccessPolicy` (scope `records`) tính lại → `clean` mới có URL (60 s, attachment); `pending`/`scanning` ⇒ 409 `FILE_NOT_READY`; `infected`/`failed` ⇒ 410 `FILE_BLOCKED`; storage hỏng ⇒ 503.

**Bằng chứng quét:** ClamAV thật trong container (digest ghim, §7); EICAR **toàn tệp** bị phát hiện ⇒ `infected`, không bao giờ tải được; PDF/JPEG/PNG hợp lệ ⇒ `clean`; scanner tắt ⇒ `pending_scan`/retry, không `clean`. **Hạn chế:** EICAR nhúng trong PDF **không** bị ClamAV nhận diện; "clean" nghĩa là không khớp chữ ký đã biết.

## 5. Hiệu năng (đo trên máy dev, dữ liệu tổng hợp; **không phải cam kết dịch vụ**)

Windows + Docker Desktop, một container PostgreSQL/MinIO/ClamAV. `phase25-perf.spec` (3 test, đạt):

| Phép đo | Kết quả (ms) |
|---|---|
| Danh sách thuốc (20 thuốc × 4 liều/ngày, 1.720 dose events) | p50 26,6 / p95 48,5 |
| Liều hôm nay | p50 22,7 / p95 94,2 |
| Tuân thủ 14 ngày | p50 22,3 / p95 36,4 |
| Khởi tạo upload (12 tệp) | p50 30,2 / max 65,5 |
| Quét ClamAV theo kích thước | 20 KB: p50 40; 200 KB: p50 61; 2 MB: p50 284 (max 293) |
| 12 tệp quét tuần tự | 1.500 |
| Danh sách hồ sơ | p50 16,3 / p95 35 |
| Cấp URL tải | p50 18 / max 30,5 |
| 15 khởi tạo upload song song | 142 (tổng) |
| Scanner từ chối kết nối ⇒ `retry` | 12 |
| Storage từ chối kết nối ⇒ lỗi | 1 |

Giới hạn: một người dùng, một máy, không tải đồng thời thực tế, không tệp 15 MiB, không đo clamd dưới tải. Kiểm thử tải thật: Phase 30.

## 6. Mang sang từ Phase 24

1. **BD-57:** đối chiếu 10 quyết định; sai khác đã sửa: cửa sổ đọc sau SOS cấu hình được (`EMERGENCY_READ_WINDOW_HOURS`), hạn lưu giữ cấu hình được và xóa **tắt mặc định** (`PURGE_*_ENABLED=false`). Bảng đầy đủ: BD-57 phụ lục; phụ lục rà soát cũng được thêm vào cuối `PHASE_24_REPORT.md` (báo cáo gốc giữ nguyên).
2. **Lỗi OTP nhạy tải (không chắc chắn):** từng thấy một lần một test OTP thất bại khi máy tải nặng; **chưa tái hiện, chưa xác định nguyên nhân gốc**. Các lần chạy xanh liên tiếp **không** chứng minh đã khắc phục. Không thêm retry/nới dung sai. Giữ làm hạng mục theo dõi.
3. **`migrations.spec` afterAll `DROP DATABASE … FORCE` từng báo permission denied một lần** (thoáng qua, chưa giải thích; DB tạm bị bỏ lại đã xóa tay; chạy lại xanh). Theo dõi.
4. Giới hạn SOS giữ nguyên: không SMS/push thật, `dispatchStatus` hằng `not_supported`, không điều phối cấp cứu.

## 7. Kết quả quality gate (mã thoát thật, không qua pipeline che lỗi)

| Kiểm tra | Kết quả |
|---|---|
| Backend lint / typecheck / build | 0 / 0 / 0 |
| `prisma validate`, `db:status`, `db:immutable`, `db:drift` | 0 / 0 / 0 / 0 (12 migration, không sửa migration cũ) |
| Unit (backend) | **160/160** (7 suite; baseline 130) |
| Integration (backend, `--runInBand`) | **445/445** (23 suite; baseline 367) — gồm `phase25-perf`, nâng cấp/drift/bất biến/backup-restore/quyền role trong `migrations.spec` |
| Frontend lint / typecheck / test | 0 / 0 / **142/142** (không đổi) |
| `npm audit --omit=dev` | 0 lỗ hổng (exit 0) |
| `npm audit` đầy đủ | 20 moderate, chỉ devDependencies (exit 1) — như baseline, **không** `audit fix --force`, không che |
| Docker `runtime` + `migrate` build | 0 / 0 (`puso-backend:p25`, `puso-migrate:p25`) |
| Gitleaks (`backend/src`, `backend/test`, `backend/prisma`, `docs/backend`) | 0 phát hiện (exit 0 mỗi thư mục) |
| Trivy HIGH/CRITICAL **không** `--ignore-unfixed`: backend, migrate | **17 phát hiện / image (7 CVE phân biệt)**, exit 1 — chưa xử lý, chặn production |
| Trivy `--ignore-unfixed`: backend, migrate | 0 / image, exit 0 |
| Trivy minio (digest ghim, cả hai chế độ) | 0 phát hiện, exit 0 |
| Trivy clamav digest cũ (`55e069d5…`) | **7 phát hiện / 3 CVE (busybox, openssl) CÓ bản vá**, exit 1 (cả hai chế độ) |
| Trivy clamav digest mới (`918b668d…`, đã chuyển sang) | 0 phát hiện, exit 0 (cả hai chế độ) |

Sau khi đổi digest ClamAV: `docker compose up -d --force-recreate clamav`, `healthy`; `records.spec` + `files-worker.spec` (43 test, gồm EICAR) chạy lại **đạt**. Trivy chỉ quét lỗ hổng gói trong image (`--scanners vuln`); trạng thái này đúng tại thời điểm quét, CVE mới có thể xuất hiện.

## 8. Rủi ro còn lại, giới hạn và chặn

- **Chặn production:** 17 phát hiện HIGH/CRITICAL OS của image backend/migrate (cùng 7 CVE, chưa có bản vá); CI GitHub chưa chạy (workflow chưa có service MinIO/ClamAV); chưa có staging/hosting (BD-15); chưa chọn nhà cung cấp S3-compatible production (MinIO chỉ dev/test).
- Presigned URL không thu hồi được trong ≤ 60 s (BD-59); phương án proxy chưa chọn.
- ClamAV: chữ ký có thể lỗi thời (chưa giám sát tuổi chữ ký); không quét lại khi chữ ký mới; PDF giữ nguyên nội dung; EICAR nhúng PDF không phát hiện; clamd ~1 GB RAM.
- Không có sửa/xóa hồ sơ, không chính sách lưu giữ y tế (chờ yêu cầu pháp lý, BD-57 #8); job xóa thông báo/vị trí SOS tắt mặc định.
- `missed` chỉ là "không xác nhận"; `MEDICATION_MISSED_AFTER_MINUTES`=120 và `…EARLY_CONFIRM_MINUTES`=60 là tham số tạm chờ xác nhận sản phẩm.
- Chỉ chủ tạo thuốc/hồ sơ; màn 67 và 18b "áp dụng cho thành viên khác" chưa dùng được (BD-11 mở).
- Sinh liều: job 10 phút; **worker ngừng > 14 ngày làm mất các lần uống chưa sinh** (backfill tối đa 14 ngày).
- Chưa có cảnh báo vận hành khi hàng đợi chậm.

### Mục chuyển giao
> **Cập nhật Phase 30:** mất liều khi worker ngừng > 14 ngày và chi phí quét toàn cục — **đã xử lý (BD-86)**; lỗi OTP chập chờn — **nguyên nhân xác định (BD-88)**; clamd RAM/đồng thời, 15 MiB, hạn mức dung lượng — **còn lại** (`PHASE_30_REPORT.md` §6).
- **Phase 30 (hiệu năng/bảo mật):** chi phí job sinh liều/`missed` toàn cục khi nhiều người dùng; mất liều khi worker ngừng > 14 ngày; theo dõi lỗi OTP nhạy tải (không chắc chắn); clamd RAM/đồng thời; tải 15 MiB; hạn mức dung lượng/người; pentest tải lên; teardown `migrations.spec`.
- **Phase 31 (vận hành):** cảnh báo/ngưỡng cho tuổi job hàng đợi (quét tệp, thông báo, khẩn cấp); giám sát tuổi chữ ký ClamAV, dung lượng bucket, hàng quét kẹt; sao lưu/khôi phục DB + bucket cùng nhau, PITR thật; SSE/versioning/lifecycle bucket; quyết định hạn lưu giữ y tế.

## 9. Yêu cầu hoãn có chủ đích

Sửa/xóa hồ sơ và gỡ tệp; lịch theo thứ/khoảng ngày/khi cần; ghi thuốc/hồ sơ thay người thân; tải xuống qua proxy; quét lại định kỳ; thông báo nhắc qua push/SMS; đơn thuốc xác minh từ nhà cung cấp (`verified_prescription`/`verified_record` không có đường ghi).

## 10. Tài liệu đã cập nhật

`PHASE_25_REPORT.md` (mới), `PHASE_24_REPORT.md` (phụ lục rà soát), `PHASE_REGISTRY.md`, `BACKEND_IMPLEMENTATION_PLAN.md`, `BACKEND_PROGRESS.md`, `BACKEND_DECISIONS.md` (BD-57 phụ lục, BD-58…63), `DATABASE_DESIGN.md`, `ERD.md`, `BACKEND_MODULE_DESIGN.md`, `API_DESIGN.md`, `openapi.yaml`, `AUTHORIZATION_MATRIX.md`, `FRONTEND_API_MAPPING.md`, `SECURITY_ARCHITECTURE.md`, `THREAT_MODEL.md`, `DEPLOYMENT_ARCHITECTURE.md`, `CHANGELOG.md`, `README.md`.

## 11. Phạm vi chính xác của Phase 26 (chưa bắt đầu)

Theo `BACKEND_IMPLEMENTATION_PLAN.md`: **Directory, Appointments, Reports, Programs** — `care-directory`, `appointments`, `reports`, `programs`; provider data requests (dữ liệu do PUSO nhập ở MVP). Phụ thuộc: 21, 25. Công việc: danh bạ seed **đã được duyệt nguồn**; availability (`source=none` khi không có đối tác); đặt lịch pending + chống trùng; follow-up; báo cáo cá nhân/gia đình + snapshot + share link; programs/goals. Tests: đặt song song cùng slot (một thắng, một `SLOT_TAKEN`); báo cáo không chứa scope bị thu hồi; share hết hạn 410; tiến độ chương trình. Tiêu chí: màn 14–17b, 18c, 69, 70, 72–75 chạy với API. Chặn một phần: nguồn danh bạ đã duyệt, nội dung chương trình được duyệt lâm sàng. **Dừng và chờ rà soát tường minh trước khi bắt đầu.**
