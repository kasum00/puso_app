# PHASE 22 REPORT — Health Data Core

**Ngày:** 2026-12-06 • **Nền:** HEAD `34ec67c` (Phase 21) • **Frontend:** giữ nguyên RC `ee7f3eb` (không sửa) • **Trạng thái:** 🟡 xong cục bộ; CI GitHub **chưa chạy** (chưa push, không tuyên bố CI đã qua).

Mọi số liệu là kết quả chạy thật trên máy dev (PostgreSQL 16 + Redis trong Docker Compose; Intel i7-14700HX, 24 GB RAM, Windows 11, Docker Desktop). Dữ liệu hoàn toàn tổng hợp. **Không** có kết nối thiết bị thật, **không** có ngưỡng lâm sàng, **không** có tuyên bố production/scale.

## 1. Tóm tắt điều hành

* Triển khai `health-data`: số đo partition theo tháng, nhập tay (tạo/đọc/sửa/xóa mềm/lịch sử), **giao diện** ingest lô, rollup giờ/ngày, latest, series, baseline; 8 operation mới `x-implemented` (tổng **57**), mỗi operation có trao đổi 2xx và negative được kiểm chứng hợp đồng.
* **Ingest lô không phải kết nối thiết bị.** Chưa có `devices` nên không ai chứng minh sở hữu thiết bị; endpoint mặc định `403 DEVICE_NOT_ASSIGNED`, chỉ chạy ở chế độ fixture bị cấm ở staging/production (BD-45).
* Baseline mặc định `not_available`: số ngày tối thiểu là tham số lâm sàng chưa được duyệt (BD-48). Không có ngưỡng "bình thường".
* Đóng 10 mục mang sang từ Phase 21 (§3), gồm một thay đổi hành vi có chủ đích: `read_write` **không** cho phép ghi bất kỳ dữ liệu nào (BD-46).
* 1 migration tiến mới `20261207000000_health_data`; không sửa migration đã commit.
* **Chưa sẵn sàng production.** Chặn còn nguyên: 17 phát hiện HIGH/CRITICAL OS của image, văn bản đồng thuận pháp lý, quy trình xóa tài khoản, chính sách lưu giữ dữ liệu sức khỏe, thiết bị thật (Phase 23), CI từ xa, nhà cung cấp SMS/email.

## 2. Ma trận truy vết yêu cầu → triển khai

