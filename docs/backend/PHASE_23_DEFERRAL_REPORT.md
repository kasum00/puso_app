# PHASE 23 — BÁO CÁO HOÃN (HARDWARE UNAVAILABLE)

> Mốc: `a763c9c` (Phase 22). Báo cáo này chỉ là tài liệu: **không** sửa mã ứng dụng, **không** migration, **không** push/triển khai, **không** bắt đầu Phase 24. Quyết định gốc: BD-50 (`BACKEND_DECISIONS.md`).

## 1. Quyết định và trạng thái

| Mục | Nội dung |
|---|---|
| Quyết định | Chủ dự án hoãn **toàn bộ** Phase 23. Không có Phase 23A/23B trong sổ đăng ký; không chia nhỏ phase. |
| Lý do | Chưa có PUSO Watch vật lý, tài liệu phần cứng chính thức (DEVICE_INTEGRATION §12), SDK của nhà sản xuất. |
| Trạng thái | ⏸ HOÃN — HARDWARE UNAVAILABLE (`PHASE_REGISTRY.md` §1, §2). Tiêu chí chấp nhận gốc ("thiết bị thật hoặc trình mô phỏng do nhà sản xuất cung cấp đồng bộ end-to-end") **chưa đạt**. |
| BD-14 (Web Bluetooth hay native) | **Vẫn MỞ** cho tới khi có tài liệu phần cứng. |
| Đánh số | Không đánh số lại; Phase 24–31 giữ nguyên. |
| Điều kiện mở lại | Có tài liệu phần cứng §12 hoặc trình mô phỏng/SDK của nhà sản xuất, **và** quyết định BD-14. Thiết kế đã duyệt (DEVICE_INTEGRATION, DATABASE_DESIGN §3.6, API_DESIGN) vẫn là nguồn chuẩn khi mở lại. |

### Được giữ nguyên (đã kiểm chứng bằng `git status`, DB và script)
- Toàn bộ Phase 22: nhập tay, ingest lô chế độ fixture, rollup, latest/series/baseline, `AccessPolicy`.
- Khóa production: `HEALTH_INGEST_FIXTURE_MODE` bị kiểm tra môi trường từ chối ở staging/production; mặc định `POST /ingest/batches` → `403 DEVICE_NOT_ASSIGNED`; không bảng `devices`, không có đường nào tạo "danh tính thiết bị đáng tin".
- Không giao thức, trình mô phỏng, adapter hay thiết kế đoán trước nào được thêm.

### Hành động khôi phục ngoại lệ (chỉ môi trường dev)
Việc gỡ migration thử khỏi DB dev là **hành động khôi phục ngoại lệ, chỉ ở môi trường phát triển**, áp dụng cho một migration **chưa commit, chưa từng có trong lịch sử git** và các bảng còn rỗng. Nó **không** tạo tiền lệ: không được sửa tay lịch sử migration (`_prisma_migrations`) hay checksum của migration đã commit; migration đã commit chỉ được sửa bằng migration mới, tiến lên (MIGRATION_POLICY). Đã kiểm lại sau đó: tập bảng và extension của `puso` giống hệt `puso_test` (chỉ `pgcrypto`, `plpgsql`; `btree_gist` không còn), dữ liệu có sẵn (2 người dùng) còn nguyên.

### Một điều cần nói rõ
Trước khi nhận quyết định hoãn, tôi đã bắt đầu một bản nháp "độc lập phần cứng" (migration `20261208000000_devices` + module `devices`, **chưa commit**). Khi nhận quyết định hoãn tôi đã **hủy toàn bộ**: xóa file, `git checkout` các file đã sửa, và gỡ migration thử khỏi DB dev `puso` (5 bảng rỗng + dòng `_prisma_migrations` + extension `btree_gist`, trong một transaction). Kết quả kiểm lại: `db:status` "up to date" (10 migration), `db:drift` không lệch, `db:immutable` 10 migration không đổi, cây làm việc chỉ còn tệp không theo dõi `PUSO_PHASE_22_REVIEW.zip` và các thay đổi tài liệu của lần này. DB test `puso_test` chưa từng nhận migration đó.

## 2. Phụ thuộc của Phase 24–31 vào Phase 23

