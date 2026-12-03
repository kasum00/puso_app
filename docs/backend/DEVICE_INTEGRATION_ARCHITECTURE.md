# PUSO WATCH — DEVICE INTEGRATION ARCHITECTURE (Phase 16)

> **Không có tài liệu phần cứng nào trong repository hay workspace** (không có đặc tả BLE/GATT, giao thức, định dạng dữ liệu, cơ chế xác thực, OTA). Tài liệu này chỉ thiết kế phần **phía server** và các *điểm ghép nối*, để nhóm phần cứng điền vào. Mọi chi tiết giao thức thiết bị được đánh dấu **[EXT]** và **không được giả định**.

## 1. Hiện trạng frontend
- 03, 03a, 03b, 03c, 19, 19a, 19b mô phỏng quét/ghép đôi/kết nối/hiệu chuẩn/cập nhật firmware trong mock (`device.*`). Không có Web Bluetooth thật.
- Dữ liệu số đo hiện đến từ seed; trường `source` đã phân biệt `device`/`manual`.

## 2. Pipeline tổng quát

```mermaid
flowchart LR
  W[PUSO Watch<br/>cảm biến + bộ nhớ đệm] -- BLE [EXT] --> APP[App điện thoại<br/>bộ đệm offline]
  APP -- HTTPS POST /ingest/batches --> API[API health-data]
  API --> V{Kiểm tra}
  V -->|thiết bị gán cho subject?<br/>consent device_data?<br/>phạm vi kỹ thuật?| DB[(health_measurements)]
  API --> SL[(device_sync_logs)]
  DB --> OB[outbox] --> WK[worker: rollup, baseline,<br/>cảnh báo kỹ thuật]
```

Thiết bị **không** nói chuyện trực tiếp với cloud trong thiết kế MVP (chưa biết phần cứng có Wi-Fi/LTE hay không). Nếu sau này có kết nối trực tiếp, thêm `POST /device-ingest` với xác thực thiết bị riêng (§5 phương án C).

## 3. Định danh thiết bị
| Khái niệm | Thiết kế |
|---|---|
| `devices.id` | UUID nội bộ, không lộ serial |
| `serial_number` | Định danh nhà sản xuất, UNIQUE; định dạng/checksum **[EXT]** |
| `model` | Danh mục model (hiện `puso_watch_s2`, `puso_cuff` theo UI — cần xác nhận tên chính thức) |
| `hardware_revision`, `firmware_version` | Do app đọc từ thiết bị và báo cáo |
| `public_key` | Chỉ khi phần cứng có khóa riêng để ký dữ liệu **[EXT]** |
| API trả về | `serialMasked` (4 ký tự cuối) |

Danh sách thiết bị hợp lệ: nhập từ manifest sản xuất (CSV/ API nhà máy) **[EXT]** — tránh việc ai cũng "đăng ký" serial tùy ý. Khi chưa có manifest: chấp nhận serial theo regex cấu hình ở dev/staging, prod **khóa** cho tới khi có manifest.

## 4. Ghép đôi (pairing) và gán thiết bị
1. App quét BLE, kết nối, đọc serial/model/firmware **[EXT: dịch vụ GATT nào, characteristic nào]**.
2. Xác nhận ghép đôi trên thiết bị (nút/mã hiển thị) **[EXT: thiết bị có màn hình/nút?]**.
3. App gọi `POST /devices/pairings {serial, model, memberId, name, pairingProof?}`.
4. Server: thiết bị tồn tại trong manifest; không có assignment hiệu lực khác (partial unique index) → tạo `device_assignments(valid_from=now)`; nếu đang gán cho người khác → `409 DEVICE_ALREADY_ASSIGNED` (không tiết lộ là ai).
5. Gán cho người khác (con ghép đồng hồ cho bố): cần bố đã chấp nhận quan hệ và **đồng ý** (thông báo xác nhận) **[CẦN XÁC NHẬN nghiệp vụ]**; `assigned_by` ghi người thao tác.

## 5. Xác thực dữ liệu thiết bị — các phương án

| Phương án | Mô tả | Chống giả mạo | Phụ thuộc |
|---|---|---|---|
| **A (MVP)** | App của người dùng gửi lô bằng access token; server chỉ kiểm tra assignment | Thấp — app bị sửa có thể gửi dữ liệu giả cho subject của chính mình | Không |
| B | Thiết bị ký từng lô bằng khóa riêng (ed25519) khắc lúc sản xuất; server xác minh bằng `public_key` | Cao | Phần cứng có secure element + manifest khóa công khai **[EXT]** |
| C | Thiết bị có kết nối trực tiếp, mTLS/ token thiết bị | Cao | Kết nối mạng trên thiết bị **[EXT]** |

MVP dùng A và **ghi rõ** độ tin cậy: số đo `source=watch|cuff`, `verification=device_reported`, lô gắn `ingestion_batches.session_id` của app (THREAT_MODEL T11). Không gắn nhãn "đã xác minh" cho dữ liệu thiết bị khi chưa có B/C.