| # | Yêu cầu | Triển khai | Bằng chứng |
|---|---|---|---|
| Scope | partition, nhập tay, ingest lô, rollup, latest/series/baselines | migration + `modules/health-data` | các suite dưới đây |
| Chấp nhận | màn 04–06e, 71 nhận dữ liệu qua hợp đồng đã kiểm chứng | `FRONTEND_API_MAPPING.md` §3.4 | cổng phủ hợp đồng; frontend **chưa** nối (Phase 29) |
| Từ vựng chỉ số | vô hướng / BP / khoảng / cộng dồn / hồ sơ / dẫn xuất / lâm sàng; không giả định mọi chỉ số nhập tay | `HEALTH_DATA_ARCHITECTURE` §11.1; `metric_definitions` | test "mọi chỉ số nhập tay", "device-only bị từ chối" |
| Lưu trữ partition | khóa/biên, PK/FK/unique, index, định tuyến, pruning, partition tương lai, dữ liệu lịch sử, DEFAULT, quyền, backup/restore | BD-44, `DATABASE_DESIGN` Phase 22 | `migrations.spec` (nâng cấp 21→22, restore), `health-perf` (EXPLAIN), `health-measurements` (lịch sử/DEFAULT) |
| Nhập tay | CRUD + lịch sử, chủ thể từ principal, self-reported, không đụng dữ liệu thiết bị | `measurements.service.ts` | `health-measurements`, `health-access` |
| Ingest lô | kích thước, nguồn, validate, nguyên tử/từng phần, idempotency, trùng, thử lại, sai thứ tự/muộn, đồng thời, xung đột, lỗi giao dịch | `ingest.service.ts`, BD-45 | `health-measurements` (batch ingestion) |
| Provenance/chất lượng | do kênh quyết định; ảnh hưởng latest/series/rollup/baseline | `HEALTH_DATA_ARCHITECTURE` §11.3 | test provenance + rollup poor |
| Validate/đơn vị/thời gian/idempotency | NaN/∞, đơn vị, BP, glucose, HRV, UTC, DST, tương lai, trùng theo ràng buộc DB | `validation.ts`, CHECK DB | unit 25 test, `health-reads` (DST), migration CHECK |
| Latest/series/rollup/baseline | thứ tự xác định, không bịa, không nội suy, không trộn đơn vị/biến thể, so với tính độc lập | `reads.service.ts`, `rollup.ts` | `health-reads` (22), `health-perf` (rollup == tổng hợp độc lập) |
| AccessPolicy | RESOURCES, quan hệ+grant+đồng thuận+trạng thái+hạn, vitals ≠ records, không provider, không JWT, không cache | `scopes.ts`, `policy.ts` | `health-access` (20) + unit invariants |
| Audit | chỉ-thêm, không giá trị, từ chối bền vững, khuếch đại bị chặn, `/me/access-log` | `AuditService`, `policy.auditRead` | `health-access` (audit) |
| FamilyMember.status/device | không bịa bộ phân loại | giữ `null` | `access-grants.spec` (Phase 21) |
| Phủ frontend | ánh xạ màn → operation + trạng thái | `FRONTEND_API_MAPPING.md` §3.4 | tài liệu + hợp đồng; ghi chênh năm sinh |
| DB/API | migration tiến, trống/nâng cấp/bất biến/drift/index SQL/quyền/backup; OpenAPI + zod, RFC 9457 | `20261207000000_health_data`, `openapi:sync` | `migrations.spec` (7), cổng hợp đồng |
| Ma trận kiểm thử + hiệu năng | §8, §11 | 4 suite mới + unit | số đo thật |

## 3. Mục mang sang từ Phase 21 (10 mục)

| # | Mục | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | `AccessPolicy` mặc định DENY | Giữ nguyên; tài nguyên/hành động lạ bị từ chối | `access.spec`, `access-grants` ("unknown actions/resources are denied") |
| 2 | Thu hồi quyền/rút đồng thuận có hiệu lực | Đã kiểm thử trên dữ liệu sức khỏe, kể cả sau `FLUSHALL` Redis | `health-access` |
| 3 | Quan hệ không grant không truy cập được | 403 `PERMISSION_DENIED{memberId,scope}` trên cả 4 đường đọc | `health-access` |
| 4 | `suspended` / `deletion_pending` | Người đọc → 401; chủ thể → 404 | `health-access` |
| 5 | Index từng phần do SQL quản lý còn tồn tại và được bảo vệ | **Mới:** test migration liệt kê đủ 13 index từng phần (Phase 19–22) sau khi áp mọi migration lên DB trống (Prisma/`migrate diff` không thấy chúng) | `migrations.spec` |
| 6 | Audit từ chối bền vững khi giao dịch rollback | Audit từ chối **đã** ghi ngoài giao dịch gọi; không cần đổi ranh giới giao dịch; thêm test chạy `authorize` trong giao dịch rồi ném lỗi → bản ghi còn | `health-access` |
| 7 | Test HTTP chấp nhận lời mời với số chưa xác thực | Thêm. Lưu ý: schema ràng buộc tài khoản `active` ⇒ số đã xác thực, nên "chưa xác thực" = tài khoản `pending_verification`; token cũ không chấp nhận được (401, không tạo quan hệ). Đường kiểm tra `phoneVerifiedAt` trong `family.service.ts` là phòng thủ chiều sâu, chỉ chạm được qua logic đơn vị | `health-access` (carry-over 7) |
| 8 | `read_write` không cho phép ghi thật | **Thay đổi hành vi (BD-46):** `RESOURCES[*].granteeWrite=false`; `policy.decide` từ chối `write` của người không phải chủ trước khi xét mức grant. Test Phase 21 cũ khẳng định "write allow với read_write" được cập nhật thành `deny` | `health-access`, `access-grants`, unit |
| 9 | Grant `provider` không mở dữ liệu | Chèn trực tiếp một grant `provider` → 403 cho người dùng, 404 cho người lạ; `effectiveAccess` bỏ qua `grantee_type='provider'` | `health-access` |
| 10 | Sổ đăng ký lỗ hổng 7 vs 8 CVE | Quét lại image `puso-backend:p21` và `puso-migrate:p21` bằng Trivy (`aquasec/trivy:latest`, JSON): mỗi image **17 phát hiện / 7 CVE phân biệt** (CVE-2023-45853, CVE-2025-69720, CVE-2026-16742, CVE-2026-41992, CVE-2026-53613, CVE-2026-54369, CVE-2026-9538); `--ignore-unfixed` → 0. Bảng 7 dòng đúng, câu "8 CVE" sai → đã sửa `PHASE_21_REPORT.md` §9. JSON gốc của lần quét Phase 21 đã bị xóa khi dọn dẹp, nên đây là quét lại cùng image (cùng digest nội dung), không phải đọc lại tệp cũ | quét ngày 2026-12-06 |