Đối chiếu từng phase trong `BACKEND_IMPLEMENTATION_PLAN.md` (trích nguyên văn "Phụ thuộc").

| Phase | Phụ thuộc đã duyệt | Phụ thuộc thực vào 23 | Có thể làm độc lập? | Tính năng phải hoãn |
|---|---|---|---|---|
| **24** Alerts, Notifications, Emergency | 22 (23 cho cảnh báo kỹ thuật thiết bị) | Chỉ cảnh báo kỹ thuật của thiết bị | **Có**, phần còn lại | Cảnh báo kỹ thuật thiết bị: pin thấp, không đồng bộ > 24 h, không đeo, lỗi cảm biến (DEVICE_INTEGRATION §8). Vì kế hoạch ghi "MVP chỉ rule kỹ thuật" mà rule kỹ thuật duy nhất đã thiết kế là của thiết bị, sổ `alert_rules` sẽ **không có rule `approved` nào chạy** → không phát cảnh báo tự động (đúng thiết kế đã nêu ở mục Rủi ro). Vẫn làm được: khung/registry/máy trạng thái/dedup, notifications in-app, SOS, liên hệ khẩn cấp, thẻ y tế, thông báo bảo mật (M-4 tái sử dụng refresh token). |
| **25** Medications, Records, Files | 21 | Không | **Có** | — |
| **26** Directory, Appointments, Reports, Programs | 21, 25 | Không | **Có** | Báo cáo/chương trình không có trường dữ liệu thiết bị (chỉ số đo nhập tay và fixture). Hoãn do lý do khác: nguồn danh bạ và nội dung chương trình cần duyệt (không liên quan 23). |
| **27** AI Assistant & Insights | 22 + LLM + pháp lý | Không trực tiếp | **Có** (bị chặn bởi LLM/pháp lý, không phải 23) | Insight dựa trên "độ tươi/đồng bộ thiết bị" không có nguồn; dữ liệu đầu vào chỉ là số đo hiện có. |
| **28** Risk Integration (khung) | 22 + mô hình thẩm định | Không trực tiếp | **Có** (khung `not_available`) | Với dữ liệu chỉ nhập tay/fixture, `insufficient_data` sẽ phổ biến; không phải lỗi. |
| **29** Frontend Integration | 19–26 (27–28 song song) | **Có**: nhóm màn Devices | **Có**, trừ nhóm Devices | Nhóm màn **03, 03a–03c, 19, 19a, 19b** (FRONTEND_API_MAPPING §4 nhóm 10) giữ mock, **không** được trình bày là thiết bị thật; `FamilyMember.device` giữ `null`; hành vi C13 (kết nối/hiệu chuẩn/firmware giả lập) giữ nguyên. Tiêu chí "không hồi quy 75 màn" áp dụng cho phần đã nối. |
| **30** Performance & Security | — | Gián tiếp | **Có** | k6 cho ingest chỉ chạy được trên chế độ fixture (không đo chi phí xác thực thiết bị thật); pentest không có bề mặt thiết bị/BLE. Ghi nhận trong báo cáo Phase 30. |
| **31** Operations Readiness | — | Gián tiếp | **Có** | Không có dữ liệu thiết bị trong production (ingest bị khóa); runbook/dashboard thiết bị chưa cần. |

Các hạng mục hoãn khác vẫn trỏ về Phase 23 (đã đánh dấu "hoãn" trong `PHASE_REGISTRY.md` §3): `CONSENT_LOCKED`, `FamilyMember.device`, ingest thật + `deviceClockOffsetMs` + `DEVICE_NOT_ASSIGNED_AT_TIME`.

Kết luận: Phase 24, 25, 26, 27, 28, 30, 31 và phần không phải Devices của Phase 29 **không bị Phase 23 chặn**; chúng bị chặn (nếu có) bởi lý do riêng đã ghi trong sổ đăng ký.

## 3. Phase 24 — phạm vi, sản phẩm, phụ thuộc, tiêu chí (nguyên văn từ lộ trình đã duyệt)

Nguồn: `BACKEND_IMPLEMENTATION_PLAN.md` §Phase 24; `PHASE_REGISTRY.md` §2.

