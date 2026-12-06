# HEALTH DATA ARCHITECTURE (Phase 16)

> Phạm vi: lưu trữ, nhập, truy vấn dữ liệu đo sức khỏe (module `health-data`). Bảng: DATABASE_DESIGN §3.5.
> **Không có ngưỡng lâm sàng trong tài liệu này.** Các giới hạn dưới đây là giới hạn kỹ thuật (giá trị có thể đo được về mặt vật lý), giống `validateManual` của frontend. Phân loại "bình thường/bất thường" thuộc `alerts`/`risk` và chỉ chạy với quy tắc/mô hình đã được duyệt lâm sàng.

## 1. Danh mục chỉ số (`metric_definitions`)

Đối chiếu `MetricKey` + `ManualMetric` trong `src/types/domain.ts` và `MANUAL_METRICS` trong `src/utils/manualMetrics.ts`.

| Mã backend | Frontend | Đơn vị | Kiểu | Nhập tay | Nguồn cho phép | Giới hạn kỹ thuật | Rollup |
|---|---|---|---|---|---|---|---|
| `heart_rate` | `heartRate` | bpm | instant | Có | watch, cuff, manual | 30–220, số nguyên | avg/min/max |
| `hrv` | `hrv` | ms | instant | **Không** | watch | 1–300 **[EXT: phương pháp RMSSD/SDNN do thiết bị quyết định — lưu ở `metadata.method`]** | avg |
| `blood_pressure` | `bloodPressure` | mmHg | instant (value=tâm thu, value2=tâm trương) | Có (+ nhịp tim đi kèm → bản ghi `heart_rate` cùng `reading_group_id`) | cuff, watch (ước lượng cổ tay), manual, verified_record | tâm thu 60–260, tâm trương 30–160, tâm thu > tâm trương | avg/min/max cả hai |
| `spo2` | `spo2` | % | instant | Có | watch, manual | 70–100, số nguyên | avg/min |
| `sleep_duration` | `sleep` | phút | session (`measured_at`=bắt đầu, `measured_until`=kết thúc) | Có (thời lượng, `measured_at`=giờ thức) | watch, manual | 30–960 | sum theo đêm |
| `sleep_deep` | `deepSleepMin` | phút | session | Không | watch | 0–600 | sum |
| `steps` | `activity` | bước | interval_sum | Không | watch | 0–100.000/khoảng | sum |
| `active_minutes` | (DOCX 5.7) | phút | interval_sum | Không | watch | 0–1.440/ngày | sum |
| `temperature` | `temperature` | °C | instant | Có | watch, manual | 34–43, 1 số thập phân | avg |
| `stress_index` | `stress` | điểm | instant | Không | watch | 0–100 **[EXT: thang đo của thiết bị]** | avg |
| `weight` | `weight` | kg | instant | Có | manual (thiết bị sau này) | 20–300, 1 số thập phân | last |
| `glucose` | `glucose` | mmol/L | instant (+`context` fasting/post_meal/random) | Có | manual | 1–35, 1 số thập phân | avg |

ECG, lipid, uric acid… là [FUTURE] trong DOCX §5.9 — thêm bằng một dòng `metric_definitions` + migration, không đổi schema.

## 2. Bản ghi số đo

| Trường yêu cầu | Cột | Ghi chú |
|---|---|---|
| Subject ID | `subject_user_id` | Luôn là người được đo, không phải người nhập |
| Metric type | `metric` | FK danh mục |
| Value | `value`, `value2` | `numeric(10,3)` |
| Unit | `unit` | Chuẩn hóa về đơn vị danh mục trước khi lưu (vd. mg/dL → mmol/L chỉ khi có hệ số đã duyệt; MVP từ chối đơn vị lạ) |
| Measurement timestamp | `measured_at` (+`measured_until`) | Thời điểm sinh lý, UTC |
| Ingestion timestamp | `ingested_at` | Thời điểm server nhận |
| Data source | `source` | `watch | cuff | manual | verified_record | import` |
| Device ID | `device_id` | Bắt buộc với watch/cuff (CHECK) |
| Data quality | `quality` | `good | fair | poor | unknown` từ thiết bị + kiểm tra server |
| Verification status | `verification` | `unverified | device_reported | provider_verified`; manual luôn `unverified` (CHECK) |
| Idempotency key | `idempotency_key` | Unique theo `(subject, source, key, measured_at)` |
| Metadata | `metadata` jsonb | Chỉ thông tin kỹ thuật (signal quality, sensor id, method); schema theo metric, kiểm tra bằng zod |