### Phân loại yêu cầu Phase 21 chưa hoàn thành (không đánh dấu "đã làm")

| Hạng mục | Phân loại | Phase đích | Ghi chú |
|---|---|---|---|
| `care-tasks`/nudge | Hoãn, cần quyết định BD-11 (phạm vi ghi) | 24+ (sau BD-11) | Phase 22 chủ động chặn mọi ghi của người được cấp quyền |
| `GET /me/provider-connections`, `GET /resources/{kind}/{id}/owner` | Hoãn | 26 (provider) / 29 (owner nếu còn cần) | Không giả lập |
| `FamilyMember.status` | Không có bộ phân loại được duyệt | Chưa xác định (cần quyết định sản phẩm/lâm sàng) | Giữ `null`, không bịa |
| `FamilyMember.device` | Cần `devices` | 23 | `null` |
| Thao tác ghi dùng `read_write` | Chặn có chủ đích (BD-46) | Sau BD-11 | |
| Người dùng/đọc của cơ sở y tế, tạo yêu cầu dữ liệu | Ngoài phạm vi | 26+ | grant `provider` lưu nhưng không đánh giá (có test) |
| Số điện thoại bị tái cấp trong hạn lời mời | Rủi ro còn lại (BD-38) | 31 / quyết định pháp lý | |
| Xóa người dùng có `consent_records` bị chặn | Chờ quy trình xóa | 31 (câu hỏi mở 10) | Không mở rộng ở Phase 22; test hiệu năng chỉ xóa dữ liệu sức khỏe |
| Chênh năm sinh/ngày sinh | Chưa giải quyết | 29 (quyết định sản phẩm) | Không bịa ngày sinh |
| 17 phát hiện HIGH/CRITICAL OS | Chặn production | 31 | Không triệt tiêu |

## 4. Schema và migration

`20261207000000_health_data` (tiến duy nhất; đã áp lên DB dev và `puso_test`): chi tiết ở `DATABASE_DESIGN.md` mục Phase 22. Điểm chính: `health_measurements` partition `RANGE(measured_at)` theo tháng + `DEFAULT`; `measurement_keys` (idempotency toàn cục); `measurement_revisions`; `ingestion_batches`; `measurement_rollups_hourly|daily`; hàm `ensure_health_partitions`, `health_default_partition_rows`; role app **không** có DELETE/TRUNCATE trên bảng số đo.

Kiểm chứng: DB trống → mọi migration áp, status sạch, không drift, danh sách index từng phần đủ; nâng cấp từ DB Phase 21 có dữ liệu → dữ liệu cũ nguyên vẹn, bảng mới rỗng, định tuyến partition, CHECK, quyền; `pg_dump -Fc` → `pg_restore` vào DB trống → dữ liệu partition, partition DEFAULT, đăng ký khóa, rollup, index và quyền giống nhau; `db:immutable` (migration đã commit không đổi) và `db:drift` xanh.