## 6. Đồng bộ theo lô
- `POST /ingest/batches {batchId, deviceId, firmwareVersion, collectedFrom, collectedTo, records[≤500]}`; body ≤ 1 MB.
- Idempotency: `batchId` (UUID do app sinh, lưu `ingestion_batches`) — gửi lại trả kết quả cũ; từng bản ghi có `idempotency_key = deviceId:clientRecordId` (unique) → đếm `duplicates`.
- Kiểm tra: assignment có hiệu lực **tại `measuredAt` của từng bản ghi** (không phải lúc gửi); consent `device_data`; `measuredAt` không ở tương lai (> now + 5 phút lệch đồng hồ) và không cũ hơn 30 ngày (cấu hình); phạm vi kỹ thuật theo `metric_definitions`.
- Kết quả: `{accepted, duplicates, rejected[{clientRecordId, code}]}`; bản ghi bị từ chối **không** làm hỏng cả lô.
- Đồng hồ thiết bị lệch: app gửi `deviceClockAt` + `appReceivedAt` **[EXT: thiết bị có RTC?]** để hiệu chỉnh; cột lưu độ lệch đồng hồ sẽ thêm vào `ingestion_batches` khi có tài liệu phần cứng.

## 7. Offline
- Thiết bị đệm khi mất BLE (dung lượng **[EXT]**); app đệm khi mất mạng (IndexedDB/SQLite), gửi lại theo thứ tự với backoff.
- Dữ liệu đến muộn → rollup tính lại bucket liên quan (HEALTH_DATA_ARCHITECTURE).
- UI hiển thị `lastSyncAt` thật; "đang đồng bộ" chỉ khi app thực sự đang gửi.

## 8. Trạng thái, pin, chẩn đoán
- App gửi `POST /devices/{id}/status-reports` khi kết nối, sau đồng bộ, sau hiệu chuẩn/cập nhật → `device_sync_logs` (giữ 90 ngày) + cập nhật cột tóm tắt trên `devices`.
- Cảnh báo kỹ thuật (module `alerts`, `kind=technical`): pin < 15 %, không đồng bộ > 24 h, không đeo > N giờ (N cấu hình), cảm biến lỗi — ngưỡng vận hành, **không** phải ngưỡng lâm sàng.
- "Hiệu chuẩn" (19a): quy trình phần cứng **[EXT]**; backend chỉ ghi kết quả app báo.

## 9. Firmware
- `firmware_releases` nhập từ nhà sản xuất (version, ghi chú, kích thước, pin tối thiểu 30 % theo UI 19b).
- `GET /devices/{id}/firmware` so sánh phiên bản. Gói firmware, ký số gói, cơ chế OTA qua BLE (DFU) **[EXT]** — backend **không** phân phối gói trong thiết kế này (có thể thêm presigned URL khi có yêu cầu).
- Kết quả cập nhật báo qua status-report (`action=firmware_update`).

## 10. Chuyển quyền sở hữu / mất máy
- Gỡ gán (`DELETE /devices/{id}/assignment`) → `valid_to=now`, `end_reason=unpaired`; dữ liệu cũ vẫn thuộc subject cũ.
- Người mới ghép → assignment mới; ingest với `measuredAt` trước `valid_from` mới bị từ chối (chống dữ liệu cũ trong bộ nhớ thiết bị đổ vào tài khoản mới).
- Thiết bị cần **xóa bộ nhớ đệm** khi gỡ ghép **[EXT]**.
- Báo mất: `lifecycle_status=lost`, đóng assignment, chặn ingest.

## 11. Web Bluetooth hay ứng dụng native — quyết định còn mở
| Tiêu chí | Web Bluetooth (PWA hiện tại) | Native (React Native/Capacitor/ Swift-Kotlin) |
|---|---|---|
| iOS Safari | **Không hỗ trợ** Web Bluetooth | Hỗ trợ |
| Đồng bộ nền | Không | Có (giới hạn theo OS) |
| Push notification | Hạn chế | Đầy đủ |
| Công sức | Thấp | Cao |

Khuyến nghị: thiết bị thật cần **app native hoặc vỏ native (Capacitor)** quanh frontend hiện tại; quyết định trước Phase 23 (BACKEND_DECISIONS BD-14). Backend không phụ thuộc lựa chọn này.

## 12. Tài liệu phần cứng cần có trước khi tích hợp thật [EXT]
1. Đặc tả BLE: services/characteristics GATT, MTU, bảo mật liên kết (bonding, LE Secure Connections).
2. Định dạng gói dữ liệu, đơn vị, độ phân giải, tần suất lấy mẫu từng cảm biến.
3. Định danh: định dạng serial, manifest sản xuất, có khóa riêng/secure element không.
4. Cơ chế xác nhận ghép đôi trên thiết bị.
5. Đồng hồ thiết bị (RTC), cách đồng bộ thời gian.
6. Dung lượng bộ đệm offline, hành vi khi đầy.
7. Chỉ số chất lượng tín hiệu/ phát hiện không đeo, mã lỗi cảm biến.
8. Quy trình hiệu chuẩn (đặc biệt huyết áp) và độ chính xác công bố.
9. OTA/DFU: định dạng gói, ký số, rollback.
10. Tình trạng pháp lý thiết bị y tế (SECURITY §10 L4).