Ngoài ra: `reading_group_id` (gom BP + nhịp tim đi kèm), `context` (đường huyết, nghỉ/ngủ/vận động), `note` ≤ 200 ký tự, `created_by`, `batch_id`, `deleted_at` + `measurement_revisions` cho sửa/xóa số nhập tay.

## 3. Luồng ingestion

```mermaid
sequenceDiagram
  autonumber
  participant W as PUSO Watch
  participant A as Mobile App
  participant API as API /api/v1/ingest/batches
  participant AC as access + consent + devices
  participant DB as PostgreSQL
  participant Q as Outbox → BullMQ
  participant WK as Worker
  W->>A: Bản ghi qua BLE (định dạng chưa có tài liệu — EXT)
  A->>A: Chuẩn hóa → record{metric,value,measuredAt,quality,deviceSeq}<br/>idempotencyKey = deviceId:deviceSeq (ổn định khi gửi lại)
  A->>A: Lưu hàng đợi offline (mã hóa trên máy)
  A->>API: POST batch{batchId, deviceId, records[≤500]} + access token
  API->>AC: user là chủ/assigner của assignment hiệu lực tại measuredAt?<br/>consent device_data còn hiệu lực?
  alt không hợp lệ
    API-->>A: 403 DEVICE_NOT_ASSIGNED / CONSENT_REQUIRED
  end
  API->>DB: batchId đã xử lý? → trả kết quả cũ (idempotent)
  API->>API: Validate từng record: metric, đơn vị, giới hạn kỹ thuật,<br/>measuredAt ≤ now+5ph, ≥ now−30 ngày, trong thời gian assignment
  API->>DB: BEGIN · INSERT ... ON CONFLICT (subject,source,key,measured_at) DO NOTHING<br/>INSERT ingestion_batches · INSERT outbox(measurements.ingested{subject, metrics, from, to}) · COMMIT
  API-->>A: 202 {accepted, duplicates, rejected:[{index, reason}]}
  A->>A: Xóa khỏi hàng đợi các record accepted/duplicate · giữ rejected để báo lỗi
  Q->>WK: measurements.ingested
  WK->>DB: Tính lại rollup giờ/ngày cho [from, to] (UPSERT)
  WK->>DB: Cập nhật devices.last_sync_at, battery, sensor_status
  WK->>WK: Phát cho alerts (chỉ rule đã duyệt) và data-gap check
```

Nhập tay (`POST /members/{memberId}/measurements`) đi cùng đường lưu/rollup nhưng: header `Idempotency-Key` bắt buộc, `source='manual'`, `created_by` = người gọi, giới hạn lùi 90 ngày (MAX_BACKDATE_DAYS frontend).

## 4. Trùng lặp, đến muộn, thiếu, sai lệch