## 5. Kiến trúc partition

* Khóa partition `measured_at` (thời điểm đo, UTC). PK `(id, measured_at)`, `UNIQUE (public_id, measured_at)`; mọi unique của bảng partition buộc chứa khóa partition ⇒ idempotency toàn cục nằm ở `measurement_keys` (BD-44).
* Pre-create tháng −3…+3; job hằng ngày 02:10 (Asia/Ho_Chi_Minh) gọi `ensure_health_partitions` đến +3 tháng và **ghi cảnh báo** nếu partition DEFAULT có dòng. Tháng chưa có partition ⇒ dòng vào DEFAULT (không mất, không lỗi); tạo partition sau đó chuyển dòng ra (đã kiểm thử, kể cả tháng năm 2003).
* Hàm biên: từ 2000-01 đến hiện tại + 24 tháng (chặn tạo partition vô hạn).
* Sửa `measured_at` sang tháng khác: PostgreSQL di chuyển dòng (đã kiểm thử).
* Pruning (EXPLAIN ANALYZE): truy vấn có cận trên-dưới 1 ngày chỉ chạm **1/11** partition; truy vấn mở cận trên chạm partition hiện tại + các partition tương lai rỗng + DEFAULT.
* Không TimescaleDB; không thời hạn lưu giữ, không job xóa/detach.

## 6. Chỉ số, đơn vị, thời gian

Từ vựng và quy tắc: `HEALTH_DATA_ARCHITECTURE.md` §11; BD-49. Tóm tắt: 12 chỉ số; mỗi chỉ số **một** đơn vị (đơn vị lạ → 422, không quy đổi; glucose luôn mmol/L, HRV bắt buộc `method`); nhập tay chỉ 7 chỉ số; giới hạn kỹ thuật là giới hạn vật lý (giá trị "lạ nhưng đo được" vẫn lưu); thời gian UTC + offset bắt buộc, tương lai ≤ +5 phút, lùi ≤ 90 ngày (nhập tay)/30 ngày (ingest); bucket ngày theo múi giờ người dùng (DST đã kiểm thử).

## 7. Nhập tay, ingest, ngữ nghĩa sửa/xóa

* **Nhập tay:** chủ thể = người gọi (path `me` hoặc chính id mình; id người khác → 403/404); `source='manual'`, `verification='unverified'`, `quality='fair'`, `createdBy`=người gọi — không client nào đặt được. `Idempotency-Key` bắt buộc; cùng khóa+cùng nội dung → cùng kết quả, khác nội dung → 422 `IDEMPOTENCY_KEY_REUSED`. BP kèm `pulse` ⇒ hai dòng cùng `readingGroupId`, sửa/xóa cùng nhau. Sửa: chỉ dòng `manual` của mình, lưu bản cũ vào `measurement_revisions`; xóa: mềm; dòng thiết bị/dòng nhịp tim đi kèm → 409 `NOT_EDITABLE`; endpoint thủ công **không** sửa/xóa được dữ liệu thiết bị hay lâm sàng.
* **Ingest lô:** xem BD-45. Kiểm thử: ≤ 500 bản ghi (501 → 413), chấp nhận từng bản ghi (sai → `rejected[{clientRecordId, code}]` không lộ giá trị), nguyên tử (lỗi sau khi ghi → rollback toàn bộ, retry thành công), cùng `batchId`+cùng nội dung → phát lại kết quả, khác nội dung → 422; trùng trong lô và giữa lô; xung đột khóa bản ghi → `IDEMPOTENCY_CONFLICT` (giữ bản gốc); cùng giá trị khác khóa → lưu cả hai; dữ liệu muộn/sai thứ tự; đồng thời (cùng lô ×N, nhiều lô song song); không thể nhắm chủ thể khác; không endpoint không xác thực; không đường tắt production (fixture bị `env.ts` chặn ở staging/production, có test).

## 8. Latest, series, rollup, baseline