- **Mục tiêu:** inbox thông báo, khung cảnh báo có version, SOS trung thực.
- **Phạm vi:** `alerts`, `notifications`, `emergency`.
- **Phụ thuộc:** 22 (23 cho cảnh báo kỹ thuật thiết bị) — *nay phần trong ngoặc hoãn*.
- **Công việc (sản phẩm):** `alert_rules` registry (chỉ rule `approved` chạy; MVP chỉ rule kỹ thuật); dedup/cooldown; máy trạng thái; recipients theo grant; notifications in-app + SMS adapter; ưu tiên khẩn cấp; SOS lifecycle + timeline + vị trí theo consent; liên hệ khẩn cấp; thẻ y tế.
- **Tests:** dedup; người nhận đúng tại thời điểm tạo và đọc; SOS kích hoạt kép đồng thời; timeline ghi "chưa gửi được" khi kênh lỗi; push không chứa giá trị đo.
- **Tiêu chí chấp nhận:** SOS end-to-end trên staging với 2 tài khoản; giám sát tuổi job thông báo.
- **Rủi ro:** không có rule lâm sàng được duyệt → không có cảnh báo lâm sàng (đúng thiết kế, phải được chủ sản phẩm chấp nhận); kênh SMS/push (EXT).
- **DoD:** DoD chung.
- **Chặn một phần (sổ đăng ký):** kênh SMS/push; rule lâm sàng được duyệt.

Ghi chú cho lúc duyệt Phase 24 (không phải thay đổi phạm vi):
1. "Tiêu chí chấp nhận: SOS end-to-end trên staging" cần kênh SMS/push thật; hiện `SMS_PROVIDER=log` bị cấm ở staging/production (BD-26), nên tiêu chí này **chưa đạt được** nếu chưa có nhà cung cấp — cần quyết định riêng. BD-13 đã yêu cầu SOS `dispatchStatus: not_supported` trung thực.
2. Với Phase 23 hoãn, "MVP chỉ rule kỹ thuật" không có rule chạy được; cần chủ sản phẩm xác nhận chấp nhận framework chạy với registry rỗng.
3. Phase 24 sẽ **không** bắt đầu cho tới khi được duyệt rõ ràng.

## 4. Lộ trình sau cập nhật (tóm tắt)

| Phase | Trạng thái |
|---|---|
| 22 Health Data Core | 🟡 xong cục bộ (`a763c9c`) |
| 23 Devices & Ingestion thật | ⏸ HOÃN — HARDWARE UNAVAILABLE (BD-50) |
| 24 Alerts, Notifications, Emergency | ⏳ chờ duyệt; làm được trừ cảnh báo kỹ thuật thiết bị |
| 25 Medications, Records, Files | ⏳ độc lập |
| 26 Directory, Appointments, Reports, Programs | ⏳ độc lập; chặn một phần do nguồn danh bạ/nội dung duyệt |
| 27 AI Assistant & Insights | ⏳ chặn do LLM/pháp lý (không do 23) |
| 28 Risk Integration (khung) | ⏳ khung `not_available` |
| 29 Frontend Integration | ⏳ trừ nhóm màn Devices (giữ mock) |
| 30 Performance & Security | ⏳; kèm hạng mục hiệu năng baseline (dưới) |
| 31 Operations Readiness | ⏳ |

### Hạng mục được ghi nhận từ Phase 22 (không làm trong đợt này)
Nút cổ chai baseline: SQL baseline ≈ 83 ms (bộ ~44k dòng/28 ngày) so với SQL `latest` ≈ 0,64 ms; ≈ 71 ms trước đó là toàn bộ request HTTP. Đã thêm vào danh sách hoãn của `PHASE_REGISTRY.md` §3, giao cho Phase 30. Ràng buộc: giữ ngữ nghĩa `median_28d_v0` (trung vị của số đo thô), không thay bằng trung vị của trung bình ngày.

## 5. Tệp tài liệu đã cập nhật
`PHASE_REGISTRY.md`, `BACKEND_IMPLEMENTATION_PLAN.md`, `BACKEND_PROGRESS.md`, `BACKEND_DECISIONS.md` (BD-50), và báo cáo này. Không có thay đổi mã, migration hay cấu hình. Chưa commit (chờ bạn duyệt).