| Tình huống | Xử lý |
|---|---|
| **Gửi lại cả lô** (mất phản hồi) | `ingestion_batches.id = batchId` do client sinh → trả nguyên kết quả cũ |
| **Bản ghi trùng** (cùng thiết bị gửi lại) | Unique `(subject, source, idempotency_key, measured_at)` → `ON CONFLICT DO NOTHING`, đếm `duplicates` |
| **Cùng thời điểm, khác nguồn** (cuff và watch đo BP cùng phút) | **Không** phải trùng — lưu cả hai; giao diện hiển thị nguồn. Không tự "hợp nhất" vì thiết bị có độ chính xác khác nhau |
| **Thiết bị không có số thứ tự bản ghi** **[EXT]** | Khóa = `sha256(deviceId|metric|measuredAt|value|value2)`; ghi rõ trong DEVICE_INTEGRATION_ARCHITECTURE |
| **Dữ liệu đến muộn** (đồng bộ sau nhiều ngày) | Chấp nhận nếu trong 30 ngày và trong thời gian assignment; sự kiện mang `[from,to]` → worker tính lại đúng các bucket bị ảnh hưởng; baseline tính lại theo lịch đêm |
| **Dữ liệu thiếu** | Không nội suy, không điền giá trị. Series trả bucket `count=0`; latest trả `null` + `freshness`. UI hiển thị "Thiếu dữ liệu" (nguyên tắc DOCX: "No data không được hiển thị giống normal") |
| **Ngoài giới hạn kỹ thuật** | Từ chối record, trả lý do (`OUT_OF_TECHNICAL_RANGE`) — không lưu |
| **Trong giới hạn nhưng chất lượng kém** (thiết bị báo tín hiệu yếu) | Lưu với `quality='poor'`; loại khỏi baseline và khỏi rule cảnh báo; vẫn hiển thị nếu người dùng xem lịch sử, có nhãn |
| **Đồng hồ thiết bị lệch** | App gửi `deviceClockOffsetMs` đo khi đồng bộ; server hiệu chỉnh; > 5 phút ở tương lai sau hiệu chỉnh → từ chối |
| **Sửa/xóa số nhập tay** | Chỉ `source='manual'`; ghi `measurement_revisions`; xóa = `deleted_at` (rollup tính lại) |
| **Thiết bị được gỡ/chuyển chủ** | Record có `measuredAt` sau `valid_to` của assignment → từ chối (`DEVICE_NOT_ASSIGNED_AT_TIME`) — tránh ghi dữ liệu người mới vào hồ sơ người cũ |

## 5. Lưu trữ thô và tổng hợp

- **Thô:** `health_measurements`, partition theo tháng (`measured_at`). Job tạo trước 3 partition; partition `DEFAULT` hứng dữ liệu bất thường và được cảnh báo vận hành nếu có dòng.
- **Giờ:** `measurement_rollups_hourly` — tính lại theo bucket bị ảnh hưởng.
- **Ngày:** `measurement_rollups_daily` — bucket theo **ngày địa phương** của subject (`users.time_zone`), cột `local_date`. Giấc ngủ gán vào ngày thức dậy.
- **Tuần/tháng:** tính lúc truy vấn từ daily (≤ 366 dòng/metric/năm — không cần bảng).
- Mỗi rollup lưu `sample_count`, `manual_count`, `poor_quality_count` để UI đánh dấu điểm nhập tay (hollow marker hiện có) và chất lượng.

## 6. Truy vấn

| API | Nguồn | Độ phân giải |
|---|---|---|
| `GET /members/{id}/vitals/latest` | Số đo mới nhất mỗi metric (index `(subject, metric, measured_at DESC)`), bỏ `deleted_at` | Mỗi metric: `{value, value2, unit, measuredAt, source, quality, verification}` + `freshness` |
| `GET /members/{id}/vitals/{metric}/series?range=1d` | hourly | 24 điểm |
| `range=7d` / `30d` | daily | 7 / 30 điểm |
| `range=90d` | daily (UI "3 tháng") | 90 điểm; client có thể yêu cầu `resolution=week` |
| `range=6m`, `1y`, `custom&from&to` (DOCX 6.1, chưa có ở UI) | daily → week/month | ≤ 400 điểm |

Phản hồi series: `{metric, unit, range, resolution, points:[{bucketStart, avg, min, max, count, avg2?, manualCount, quality}], baseline?:{value, value2, methodCode, status}}`. Chỉ trả điểm có dữ liệu thì trả `count=0` cho bucket trống (UI tự vẽ khoảng trống).

Mục tiêu hiệu năng MVP: p95 < 200 ms cho series 90 ngày từ daily; < 100 ms cho latest.

## 7. Baseline cá nhân

DOCX VI.6.3 yêu cầu so sánh với "baseline của bạn" thay vì chuẩn chung. Frontend hiện hiển thị baseline seed (ví dụ 119/76 mmHg).