* **Latest:** mỗi (metric, biến thể) lấy dòng có `measured_at` lớn nhất (hòa → `id` lớn nhất), bỏ dòng đã xóa; sửa/xóa rơi về dòng trước; metric không có dữ liệu **không có phần tử** (không bịa/0); `stale` theo `stale_after_hours`; không trộn biến thể.
* **Series:** `resolution=raw|hour|day|auto`; giới hạn raw ≤ 2 ngày/2.000 điểm, giờ ≤ 31 ngày, ngày ≤ 400 ngày (422 `RANGE_TOO_LARGE`); sắp xếp tăng dần theo thời gian đo; bucket trống `count=0` + thống kê `null` + `coverage`; không nội suy; ủy quyền **trước** truy vấn; giấc ngủ chỉ ngày; biến thể mơ hồ → 422.
* **Rollup:** thuật toán ở BD-47 (tính lại từ số đo thô). **Xác minh độc lập:** (a) test so từng bucket ngày (đếm/min/max/avg/sum) với giá trị tính bằng JavaScript từ dữ liệu đầu vào; (b) test hiệu năng so rollup 60 ngày × 1 phút (≈ 86 nghìn dòng) với một truy vấn tổng hợp viết khác và tổng `sample_count` = số dòng thô; chạy lại không đổi; (c) 4 rebuild đồng thời + 1 lần nữa → 1 dòng/ngày, không đếm đôi; (d) sửa/xóa/dữ liệu muộn/poor-quality/DST/giấc ngủ.
* **Baseline:** BD-48. Kiểm thử `not_available` (tham số chưa đặt), `insufficient_data`, `sufficient` (trung vị, loại `poor`/`unknown`), tập metric được hỗ trợ.

## 9. Ủy quyền, provenance, audit

Xem `AUTHORIZATION_MATRIX.md` mục Phase 22. Đã kiểm thử: chủ dữ liệu, quan hệ không grant (403), người lạ (404), scope sai (vitals ≠ records, hai chiều), grant hết hạn/chưa hiệu lực/đã thu hồi, thu hồi ngay + Redis mất, rút đồng thuận, `suspended`/`deletion_pending`, grant `provider`, `read_write` không ghi được (không có dòng nào đổi), người lạ không ghi, ingest không có tham số chủ thể, audit không chứa giá trị, từ chối được audit 1/5 phút, audit từ chối bền vững qua rollback, `/me/access-log`. **Thu hồi giữa chừng truy vấn:** quyết định một lần đầu request; request đang chạy hoàn tất (mili-giây) — ghi trong AUTHORIZATION_MATRIX.

## 10. Ánh xạ màn hình 04–06e và 71

`FRONTEND_API_MAPPING.md` §3.4 liệt kê từng màn → operation, ánh xạ tên/dạng dữ liệu (camelCase ↔ snake_case, `Range` ↔ `from/to`, thời gian cục bộ không offset ↔ RFC 3339) và các trạng thái tải/trống/thiếu/cũ/chưa đủ dữ liệu/bị từ chối/validation. Frontend **không** sửa và **chưa** nối API. Chênh năm sinh ↔ ngày sinh đầy đủ: ghi nhận, chưa giải quyết, không bịa ngày sinh.

## 11. Kết quả kiểm thử (chạy thật)