- Baseline là **thống kê trên dữ liệu của chính người dùng**, không phải ngưỡng lâm sàng; nhưng vì nó điều khiển câu chữ "cao hơn mức nền", **phương pháp phải được clinical owner phê duyệt** (DOCX XLV).
- Lưu trong `personal_baselines` với `method_code` có version và `status (sufficient | insufficient_data)`.
- Phương pháp **đề xuất để thẩm định** (không phải quyết định): trung vị các số đo `quality ∈ {good, fair}` trong 28 ngày gần nhất, yêu cầu tối thiểu số ngày có dữ liệu do clinical owner đặt. Mã `median_28d_v0`, trạng thái `provisional`.
- Khi chưa đủ dữ liệu hoặc chưa có phương pháp được duyệt: API trả `baseline: {status: 'insufficient_data' | 'not_available'}` và UI hiển thị "Chưa đủ dữ liệu để tính mức nền" (trạng thái `insufficientData` đã có ở frontend).
- Tính lại hằng đêm và sau khi có dữ liệu đến muộn > 24 h.

## 8. PostgreSQL thường hay TimescaleDB?

**Quyết định MVP: PostgreSQL 16 thường + partition theo tháng + bảng rollup** (BD-04).

Ước lượng (giả định — **tần suất lấy mẫu của PUSO Watch chưa có tài liệu [EXT]**):

| Kịch bản | Bản ghi/người/ngày | 10.000 người dùng | Dung lượng/năm (≈150 B/dòng + index) |
|---|---|---|---|
| A. App gộp mẫu thành tóm tắt 5 phút trước khi gửi | ~600 | 6 triệu/ngày | ~0,6–0,9 TB |
| B. Mẫu nhịp tim mỗi 1 phút + SpO₂ đêm + bước theo giờ | ~1.600 | 16 triệu/ngày | ~1,5–2,5 TB |
| C. MVP thực tế (vài trăm người dùng thử) | ~600 | < 0,5 triệu/ngày | < 50 GB |

PostgreSQL thường đủ cho kịch bản C và đầu kịch bản A nhờ partition pruning + rollup. Xem xét TimescaleDB (hypertable, nén cột, continuous aggregates) khi **một** trong các điều kiện sau kéo dài 2 tuần:

1. Ghi > 50 triệu bản ghi/tháng **và** dung lượng `health_measurements` tăng > 100 GB/tháng;
2. Job rollup trễ > 5 phút ở p95;
3. Series từ daily rollup p95 > 300 ms sau khi đã tối ưu index;
4. Cần nén/giữ dữ liệu thô nhiều năm với chi phí lưu trữ là vấn đề.

Thiết kế hiện tại tương thích hypertable (cột thời gian `measured_at` nằm trong PK). Lưu ý khi chuyển: FK từ `measurement_revisions` vào bảng số đo phải bỏ (TimescaleDB không hỗ trợ FK tham chiếu vào hypertable) và thay bằng kiểm tra ở ứng dụng.

Phương án thay thế rẻ hơn trước khi đổi engine: thống nhất với nhóm phần cứng để app gửi **tóm tắt theo phút/5 phút** thay vì từng mẫu (giảm 5–60 lần khối lượng).

## 9. Chất lượng dữ liệu (DOCX XLVII)

| Mức backend | Nguồn | Frontend `DataQualityLevel` |
|---|---|---|
| `good` | thiết bị báo tín hiệu tốt, trong giới hạn | `good` |
| `fair` | thiết bị báo trung bình / nhập tay | `fair` |
| `poor` | tín hiệu kém, lỏng dây, không tiếp xúc da (mã từ thiết bị **[EXT]**) | `poor` |
| — (không có bản ghi trong cửa sổ) | tính lúc đọc | `insufficient` |
| — (bản ghi mới nhất quá cũ) | tính lúc đọc theo `freshness_threshold` của metric — tham số sản phẩm, không lâm sàng **[CẦN XÁC NHẬN giá trị]** | `outdated` |

AI/risk/alerts **không** được dùng dữ liệu không rõ chất lượng mà không ghi nhận điều đó trong đầu ra (`data_quality` trên `ai_insights`, `data_completeness` trên `risk_assessments`).

## 10. Đồng bộ khi mất mạng

- App giữ hàng đợi bản ghi chưa gửi (mã hóa bằng khóa thiết bị di động) với `idempotency_key` cố định → gửi lại bao nhiêu lần cũng không trùng.
- Lô ≤ 500 bản ghi hoặc ≤ 1 MB; gửi tuần tự theo thời gian; tối đa 30 ngày dữ liệu tồn đọng (giới hạn chấp nhận của server).
- Server trả kết quả từng bản ghi; app chỉ xóa bản ghi `accepted`/`duplicate`.
- Bản web hiện tại không có hàng đợi offline cho dữ liệu sức khỏe (và không nên lưu dữ liệu sức khỏe lâu trong web storage — SECURITY_REVIEW S3). Offline mode DOCX XLVIII thuộc app native.

## 11. Triển khai Phase 22 (thực tế, đã kiểm thử) và sai khác so với thiết kế trên

Các mục 1–10 là **thiết kế Phase 16**; mục này ghi những gì **đã làm** (migration `20261207000000_health_data`, module `backend/src/modules/health-data`). Khi hai nơi khác nhau, mục này đúng. Báo cáo đầy đủ: [`PHASE_22_REPORT.md`](PHASE_22_REPORT.md); quyết định: BD-44…BD-49.

### 11.1 Từ vựng chỉ số (theo loại giá trị)

| Loại | Chỉ số | Cách lưu | Rollup ngày | Ghi chú |
|---|---|---|---|---|
| Vô hướng tức thời (`instant`) | `heart_rate`, `hrv`, `spo2`, `temperature`, `stress_index`, `weight`, `glucose` | `value` | min/max/avg/sum/last | HRV có biến thể phương pháp; glucose có biến thể bối cảnh |
| Có cấu trúc (hai thành phần) | `blood_pressure` | `value`=tâm thu, `value2`=tâm trương (CHECK: có `value2` ⇔ huyết áp; tâm thu > tâm trương) | cả hai thành phần | nhịp tim đi kèm là dòng `heart_rate` riêng cùng `reading_group_id` |
| Khoảng (phiên) | `sleep_duration`, `sleep_deep` | `measured_at`=bắt đầu, `measured_until`=kết thúc | tổng, gán cho **ngày kết thúc** | chỉ độ phân giải ngày |
| Cộng dồn theo khoảng | `steps`, `active_minutes` | `measured_at`/`measured_until` | tổng, gán cho thời điểm bắt đầu | chỉ từ thiết bị |
| Thuộc tính hồ sơ | chiều cao, nhóm máu, mục tiêu | **không** thuộc `health-data` (Phase 20 `health_profiles`) | — | `weight` onboarding ≠ số đo cân nặng |
| Thống kê dẫn xuất | rollup giờ/ngày, baseline | tính từ số đo thô | — | không phải dữ liệu gốc, tính lại được |
| Hồ sơ lâm sàng | tiền sử, hồ sơ bệnh án | `medical_history_items` (Phase 20), `records` (Phase 25) | — | scope `records` ≠ `vitals` |

Nhập tay được phép: `blood_pressure, heart_rate, spo2, weight, temperature, glucose, sleep_duration` (đúng `ManualMetric` của frontend). **Không** nhập tay: `hrv`, `stress_index`, `steps`, `active_minutes`, `sleep_deep`. `weight` và `glucose` chỉ nhập tay (chưa có thiết bị). Giới hạn kỹ thuật, đơn vị và số thập phân lấy từ `metric_definitions` (xem §1; đã đối chiếu 12 dòng thực tế). Không có chỉ số thiếu trong danh mục bị "bịa": ECG, lipid… vẫn là [FUTURE].

### 11.2 Sai khác so với thiết kế