| Bước | Lệnh | Kết quả (exit thật) |
|---|---|---|
| Lint backend | `npm run lint` | 0 |
| Typecheck | `npm run typecheck` | 0 |
| Unit | `npm test` | 0 — 5 suite, 110 test |
| Integration | `npm run test:int` (`--runInBand`) | 0 — 15 suite, 295 test (lần chạy đầu exit 1 do danh sách index từng phần trong test liệt kê nhầm 3 tên không phải partial; đã sửa test, chạy lại toàn bộ đạt) |
| Build | `npm run build` | 0 |
| Prisma validate | `prisma validate` | 0 |
| Migrate status | `npm run db:status` | 0 — 10 migration, DB cập nhật |
| Bất biến migration | `npm run db:immutable` | 0 — 9 migration đã commit không đổi |
| Drift | `npm run db:drift` | 0 — không lệch |
| `npm audit --omit=dev` | | 0 — 0 lỗ hổng |
| `npm audit` (đầy đủ) | | **1** — 20 mức moderate, toàn bộ ở devDependencies (glob/minimatch qua jest); chỉ có thể sửa bằng `--force` (nâng jest, breaking) — **không** chạy |
| Frontend lint / tsc / test | | 0 / 0 / 0 — 142 test |
| Docker `runtime` (`puso-backend:p22`) | `docker build --target runtime` | 0 |
| Docker `migrate` (`puso-migrate:p22`) | `docker build --target migrate` | 0 |
| Gitleaks (git, 12 commit) | `gitleaks git` | 0 — không rò rỉ |
| Gitleaks (dir: backend/src, backend/test, backend/prisma, docs) | `gitleaks dir` mỗi thư mục | 0 / 0 / 0 / 0 |
| Trivy (HIGH,CRITICAL) cả hai image | không `--ignore-unfixed` | 17 phát hiện / **7 CVE phân biệt** mỗi image, giống Phase 21 (CVE-2026-53613, -41992, -54369, -16742, CVE-2025-69720, CVE-2026-9538, CVE-2023-45853) |
| Trivy `--ignore-unfixed` cả hai image | | **0** phát hiện |

Trivy chạy với CSDL lỗ hổng tại thời điểm quét; 7 CVE là gói nền của image (không có bản vá), cần theo dõi khi chọn base image cho production. CI từ xa **chưa** chạy (chưa push).

**Bộ test mới:** `health-measurements` 30, `health-reads` 22, `health-access` 20, `health-perf` 6, unit `health-data` 25, `migrations` +1 (kịch bản nâng cấp 21→22) + kiểm tra index từng phần. Hai flake **có sẵn** được sửa nguyên nhân gốc (không nới dung sai): `access-flow` "substituting another member's id" so khớp chuỗi `172` trên `requestId`/`instance` ngẫu nhiên (xác suất xuất hiện hex "172"); test mới `health-measurements` mắc lỗi tương tự với mili-giây trong timestamp → đổi sang kiểm tra cấu trúc khóa payload. Một lần `identity.spec` ("partial unique index…") từng thất bại "no OTP sent" khi chạy cả bộ và đạt khi chạy riêng/chạy lại; chưa tái hiện — ghi nhận là flake thời gian của hàng đợi SMS, chưa điều tra sâu.

## 12. Hiệu năng (dữ liệu tổng hợp, một máy, một process, DB nóng)

Bộ dữ liệu: **707.524** dòng số đo (1 người "nặng": nhịp tim mỗi phút + SpO₂ mỗi 10 phút + huyết áp 3 lần/ngày × 60 ngày = 95.220 dòng; 300 người nền × 14 ngày × 1 mẫu/10 phút), 11 partition.

| Phép đo | Kết quả |
|---|---|
| Rebuild rollup nhịp tim 60 ngày (86.400 dòng) | ≈ 0,46 s |
| Số truy vấn SQL | latest **7** (người nặng = người rỗng), series ngày **5**, baseline **5** (hằng số, không N+1) |
| EXPLAIN ANALYZE | 1 ngày: **1/11** partition, 0,4–2 ms; latest: Index Scan (`…latest_idx`) 0,08–0,18 ms, không Seq Scan; raw 2 ngày: Index Scan, "Subplans Removed" (partition cũ bị cắt) |
| Độ trễ HTTP (30 lần, chủ dữ liệu) | latest p50 71 / p95 79–87 ms • series giờ 7 ngày 13 / 15 ms • series ngày 60 ngày 12 / 13 ms • series raw 2 ngày 14 / 15–22 ms • baselines 67 / 70–79 ms • danh sách 13 / 16 ms |
| 50 request latest song song | 0,36 s tổng, tất cả 200 |
| Ingest 500 bản ghi/lô | tuần tự p50 ≈ 131–161 ms/lô (≈ 3.200–3.700 bản ghi/s); 4 lô song song ≈ 5.000–7.400 bản ghi/s; phát lại lô đã lưu ≈ 20–95 ms |