| Thiết kế (mục) | Thực tế | Lý do |
|---|---|---|
| §2: `UNIQUE (subject, source, key, measured_at)` | `measurement_keys` PK `(subject, source, key)` toàn cục + băm payload | PK/UNIQUE của bảng partition phải chứa khóa partition; khóa toàn cục an toàn hơn cho client gửi lại với `measured_at` đã đổi (BD-44) |
| §3: phản hồi ingest `202` | `200 {batchId, accepted, duplicates, rejected[{clientRecordId, code}]}` | Kết quả được lưu và trả lại nguyên văn khi gửi lại (idempotent); lỗi theo `clientRecordId`, không theo chỉ số mảng |
| §3: quyền theo assignment thiết bị | `403 DEVICE_NOT_ASSIGNED` mặc định; chế độ fixture chỉ cho kiểm thử (BD-45) | Chưa có `devices` (Phase 23) |
| §4: `deviceClockOffsetMs`, `DEVICE_NOT_ASSIGNED_AT_TIME` | **Chưa làm** | Cần danh tính thiết bị (Phase 23) |
| §4: trả `202`/gom nhiều `source` | Cùng thời điểm khác nguồn → lưu cả hai | đúng thiết kế |
| §6: `series?range=1d…` | `series?from&to&resolution=auto|raw|hour|day&variant` | Cho phép khoảng tùy ý; giới hạn: raw ≤ 2 ngày/2.000 điểm, giờ ≤ 31 ngày, ngày ≤ 400 ngày. Frontend ánh xạ `1d→hour, 7d→hour(hoặc day), 30d/90d→day` (FRONTEND_API_MAPPING §3.4) |
| §6: `freshness` | `stale` (boolean, theo `stale_after_hours`) + `lastSyncAt` từ lô ingest | tham số sản phẩm tạm thời (BD-49) |
| §7: bảng `personal_baselines`, tính hằng đêm | Tính lúc đọc, không bảng; mặc định `not_available` | BD-48 |
| §5: rollup tuần/tháng lúc truy vấn | **Chưa có** (chỉ giờ/ngày) | không có màn hình cần; thêm ở Phase 29 nếu cần |
| §2: `quality` từ thiết bị | Ingest nhận `quality` tùy chọn của bản ghi (mặc định `unknown`: dùng được trong rollup nhưng **không** vào baseline); nhập tay luôn `fair` | thiết bị thật chưa có mã chất lượng [EXT] |

### 11.3 Nguồn gốc (provenance) và chất lượng

- `source` + `verification` do **kênh** quyết định: `POST /members/{id}/measurements` → `manual` + `unverified` (CHECK: manual không có `device_id`, không có `provider_verified`); `POST /ingest/batches` → `watch|cuff` + `device_reported` (CHECK: cần `device_id`). `verified_record` chỉ dành cho Phase 25 (CHECK: `provider_verified ⇔ verified_record`). Client không gửi được các trường này (schema strict).
- Chất lượng ảnh hưởng: **latest** không lọc (số đo mới nhất vẫn trả, kèm `quality`); **series thô** trả `quality` từng điểm; **rollup** đếm `poor_count` và loại `poor` khỏi min/max/avg/sum/last; **baseline** chỉ dùng `good`/`fair`. Không suy diễn lâm sàng từ cờ chất lượng.

### 11.4 Sửa và xóa số nhập tay

- `PATCH /measurements/{id}`: chỉ chủ dữ liệu, chỉ `source='manual'` (dòng thiết bị/dòng nhịp tim đi kèm → `409 NOT_EDITABLE`); không đổi `metric`, `source`, `verification`; mỗi lần sửa ghi `measurement_revisions` (giá trị cũ, lý do, người sửa); rollup được tính lại cho cả bucket cũ và mới.
- `DELETE`: xóa **mềm** (`deleted_at`), giữ bằng chứng + bản chỉnh sửa, biến mất khỏi mọi truy vấn đọc; xóa BP xóa luôn nhịp tim đi kèm. Ứng dụng không có quyền `DELETE` SQL trên bảng.
- Đồng thời: khóa dòng `FOR UPDATE` tuần tự hóa PATCH/DELETE cùng một số đo.

### 11.5 Thời gian

UTC trong DB; đầu vào bắt buộc có offset; `measured_at` ≠ `ingested_at`; tương lai tối đa +5 phút; lùi tối đa 90 ngày (nhập tay) / 30 ngày (ingest); bucket ngày theo múi giờ hiện tại của người dùng, **múi giờ được lưu theo dòng rollup** (đổi múi giờ sau này không viết lại lịch sử; bucket cũ giữ múi giờ cũ cho tới khi được tính lại). Ngày DST 23/25 giờ được kiểm thử. Đến muộn/không đúng thứ tự: latest theo `measured_at`, rollup tính lại đúng bucket.

### 11.6 Dữ liệu thiếu

Không có dữ liệu → không có phần tử trong `latest`; series trả bucket `count=0`, thống kê `null`, kèm `coverage`; không nội suy, không số 0; baseline `insufficient_data`/`not_available` tường minh.