**Nhận xét:** `latest` (≈ 70 ms) và `baselines` (≈ 67 ms) chậm hơn series vì baseline được tính lúc đọc bằng trung vị trên ≤ 28 ngày số đo thô (BD-48) và `latest` gọi baseline cho từng chỉ số. Đủ cho quy mô thử nghiệm; cần baseline dựa trên rollup hoặc lưu sẵn trước khi tải thật (Phase 30).
**Giới hạn:** ≈ 0,7 triệu dòng, không phải 50 triệu như mục tiêu kế hoạch ("p95 series 90 ngày < 200 ms trên 50 triệu dòng") — **mục tiêu đó chưa được kiểm chứng**; không đo mạng, không đo nhiều process/instance, không đo tải kéo dài. **Không** là tuyên bố scale. Không thêm cache hay hạ tầng.

## 13. Phát hiện bảo mật và rủi ro còn lại

* Không phát hiện lỗ hổng ủy quyền trong test ma trận. Điểm thiết kế đáng lưu ý: chế độ fixture là nơi duy nhất cho phép nhập "dữ liệu thiết bị"; nó bị cấm khởi động ở staging/production nhưng **bật được ở môi trường dev/test** — người vận hành không được bật ở môi trường chứa dữ liệu thật (đã ghi trong BD-45).
* Dữ liệu sức khỏe lưu **không** mã hóa mức cột (chỉ mã hóa mức đĩa/hạ tầng nếu có); chưa có chính sách lưu giữ/xóa; xóa tài khoản chưa xóa số đo (FK chặn bởi `consent_records`).
* `latest`/`baselines` tốn kém ở quy mô lớn (§12).
* Audit rate-limit từ chối là theo (actor, subject, scope): dò nhiều tài nguyên cùng scope chỉ để lại 1 bản ghi/5 phút (giảm khuếch đại, đổi lại giảm chi tiết).

## 14. Sai khác, giới hạn, chặn ngoài

**Sai khác so với thiết kế:** `HEALTH_DATA_ARCHITECTURE.md` §11.2 (idempotency toàn cục thay vì unique theo partition; ingest `200` thay vì `202`; series `from/to/resolution`; không bảng `personal_baselines`; không rollup tuần/tháng; không `deviceClockOffsetMs`).
**Chưa làm (không giả lập):** ingest từ thiết bị thật, `devices`, assignment, `DEVICE_NOT_ASSIGNED_AT_TIME` (Phase 23); `HEALTH_BASELINE_MIN_DAYS` (clinical owner); ngưỡng `stale_after_hours` được duyệt; rollup tuần/tháng; chính sách lưu giữ; mã hóa mức cột; kiểm thử 50 triệu dòng; nối frontend (Phase 29).
**Chặn production còn nguyên:** 17 phát hiện HIGH/CRITICAL OS Debian (7 CVE; `PHASE_21_REPORT` §9); văn bản đồng thuận pháp lý; quy trình xóa tài khoản và lưu giữ; thiết bị thật; CI GitHub chưa chạy; nhà cung cấp SMS/email; quyết định BD-11.

## 15. Phạm vi Phase 23 (nguyên văn từ PHASE_REGISTRY)

> ### Phase 23 — Devices & Ingestion thật
> - **Phạm vi:** `devices`, pairing, assignment, status, firmware. **Chặn:** tài liệu phần cứng (DEVICE_INTEGRATION §12), BD-14.

Phase 23 **chưa bắt đầu** và không được tự khởi động. Giao diện tái sử dụng: `IngestService` (thay kiểm tra fixture bằng assignment hiệu lực tại `measuredAt`), `measurement_keys` (khóa `deviceId:clientRecordId`), cột `device_id` (thêm FK tới `devices`), `RollupWriter`.

## 16. Dọn dẹp

Chỉ xóa tệp tạm do phase này tạo (`.scratch_*.log`, `.scratch_gate*`, `.scratch_trivy*` ở gốc repo/backend, chưa theo dõi bởi git). Dữ liệu hiệu năng tổng hợp được xóa bởi chính test. Không đụng báo cáo audit cũ.
