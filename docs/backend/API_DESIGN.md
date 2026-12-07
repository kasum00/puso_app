# API DESIGN — REST `/api/v1` (Phase 17)

> Thiết kế, **chưa triển khai**. `openapi.yaml` (OpenAPI 3.1) và §5–§6 của tài liệu này được **sinh từ cùng một bảng endpoint** để không lệch nhau. Đổi API = đổi bảng nguồn rồi sinh lại (Phase 18 sẽ chuyển bảng này thành DTO zod + `@nestjs/swagger`, và openapi sinh từ code trở thành nguồn sự thật).
> Phân quyền chi tiết: `AUTHORIZATION_MATRIX.md`. Ánh xạ màn hình: `FRONTEND_API_MAPPING.md`.

## 1. Quy ước

| Hạng mục | Quy ước |
|---|---|
| Base URL | `/api/v1` (dev: `http://localhost:3000/api/v1`). Phiên bản chính trong path; thay đổi phá vỡ → `/api/v2`, giữ v1 ≥ 6 tháng |
| Định dạng | JSON UTF-8; tên trường `camelCase`; enum `snake_case` khớp CHECK trong DB (vd. `follow_up`; adapter frontend map sang `followUp`) |
| Định danh | UUID v4 (v7 cho bảng lớn ở server — không lộ ra ý nghĩa). `memberId` chấp nhận `me` = người gọi |
| Thời gian | ISO 8601 có offset (`2026-12-03T08:30:00+07:00`); server lưu UTC; ngày thuần `YYYY-MM-DD` theo `timeZone` của subject. **Không** trả chuỗi đã định dạng kiểu "Hôm nay, 08:30" — frontend tự định dạng (adapter) |
| Đơn vị | Theo `metric_definitions.unit` (mmHg, bpm, %, °C, kg, mmol/L, phút, bước, ms) |
| Danh tính | Chỉ từ access token (`sub`). Body/query **không bao giờ** được dùng để xác định người gọi, vai trò hay quyền; trường lạ bị từ chối (`zod.strict`) |
| Lỗi | RFC 9457 `application/problem+json` + `code` (§5) + `requestId`; `PERMISSION_DENIED` kèm `memberId`, `scope` để frontend hiện màn `PermissionDenied` hiện có |
| 403 vs 404 | Có quan hệ nhưng thiếu scope → 403 `PERMISSION_DENIED`; không có quan hệ / không tồn tại → 404 (không cho dò tài nguyên) |
| Phân trang | Cursor mờ (`?cursor=&limit=`, limit ≤ 100, mặc định 20) → `{items, page:{nextCursor}}`; sắp xếp mặc định mới nhất trước |
| Lọc khoảng thời gian | `from`/`to` (nửa mở `[from, to)`); series giới hạn: raw ≤ 2 ngày, hour ≤ 31 ngày, day ≤ 2 năm → quá giới hạn `422 RANGE_TOO_LARGE` |
| Idempotency | Header `Idempotency-Key` (UUID) **bắt buộc** cho thao tác tạo có tác dụng phụ (cờ `I`): lưu `(user, key) → hash body + response` 24 h; lặp lại → trả response cũ; body khác → `422 IDEMPOTENCY_KEY_REUSED` |
| Đồng thời | Cập nhật tài nguyên có thể sửa song song (grant, profile, medication) trả `ETag`; client gửi `If-Match` → `412` khi lệch (giai đoạn mở rộng; MVP last-write-wins + audit) |
| Rate limit | Header `RateLimit-Limit/Remaining/Reset`; vượt → `429` + `Retry-After` (giá trị: SECURITY_ARCHITECTURE §2) |
| CORS | Chỉ origin của app (cấu hình theo môi trường); `credentials: true` chỉ cho `/auth/refresh`, `/auth/logout` |
| Header bảo mật | `Cache-Control: no-store` cho mọi response chứa dữ liệu sức khỏe; `X-Content-Type-Options: nosniff`; HSTS |
| Health check | `GET /healthz` (liveness), `GET /readyz` (DB + Redis) — ngoài `/api/v1`, không trả thông tin nội bộ |

## 2. Xác thực
- `Authorization: Bearer <access JWT>` cho mọi endpoint trừ `public`/`share`.
- Refresh bằng cookie `__Host-puso_rt` tại `POST /auth/refresh` (cần header `X-Requested-With: puso`). Chi tiết & sequence: SECURITY_ARCHITECTURE §1.
- Frontend: một `apiClient` duy nhất (fetch) tự refresh khi nhận `401 UNAUTHENTICATED` một lần, rồi chuyển về `/welcome` nếu vẫn lỗi. Yêu cầu bắt buộc khi tích hợp (single-flight, đồng bộ giữa tab, không refresh song song): FRONTEND_API_MAPPING §5 (audit M-5).

## 3. Mô hình tài nguyên theo subject
- Dữ liệu sức khỏe nằm dưới `/members/{memberId}/…` — URL thể hiện **chủ dữ liệu**, server kiểm tra quyền của người gọi với chủ đó.
- Tài nguyên con có id riêng (`/alerts/{id}`, `/records/{id}`, `/appointments/{id}`) — server tra chủ sở hữu từ DB rồi kiểm tra quyền; client không gửi chủ sở hữu.
- Danh sách tổng hợp nhiều người (`/alerts`, `/appointments`, `/notifications`, `/family/members`) lọc **trong SQL** theo tập subject mà người gọi có scope tương ứng.
- Các đối tượng hiển thị phụ thuộc người xem (nhãn quan hệ "Bố", trạng thái redacted) được tính ở server theo người gọi — tương đương `redactMember`/`filter*` của mock.

## 4. Sequence diagrams nghiệp vụ

### 4.1 SOS Sequence

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng (subject)
  participant APP as App
  participant API as API emergency
  participant DB as PostgreSQL
  participant Q as Outbox + BullMQ worker
  participant N as notifications
  actor F as Người thân có scope sos
  U->>APP: Nhấn SOS (13)
  APP->>API: POST /emergency/events {trigger:manual, countdownSeconds:10} + Idempotency-Key
  API->>DB: INSERT emergency_events status=countdown (partial unique: 1 sự kiện mở/subject)
  API-->>APP: 201 {id, status:countdown, countdownEndsAt, dispatchStatus:not_supported}
  alt Người dùng hủy trong countdown (13a)
    APP->>API: POST /emergency/events/{id}/cancel
    API->>DB: status=cancelled + timeline "cancelled"
    API-->>APP: 200
  else Hết countdown / bấm gửi ngay
    APP->>API: POST /emergency/events/{id}/activate + Idempotency-Key
    API->>DB: status=active, timeline "activated", outbox emergency.event.activated (cùng transaction)
    API-->>APP: 200 {status:active}
    opt Có consent emergency_location
      APP->>API: PUT /emergency/events/{id}/location
      API->>DB: lưu vị trí + timeline "location_shared"
    end
    Q->>N: emergency.event.activated
    N->>DB: notifications (priority=emergency, bỏ qua giờ yên lặng) cho người có scope sos + liên hệ khẩn cấp
    N-->>F: in-app / push / SMS (EXT)
    alt Gửi thành công
      N->>DB: timeline "contact_notified" (từng người)
    else Gửi thất bại sau retry
      N->>DB: timeline "contact_notify_failed" — không ghi là đã thông báo
    end
    APP->>API: GET /emergency/events/current (poll 5 s, sau này WebSocket)
    API-->>APP: timeline trung thực (13b)
    Note over APP: Nút gọi 115 trên điện thoại luôn hiển thị · PUSO không điều phối cấp cứu
    U->>APP: Tôi an toàn
    APP->>API: POST /emergency/events/{id}/resolve
    API->>DB: status=resolved, quyền xem vị trí kết thúc
  end
```

### 4.2 Appointment Booking Sequence

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant APP as App
  participant API as API
  participant DIR as care-directory
  participant ACC as AccessPolicy
  participant DB as PostgreSQL
  participant N as notifications
  U->>APP: Chọn cơ sở (15/15a), bác sĩ (15b)
  APP->>API: GET /doctors/{id}/availability?from&to
  API->>DIR: slot từ đối tác hoặc lịch nhập tay
  API-->>APP: {source, slots[]} (source=none → UI nói "liên hệ cơ sở", không bịa slot)
  U->>APP: Chọn giờ, lý do, phạm vi chia sẻ (15c)
  APP->>API: POST /appointments {memberId, providerId, doctorId, startsAt, shareScopes} + Idempotency-Key
  API->>ACC: memberId = self, hoặc grant appointments read_write
  alt Không có quyền
    API-->>APP: 403 PERMISSION_DENIED{memberId, scope:appointments}
  else Có quyền
    API->>DB: INSERT appointments status=pending (unique doctor_id+starts_at WHERE pending/confirmed)
    alt Slot đã bị đặt (race)
      DB-->>API: unique violation
      API-->>APP: 409 SLOT_TAKEN → UI gợi ý chọn giờ khác
    else OK
      API->>DB: appointment_events "requested" + outbox
      API-->>APP: 201 {status:pending}
      Note over APP: 15e hiển thị "Đã gửi yêu cầu — chờ cơ sở xác nhận"
      N-->>U: thông báo trạng thái
      Note over API: Khi có tích hợp HIS (EXT): xác nhận → confirmed / declined
    end
  end
```

Các sequence khác: Authentication — SECURITY_ARCHITECTURE §1.4; Family Permission — AUTHORIZATION_MATRIX; Health Data Ingestion — HEALTH_DATA_ARCHITECTURE.

## 4.3 Realtime
MVP dùng polling có điều kiện (SOS đang hoạt động 5 s; chuông thông báo 60 s; khác: TanStack Query refetch on focus). Giai đoạn mở rộng: WebSocket (`/ws`, xác thực bằng access token lúc handshake, kênh theo user) chỉ đẩy **sự kiện "có thay đổi"** (id + loại), client gọi REST để lấy dữ liệu — để mọi kiểm tra quyền vẫn đi qua REST.

## 5. Danh mục mã lỗi

| code | HTTP | Ý nghĩa |
|---|---|---|
| `VALIDATION_FAILED` | 422 | Body/query sai schema; `errors[]` theo trường |
| `UNAUTHENTICATED` | 401 | Thiếu/sai/hết hạn access token |
| `SESSION_REVOKED` | 401 | Phiên đã bị thu hồi (logout khác, reuse detection) |
| `INVALID_CREDENTIALS` | 401 | Sai thông tin đăng nhập (không nói rõ trường nào) |
| `ACCOUNT_LOCKED` | 423 | Đăng nhập mật khẩu bị khóa tạm (theo cặp tài khoản+IP hoặc throttle tài khoản — BD-30); header `Retry-After`. **Không** phải trạng thái tài khoản; đăng nhập bằng OTP vẫn dùng được |
| `OTP_INVALID` | 400 | Mã sai; còn lượt |
| `OTP_EXPIRED` | 410 | Challenge hết hạn |
| `OTP_ATTEMPTS_EXCEEDED` | 429 | Quá 5 lần sai; challenge bị hủy |
| `OTP_RESEND_TOO_SOON` | 429 | Chưa tới `resendAfter` |
| `PERMISSION_DENIED` | 403 | Có quan hệ nhưng thiếu scope; kèm `memberId`, `scope` (frontend hiện PermissionDenied + xin quyền) |
| `FORBIDDEN` | 403 | Hành động không được phép với vai trò (vd. caregiver sửa grant); tài khoản bị tạm ngưng (chỉ trả **sau** khi mật khẩu/OTP đúng — BD-29); `/auth/refresh` thiếu `X-Requested-With`/Origin sai |
| `NOT_FOUND` | 404 | Không tồn tại **hoặc** người gọi không có quan hệ (không phân biệt — chống dò) |
| `CONFLICT` | 409 | Trạng thái xung đột chung (đã tồn tại, đã xử lý) |
| `INVALID_STATE_TRANSITION` | 409 | Chuyển trạng thái không hợp lệ |
| `SLOT_TAKEN` | 409 | Khung giờ đã có người đặt |
| `SLOT_UNAVAILABLE` | 422 | Khung giờ không thuộc lịch trống |
| `DEVICE_ALREADY_ASSIGNED` | 409 | Thiết bị đang gán cho tài khoản khác (không tiết lộ ai) |
| `DEVICE_UNKNOWN` | 422 | Serial/model không hợp lệ |
| `DEVICE_NOT_ASSIGNED` | 403 | Thiết bị không gán cho subject tại thời điểm đo |
| `CONSENT_REQUIRED` | 403 | Thiếu đồng thuận mục đích; kèm `purpose` |
| `CONSENT_LOCKED` | 409 | Mục đích bắt buộc không thể rút trực tiếp |
| `OUT_OF_TECHNICAL_RANGE` | 422 | Giá trị ngoài giới hạn kỹ thuật (không phải ngưỡng lâm sàng) |
| `NOT_EDITABLE` | 409 | Chỉ sửa/xóa được số đo nhập tay |
| `RANGE_TOO_LARGE` | 422 | Khoảng thời gian vượt giới hạn cho resolution |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Cùng `Idempotency-Key` nhưng body khác |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | Request cùng key đang xử lý |
| `PAYLOAD_TOO_LARGE` | 413 | Body/lô/tệp vượt giới hạn |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | MIME không cho phép |
| `FILE_NOT_UPLOADED` | 409 | Chưa có object tại fileId |
| `FILE_NOT_READY` | 409 | Đang quét |
| `FILE_BLOCKED` | 410 | Quét phát hiện mã độc/lỗi — không phát hành |
| `INVITATION_EXPIRED` | 410 | Lời mời hết hạn |
| `REQUEST_EXPIRED` | 410 | Yêu cầu dữ liệu hết hạn |
| `SHARE_EXPIRED` | 410 | Chia sẻ hết hạn/bị thu hồi |
| `LIMIT_REACHED` | 409 | Vượt giới hạn số lượng (vd. thành viên) |
| `RATE_LIMITED` | 429 | Vượt giới hạn tần suất; header `Retry-After` |
| `AI_UNAVAILABLE` | 503 | LLM/AI service không khả dụng |
| `RISK_ENGINE_UNAVAILABLE` | 503 | Risk engine quá hạn/không phản hồi/trả sai hợp đồng (Phase 28) |
| `STORAGE_UNAVAILABLE` | 503 | Kho tệp (S3-compatible) không khả dụng hoặc chưa cấu hình (Phase 25) |
| `INTERNAL` | 500 | Lỗi không mong đợi; có `requestId` |

## 6. Danh mục endpoint

Ký hiệu: **Auth** `public` = không cần token (có rate limit), `user` = access token, `cookie` = refresh cookie, `share` = token chia sẻ trong path. **Cờ**: `I` = bắt buộc `Idempotency-Key`, `P` = phân trang cursor, `A` = đọc dữ liệu người khác được audit. Request/response là tên schema trong `openapi.yaml`. Mọi endpoint `user` còn có thể trả `401 UNAUTHENTICATED`, `429 RATE_LIMITED`, `500 INTERNAL`.


### 6.1 `auth`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| POST | `/auth/register` | Đăng ký bằng số điện thoại; luôn trả 202 (chống dò tài khoản) | public | rate limit SĐT+IP | RegisterRequest | 202 OtpChallenge | VALIDATION_FAILED, RATE_LIMITED | — | — | 02a |
| POST | `/auth/otp/verify` | Xác minh OTP (`register` → kích hoạt; `login` → đăng nhập) và mở phiên | public | challenge hợp lệ | OtpVerifyRequest | 200 TokenResponse | OTP_INVALID, OTP_EXPIRED, OTP_ATTEMPTS_EXCEEDED, FORBIDDEN (tạm ngưng), RATE_LIMITED | — | — | 02b |
| POST | `/auth/otp/resend` | Gửi lại OTP sau resendAfter | public | rate limit | OtpResendRequest | 202 OtpChallenge | OTP_RESEND_TOO_SOON, RATE_LIMITED | — | — | 02b |
| POST | `/auth/otp/login/start` | **(19.1, M-6)** Đăng nhập bằng OTP: gửi mã `login` tới SĐT; luôn 202 cùng hình dạng (số không có tài khoản/không đủ điều kiện → challenge mồi, không gửi) | public | rate limit SĐT+IP (như register) | OtpLoginStartRequest | 202 OtpChallenge | VALIDATION_FAILED, RATE_LIMITED | — | — | 02 (đăng nhập OTP) |
| POST | `/auth/login` | Đăng nhập mật khẩu | public | khóa (tài khoản, IP) + throttle tài khoản + giới hạn IP | LoginRequest | 200 TokenResponse | INVALID_CREDENTIALS, FORBIDDEN (tạm ngưng), ACCOUNT_LOCKED, RATE_LIMITED | — | — | 02 |
| POST | `/auth/refresh` | Đổi refresh token (cookie) lấy access token mới; rotation + reuse detection | cookie | cookie hợp lệ + Origin + X-Requested-With | — | 200 AccessTokenResponse | SESSION_REVOKED, UNAUTHENTICATED, FORBIDDEN (CSRF), RATE_LIMITED | — | — | (toàn app) |
| POST | `/auth/logout` | Thu hồi phiên hiện tại, xóa cookie | user | chính user | — | 204  | — | — | — | 20 |
| GET | `/auth/sessions` | Danh sách phiên đăng nhập | user | chính user | — | 200 SessionList | — | — | — | 21 (mở rộng) |
| DELETE | `/auth/sessions/{sessionId}` | Thu hồi một phiên | user | phiên của chính user | — | 204  | NOT_FOUND | — | — | 21 (mở rộng) |
| POST | `/auth/sessions/revoke-others` | Đăng xuất mọi thiết bị khác | user | chính user | — | 204  | — | — | — | 21 (mở rộng) |
| POST | `/auth/recovery/start` | Bắt đầu khôi phục mật khẩu (luôn 202) | public | rate limit | RecoveryStartRequest | 202 OtpChallenge | RATE_LIMITED | — | — | 02 (quên mật khẩu) |
| POST | `/auth/recovery/complete` | Đặt mật khẩu mới bằng OTP; thu hồi mọi phiên | public | challenge recovery hợp lệ | RecoveryCompleteRequest | 204  | OTP_INVALID, OTP_EXPIRED, VALIDATION_FAILED | — | — | 02 (quên mật khẩu) |
| PUT | `/me/password` | Đổi mật khẩu; thu hồi các phiên khác | user | chính user + mật khẩu hiện tại | ChangePasswordRequest | 204  | INVALID_CREDENTIALS, VALIDATION_FAILED, RATE_LIMITED (5 lần sai/15 phút — không khóa đăng nhập) | — | — | 21 |

> **Phase 20 — khác biệt so với bảng thiết kế:** `POST /me/deletion-request` nhận body `{ currentPassword }` (xác nhận gần đây) và **không** dùng `Idempotency-Key` (BD-33); trả `DeletionRequest { id, status: 'pending', scheduledFor }` — chỉ là yêu cầu, chưa xóa dữ liệu. Thêm `GET /me/health-profile` và `GET /me/medical-history` (đọc lại của chính chủ; `MedicalHistory.declaration`). `PATCH /me` nhận `locale` `vi|en|vi-VN|en-US` (lưu `vi-VN`/`en-US`), `onboardingCompleted: true`. `PUT /me/consents/{purpose}` nhận thêm `source` tùy chọn (`onboarding|settings`). Lỗi 409 `CONFLICT` cho: email đã dùng, phiên bản văn bản đồng thuận đã đổi/chưa có văn bản duyệt, yêu cầu xóa trùng. `CONSENT_LOCKED` chưa phát sinh (cần Phase 23).

> **Nguồn sự thật cho endpoint đã triển khai** là `openapi.yaml` (operation có `x-implemented: true`), được kiểm chứng bằng kiểm thử hợp đồng (BD-27). Bảng trên là tóm tắt; khi lệch, `openapi.yaml` + test thắng. `GET /me` (chỉ đọc) và `/healthz`, `/readyz` cũng đã triển khai.

### 6.2 `identity`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/me` | Hồ sơ tài khoản của tôi | user | chính user | — | 200 Me | — | — | — | 20, 05, 04 |
| PATCH | `/me` | Cập nhật hồ sơ cơ bản / hoàn tất onboarding | user | chính user | MePatch | 200 Me | VALIDATION_FAILED | — | — | 02c, 02f, 20 |
| POST | `/me/deletion-request` | Yêu cầu xóa tài khoản (hoãn 30 ngày) | user | chính user | — | 202 DeletionRequest | CONFLICT | I | — | 21 |

### 6.3 `health-profile`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/health-profile` | Thông tin nền sức khỏe | user | self, hoặc `vitals` (tiền sử cần `records`) | — | 200 HealthProfile | PERMISSION_DENIED, NOT_FOUND | A | — | 05, 13c |
| PUT | `/me/health-profile` | Lưu thông tin nền (onboarding 02d) | user | chính user | HealthProfileUpdate | 200 HealthProfile | VALIDATION_FAILED | — | — | 02d |
| GET | `/members/{memberId}/medical-history` | Tiền sử bệnh, dị ứng, tiền sử gia đình | user | self hoặc `records` | — | 200 MedicalHistory | PERMISSION_DENIED, NOT_FOUND | A | — | 05, 13c |
| PUT | `/me/medical-history` | Thay toàn bộ danh sách tiền sử tự khai (02e) | user | chính user | MedicalHistoryUpdate | 200 MedicalHistory | VALIDATION_FAILED | — | — | 02e |

### 6.4 `health-data`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/vitals/latest` | Giá trị mới nhất mỗi chỉ số (+baseline) | user | self hoặc `vitals` | — | 200 LatestVitals | PERMISSION_DENIED, NOT_FOUND | A | metrics | 04, 05, 06*, 07, 08, 11, 12, 72 |
| GET | `/members/{memberId}/vitals/{metric}/series` | Chuỗi theo thời gian (raw/hour/day tự chọn theo khoảng) | user | self hoặc `vitals` | — | 200 Series | PERMISSION_DENIED, NOT_FOUND, VALIDATION_FAILED, RANGE_TOO_LARGE | A | from, to, resolution | 05, 06–06e, 10 |
| GET | `/members/{memberId}/baselines` | Baseline cá nhân (provisional, có method/version) | user | self hoặc `vitals` | — | 200 Baselines | PERMISSION_DENIED, NOT_FOUND | A | — | 06* |
| GET | `/members/{memberId}/measurements` | Danh sách số đo (lọc nguồn, chỉ số) | user | self hoặc `vitals` | — | 200 MeasurementPage | PERMISSION_DENIED, NOT_FOUND | PA | metric, source, from, to, cursor, limit | 06*, 71 |
| POST | `/members/{memberId}/measurements` | Nhập tay một số đo | user | self; caregiver cần `vitals` read_write [CẦN XÁC NHẬN] | ManualMeasurementCreate | 201 Measurement | VALIDATION_FAILED, OUT_OF_TECHNICAL_RANGE, PERMISSION_DENIED, IDEMPOTENCY_KEY_REUSED | I | — | 71 |
| PATCH | `/measurements/{measurementId}` | Sửa số đo nhập tay (lưu revision) | user | người tạo/subject; chỉ source=manual | ManualMeasurementPatch | 200 Measurement | VALIDATION_FAILED, OUT_OF_TECHNICAL_RANGE, NOT_EDITABLE, NOT_FOUND, PERMISSION_DENIED | — | — | 71 |
| DELETE | `/measurements/{measurementId}` | Xóa mềm số đo nhập tay | user | người tạo/subject; chỉ source=manual | — | 204  | NOT_EDITABLE, NOT_FOUND, PERMISSION_DENIED | — | — | 71 |
| POST | `/ingest/batches` | Nhận lô dữ liệu thiết bị qua app (idempotent theo batchId) | user | thiết bị đang gán cho subject của người gọi + consent device_data | IngestBatch | 200 IngestResult | DEVICE_NOT_ASSIGNED, CONSENT_REQUIRED, PAYLOAD_TOO_LARGE, VALIDATION_FAILED, RATE_LIMITED | — | — | (nền: 19, 03b) |

### 6.5 `devices`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/devices` | Thiết bị của tôi và của người thân có `device` | user | self + lọc theo `device` | — | 200 DeviceList | — | — | memberId | 19, 19a, 19b, 20 |
| POST | `/devices/pairings` | Gán thiết bị cho subject sau khi app ghép BLE | user | self (gán cho người khác: [CẦN XÁC NHẬN]) | PairingRequest | 201 Device | DEVICE_ALREADY_ASSIGNED, DEVICE_UNKNOWN, VALIDATION_FAILED | I | — | 03b, 19 |
| PATCH | `/devices/{deviceId}` | Đổi tên thiết bị | user | người gán/subject | DevicePatch | 200 Device | NOT_FOUND | — | — | 19 |
| DELETE | `/devices/{deviceId}/assignment` | Gỡ gán thiết bị (kết thúc assignment) | user | người gán/subject | — | 204  | NOT_FOUND | — | — | 19 |
| GET | `/devices/{deviceId}/diagnostics` | Lịch sử báo cáo trạng thái do app gửi | user | subject hoặc `device` | — | 200 DeviceDiagnostics | NOT_FOUND, PERMISSION_DENIED | — | — | 19a |
| GET | `/devices/{deviceId}/firmware` | Phiên bản firmware hiện tại/mới nhất | user | subject hoặc `device` | — | 200 FirmwareInfo | NOT_FOUND | — | — | 19b |
| POST | `/devices/{deviceId}/status-reports` | App báo cáo pin/kết nối/cảm biến/kết quả hiệu chuẩn/cập nhật | user | subject của thiết bị (app của chủ) | DeviceStatusReport | 202  | DEVICE_NOT_ASSIGNED, VALIDATION_FAILED | — | — | 19, 19a, 19b |

### 6.6 `family`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/family/members` | Thành viên (tôi + người tôi chăm sóc), đã redact theo scope | user | quan hệ active + scope | — | 200 FamilyMemberList | — | — | — | 04, 09, 11, 13c, 20, PersonSwitcher |
| GET | `/family/members/{memberId}` | Chi tiết một thành viên | user | quan hệ active | — | 200 FamilyMember | NOT_FOUND | A | — | 10, 12, 12c |
| DELETE | `/family/members/{memberId}` | Gỡ quan hệ (thu hồi grant liên quan) | user | một trong hai bên của quan hệ | — | 204  | NOT_FOUND | — | — | 12 |
| POST | `/family/invitations` | Mời người thân qua số điện thoại | user | chính user | InvitationCreate | 202 Invitation | VALIDATION_FAILED, RATE_LIMITED, LIMIT_REACHED | I | — | 12a |
| GET | `/family/invitations` | Lời mời đã gửi/đã nhận | user | chính user | — | 200 InvitationList | — | — | — | 12a, 12b |
| POST | `/family/invitations/{invitationId}/accept` | Chấp nhận lời mời | user | người nhận lời mời | InvitationAccept | 200 FamilyMember | INVITATION_EXPIRED, NOT_FOUND, CONFLICT | — | — | 12b |
| POST | `/family/invitations/{invitationId}/decline` | Từ chối lời mời | user | người nhận lời mời | — | 204  | NOT_FOUND | — | — | 12b |
| GET | `/care-tasks` | Việc chăm sóc (lọc theo member) | user | self hoặc `summary` của member | — | 200 CareTaskList | PERMISSION_DENIED | — | memberId, status | 04, 12d |
| POST | `/care-tasks` | Tạo việc chăm sóc | user | `summary` của member | CareTaskCreate | 201 CareTask | VALIDATION_FAILED, PERMISSION_DENIED | — | — | 12d |
| PATCH | `/care-tasks/{taskId}` | Sửa / đánh dấu xong | user | `summary` của member | CareTaskPatch | 200 CareTask | NOT_FOUND, PERMISSION_DENIED | — | — | 04, 12d |
| DELETE | `/care-tasks/{taskId}` | Xóa việc | user | người tạo | — | 204  | NOT_FOUND | — | — | 12d |
| POST | `/members/{memberId}/nudges` | Nhắc người thân đo/uống thuốc | user | quan hệ active + `summary` | NudgeCreate | 202 Nudge | RATE_LIMITED, PERMISSION_DENIED | — | — | 11 |

### 6.7 `access`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/access` | Quyền hiện tại của người gọi với subject | user | self hoặc quan hệ active | — | 200 AccessSummary | NOT_FOUND | — | — | ScreenGate (mọi màn có memberId) |
| GET | `/family/members/{memberId}/permissions` | Subject chia sẻ gì với tôi (chỉ đọc) | user | quan hệ active | — | 200 AccessSummary | NOT_FOUND | — | — | 12c, 18, 21a |
| GET | `/me/grants` | Những người/cơ sở tôi đang chia sẻ dữ liệu | user | chính subject | — | 200 GrantList | — | — | — | 12c (chế độ chủ dữ liệu), 21a |
| PUT | `/me/grants/users/{granteeUserId}` | Đặt scope chia sẻ cho một người thân | user | chính subject; grantee có quan hệ active | GrantUpdate | 200 Grant | VALIDATION_FAILED, NOT_FOUND, CONSENT_REQUIRED | — | — | 12c |
| POST | `/me/grants/users/{granteeUserId}/preset` | Áp dụng preset | user | chính subject | PresetApply | 200 Grant | VALIDATION_FAILED, NOT_FOUND, CONSENT_REQUIRED | — | — | 12c |
| DELETE | `/me/grants/{grantId}` | Thu hồi grant ngay | user | chính subject | — | 204  | NOT_FOUND | — | — | 12c, 21a |
| POST | `/members/{memberId}/access-requests` | Xin thêm quyền | user | quan hệ active | AccessRequestCreate | 201 AccessRequest | CONFLICT, VALIDATION_FAILED, RATE_LIMITED | — | — | PermissionDenied, 12c |
| GET | `/access-requests` | Yêu cầu quyền gửi đến tôi / tôi đã gửi | user | chính user | — | 200 AccessRequestList | — | — | direction, status | PermissionDenied, 22 |
| POST | `/access-requests/{requestId}/approve` | Chấp nhận (tạo/mở rộng grant) | user | subject của yêu cầu | AccessRequestApprove | 200 Grant | NOT_FOUND, CONFLICT | — | — | 22, 12c |
| POST | `/access-requests/{requestId}/decline` | Từ chối | user | subject của yêu cầu | — | 204  | NOT_FOUND, CONFLICT | — | — | 22 |
| GET | `/me/data-requests` | Yêu cầu dữ liệu từ cơ sở y tế | user | chính subject | — | 200 DataRequestList | — | — | status | 21a, 69, 70 |
| POST | `/data-requests/{requestId}/respond` | Đồng ý (một phần) / từ chối | user | chính subject | DataRequestResponse | 200 DataRequest | NOT_FOUND, CONFLICT, REQUEST_EXPIRED | I | — | 70 |
| GET | `/me/provider-connections` | Cơ sở y tế đang được chia sẻ | user | chính subject | — | 200 ProviderConnectionList | — | — | — | 21a, 69 |
| GET | `/resources/{kind}/{resourceId}/owner` | Chủ sở hữu tài nguyên (cho deep link) | user | người gọi có ít nhất một scope với chủ | — | 200 ResourceOwner | NOT_FOUND | — | — | ScreenGate (10, 18a, 15e, 75) |

### 6.8 `consent`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/me/consents` | Trạng thái đồng thuận theo mục đích | user | chính user | — | 200 ConsentList | — | — | — | 20, 21a, 03 |
| PUT | `/me/consents/{purpose}` | Cấp/rút đồng thuận một mục đích | user | chính user | ConsentUpdate | 200 Consent | CONSENT_LOCKED, VALIDATION_FAILED | — | — | 21a, 03a |
| GET | `/me/consents/history` | Lịch sử đồng thuận | user | chính user | — | 200 ConsentHistoryPage | — | P | cursor, limit | 21a |
| GET | `/me/access-log` | Ai đã truy cập dữ liệu của tôi | user | chính subject | — | 200 AccessLogPage | — | P | from, to, cursor, limit | 21b |

### 6.9 `alerts`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/alerts` | Cảnh báo của tôi và người tôi có `alerts` | user | lọc SQL theo visibleSubjects(`alerts`) | — | 200 AlertPage | — | P | memberId, state, severity, cursor, limit | 09, 12 |
| GET | `/alerts/{alertId}` | Chi tiết cảnh báo | user | subject hoặc `alerts` | — | 200 Alert | NOT_FOUND, PERMISSION_DENIED | A | — | 10 |
| PATCH | `/alerts/{alertId}` | Chuyển trạng thái xử lý | user | subject hoặc `alerts` [CẦN XÁC NHẬN] | AlertPatch | 200 Alert | INVALID_STATE_TRANSITION, NOT_FOUND, PERMISSION_DENIED | — | — | 10 |
| POST | `/alerts/{alertId}/read` | Đánh dấu đã đọc (theo người nhận) | user | người nhận | — | 204  | NOT_FOUND | — | — | 10 |

### 6.10 `emergency`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| POST | `/emergency/events` | Tạo sự kiện SOS (countdown) | user | chính user | EmergencyCreate | 201 EmergencyEvent | CONFLICT | I | — | 13 |
| GET | `/emergency/events/current` | Sự kiện đang mở của tôi hoặc người tôi có `sos` | user | self / `sos` | — | 200 EmergencyEvent | NOT_FOUND | — | memberId | 13, 13a, 13b, 74 |
| GET | `/emergency/events/{eventId}` | Chi tiết sự kiện + timeline | user | subject hoặc `sos` | — | 200 EmergencyEvent | NOT_FOUND | A | — | 13b, 74 |
| POST | `/emergency/events/{eventId}/activate` | Kích hoạt (hết countdown hoặc bấm ngay) | user | subject | — | 200 EmergencyEvent | INVALID_STATE_TRANSITION, NOT_FOUND | I | — | 13a |
| POST | `/emergency/events/{eventId}/cancel` | Hủy SOS | user | subject | — | 200 EmergencyEvent | INVALID_STATE_TRANSITION, NOT_FOUND | — | — | 13a |
| POST | `/emergency/events/{eventId}/resolve` | Kết thúc sự kiện | user | subject (người thân `sos`: [CẦN XÁC NHẬN]) | EmergencyResolve | 200 EmergencyEvent | INVALID_STATE_TRANSITION, NOT_FOUND | — | — | 13b, 74 |
| PUT | `/emergency/events/{eventId}/location` | Cập nhật vị trí khi sự kiện active | user | subject + consent emergency_location | LocationUpdate | 204  | CONSENT_REQUIRED, INVALID_STATE_TRANSITION | — | — | 13a, 13b |
| GET | `/members/{memberId}/medical-card` | Thẻ y tế khẩn cấp | user | self hoặc `sos` (tiền sử cần `records`) | — | 200 MedicalCard | PERMISSION_DENIED, NOT_FOUND | A | — | 13, 13c |
| GET | `/me/emergency-contacts` | Liên hệ khẩn cấp | user | chính user | — | 200 EmergencyContactList | — | — | — | 13c, 20 |
| PUT | `/me/emergency-contacts` | Thay danh sách liên hệ khẩn cấp (≤ 5) | user | chính user | EmergencyContactList | 200 EmergencyContactList | VALIDATION_FAILED | — | — | 13c, 20 |

### 6.11 `notifications`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/notifications` | Hộp thư thông báo (lọc theo quyền tại thời điểm đọc) | user | người nhận + scope về subject | — | 200 NotificationPage | — | P | unread, cursor, limit | 22 |
| GET | `/notifications/unread-count` | Số chưa đọc (chuông AppHeader) | user | người nhận | — | 200 UnreadCount | — | — | — | AppHeader |
| POST | `/notifications/{notificationId}/read` | Đánh dấu đã đọc | user | người nhận | — | 204  | NOT_FOUND | — | — | 22 |
| POST | `/notifications/read-all` | Đánh dấu tất cả (thấy được) đã đọc | user | người nhận | — | 204  | — | — | — | 22 |
| GET | `/me/notification-preferences` | Tùy chọn thông báo (mở rộng) | user | chính user | — | 200 NotificationPreferences | — | — | — | 21 |
| PUT | `/me/notification-preferences` | Lưu tùy chọn thông báo (mở rộng) | user | chính user | NotificationPreferences | 200 NotificationPreferences | VALIDATION_FAILED | — | — | 21 |
| PUT | `/me/push-tokens/{token}` | Đăng ký push token (mở rộng) | user | chính user | PushTokenRegister | 204  | VALIDATION_FAILED | — | — | (native) |

### 6.12 `care-directory`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/providers` | Tìm cơ sở y tế | user | đã đăng nhập | — | 200 ProviderPage | — | P | q, type, department, lat, lng, cursor, limit | 04, 14, 15, 15a, 69 |
| GET | `/providers/{providerId}` | Chi tiết cơ sở y tế | user | đã đăng nhập | — | 200 Provider | NOT_FOUND | — | — | 15a, 15b |
| GET | `/doctors` | Tìm bác sĩ | user | đã đăng nhập | — | 200 DoctorPage | — | P | providerId, specialty, q, cursor, limit | 04, 14, 15b, 15c |
| GET | `/doctors/{doctorId}` | Chi tiết bác sĩ | user | đã đăng nhập | — | 200 Doctor | NOT_FOUND | — | — | 15c, 15e, 75 |
| GET | `/doctors/{doctorId}/availability` | Khung giờ trống (nếu đối tác cung cấp) | user | đã đăng nhập | — | 200 Availability | NOT_FOUND | — | from, to | 15c, 15d |

### 6.13 `appointments`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/appointments` | Lịch hẹn của tôi và người tôi có `appointments` | user | lọc theo visibleSubjects(`appointments`) | — | 200 AppointmentPage | — | P | memberId, status, from, to, cursor, limit | 04, 12, 14, 15d, 15f, 75 |
| POST | `/appointments` | Gửi yêu cầu đặt lịch (status pending) | user | self; cho người khác cần `appointments` read_write [CẦN XÁC NHẬN] | AppointmentCreate | 201 Appointment | SLOT_TAKEN, SLOT_UNAVAILABLE, VALIDATION_FAILED, PERMISSION_DENIED, IDEMPOTENCY_KEY_REUSED | I | — | 15c, 15e |
| GET | `/appointments/{appointmentId}` | Chi tiết lịch hẹn | user | subject hoặc `appointments` | — | 200 Appointment | NOT_FOUND | A | — | 15e, 75 |
| PATCH | `/appointments/{appointmentId}` | Đổi lịch | user | người đặt/subject | AppointmentReschedule | 200 Appointment | SLOT_TAKEN, INVALID_STATE_TRANSITION, NOT_FOUND | I | — | 15d |
| POST | `/appointments/{appointmentId}/cancel` | Hủy lịch | user | người đặt/subject | AppointmentCancel | 200 Appointment | INVALID_STATE_TRANSITION, NOT_FOUND | — | — | 15f |
| GET | `/appointments/{appointmentId}/follow-up` | Hướng dẫn sau khám | user | subject hoặc `appointments` | — | 200 FollowUp | NOT_FOUND | A | — | 75 |

### 6.14 `medications`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/medications` | Danh sách thuốc | user | self hoặc `meds` | — | 200 MedicationList | PERMISSION_DENIED, NOT_FOUND | A | active | 11, 66, 68, 13c |
| POST | `/members/{memberId}/medications` | Thêm thuốc | user | self; người khác cần `meds` read_write [CẦN XÁC NHẬN] | MedicationCreate | 201 Medication | VALIDATION_FAILED, PERMISSION_DENIED | I | — | 67 |
| PATCH | `/medications/{medicationId}` | Sửa / ngừng thuốc | user | như POST | MedicationPatch | 200 Medication | NOT_FOUND, PERMISSION_DENIED | — | — | 66 |
| GET | `/members/{memberId}/dose-events` | Liều theo ngày | user | self hoặc `meds` | — | 200 DoseEventList | PERMISSION_DENIED | A | date, from, to | 12, 66, 68 |
| PATCH | `/dose-events/{doseEventId}` | Ghi nhận đã uống/bỏ qua | user | self hoặc `meds` read_write | DoseEventPatch | 200 DoseEvent | NOT_FOUND, INVALID_STATE_TRANSITION | — | — | 66 |
| GET | `/members/{memberId}/medication-adherence` | Tỷ lệ tuân thủ (tính khi đọc) | user | self hoặc `meds` | — | 200 Adherence | PERMISSION_DENIED | A | from, to | 66, 68 |

### 6.15 `records`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/records` | Hồ sơ y tế | user | self hoặc `records` | — | 200 HealthRecordPage | PERMISSION_DENIED, NOT_FOUND | PA | type, cursor, limit | 05, 18 |
| GET | `/records/{recordId}` | Chi tiết hồ sơ | user | subject hoặc `records` | — | 200 HealthRecord | NOT_FOUND | A | — | 18a |
| POST | `/members/{memberId}/records/uploads` | Xin presigned URL tải lên | user | self (người khác: `records` read_write [CẦN XÁC NHẬN]) | UploadRequest | 201 UploadTicket | UNSUPPORTED_MEDIA_TYPE, PAYLOAD_TOO_LARGE, RATE_LIMITED | — | — | 18b |
| POST | `/members/{memberId}/records` | Tạo hồ sơ từ tệp đã tải lên | user | như uploads | RecordCreate | 201 HealthRecord | FILE_NOT_UPLOADED, VALIDATION_FAILED | I | — | 18b |
| GET | `/records/{recordId}/file` | URL tải tệp 60 s (chỉ khi scan clean) | user | subject hoặc `records` | — | 200 FileLink | FILE_NOT_READY, FILE_BLOCKED, NOT_FOUND | A | — | 18a |

### 6.16 `reports`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/reports/personal` | Báo cáo cá nhân (tính tại chỗ, không lưu) | user | chính user | — | 200 Report | — | — | from, to | 18c, 72 |
| GET | `/reports/family` | Báo cáo gia đình theo scope người xem | user | scope hiện có; phần thiếu nằm trong `excluded` | — | 200 Report | — | A | from, to | 73 |
| POST | `/reports` | Tạo snapshot báo cáo (để chia sẻ) | user | như GET tương ứng | ReportCreate | 201 Report | VALIDATION_FAILED | I | — | 18c |
| GET | `/reports/{reportId}` | Đọc snapshot | user | người tạo | — | 200 Report | NOT_FOUND | — | — | 18c |
| POST | `/reports/{reportId}/shares` | Chia sẻ có hạn | user | người tạo; người nhận có quan hệ/kết nối | ShareCreate | 201 Share | VALIDATION_FAILED, NOT_FOUND | I | — | 18c |
| GET | `/reports/shares` | Các chia sẻ của tôi | user | người tạo | — | 200 ShareList | — | — | — | 18c |
| DELETE | `/reports/shares/{shareId}` | Thu hồi chia sẻ | user | người tạo | — | 204  | NOT_FOUND | — | — | 18c |
| GET | `/reports/shared/{token}` | Xem báo cáo qua link (snapshot) | share | token hợp lệ, chưa hết hạn/thu hồi | — | 200 Report | SHARE_EXPIRED, NOT_FOUND, RATE_LIMITED | — | — | (ngoài app) |

### 6.17 `programs`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/programs` | Danh mục chương trình (chỉ nội dung approved ở prod) | user | đã đăng nhập | — | 200 ProgramList | — | — | — | 16, 17 |
| GET | `/programs/{programId}` | Chi tiết chương trình | user | đã đăng nhập | — | 200 ProgramDetail | NOT_FOUND | — | — | 17a |
| POST | `/programs/{programId}/enrollments` | Ghi danh (cần xác nhận đồng ý của subject) | user | self; cho người khác: [CẦN XÁC NHẬN] | EnrollmentCreate | 201 Enrollment | CONFLICT, CONSENT_REQUIRED, NOT_FOUND | I | — | 17a |
| GET | `/program-enrollments` | Chương trình đang tham gia | user | self hoặc `summary` | — | 200 EnrollmentList | — | — | memberId, status | 16, 17, 17b |
| GET | `/program-enrollments/{enrollmentId}` | Tiến độ ghi danh | user | self hoặc `summary` | — | 200 Enrollment | NOT_FOUND | — | — | 17b |
| PATCH | `/program-enrollments/{enrollmentId}/actions/{actionId}` | Đánh dấu hành động tuần | user | subject | EnrollmentActionPatch | 200 Enrollment | NOT_FOUND | — | — | 17b |
| GET | `/members/{memberId}/goals` | Mục tiêu | user | self hoặc `summary` | — | 200 GoalList | PERMISSION_DENIED | — | status | 16 |
| POST | `/members/{memberId}/goals` | Tạo mục tiêu | user | self | GoalCreate | 201 Goal | VALIDATION_FAILED | I | — | 16a |
| PATCH | `/goals/{goalId}` | Sửa/lưu trữ mục tiêu | user | subject | GoalPatch | 200 Goal | NOT_FOUND | — | — | 16 |
| POST | `/goals/{goalId}/check-ins` | Ghi tiến độ | user | subject | CheckInCreate | 201 CheckIn | NOT_FOUND, VALIDATION_FAILED | I | — | 16 |
| GET | `/members/{memberId}/goals/weekly-summary` | Tổng kết tuần | user | self hoặc `summary` | — | 200 WeeklySummary | PERMISSION_DENIED | — | weekStart | 16 |

### 6.18 `ai`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/insights/latest` | Insight văn bản gần nhất (không chẩn đoán) | user | self hoặc `insights`; consent ai_analysis của subject | — | 200 Insight | PERMISSION_DENIED, NOT_FOUND | A | — | 04, 12 |
| POST | `/ai/conversations` | Mở hội thoại trợ lý | user | chính user; memberId khác cần `vitals`+`insights` | ConversationCreate | 201 Conversation | PERMISSION_DENIED, CONSENT_REQUIRED | — | — | 08 |
| GET | `/ai/conversations/{conversationId}/messages` | Tin nhắn | user | chủ hội thoại | — | 200 AiMessagePage | NOT_FOUND | P | cursor, limit | 08a |
| POST | `/ai/conversations/{conversationId}/messages` | Gửi tin nhắn, nhận trả lời (guardrail) | user | chủ hội thoại | MessageCreate | 201 AiMessage | AI_UNAVAILABLE, RATE_LIMITED, VALIDATION_FAILED, NOT_FOUND | I | — | 08, 08a |
| DELETE | `/ai/conversations/{conversationId}` | Xóa hội thoại | user | chủ hội thoại | — | 204  | NOT_FOUND | — | — | 08a |

### 6.19 `risk`

| Method | Path | Mục đích | Auth | Phân quyền | Request | Response | Lỗi | Cờ | Query | Màn hình |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/members/{memberId}/risk-assessment` | Đánh giá nguy cơ mới nhất; `not_available` khi chưa có model được duyệt | user | self hoặc `insights`; consent ai_analysis | — | 200 RiskAssessment | PERMISSION_DENIED, NOT_FOUND | A | — | 05, 07, 07a |
| GET | `/members/{memberId}/risk-assessment/history` | Lịch sử đánh giá | user | self hoặc `insights` | — | 200 RiskHistory | PERMISSION_DENIED | A | — | 07a |

## 7. Tổng kết

- 133 endpoint trên 117 path, 145 schema (đếm từ bảng nguồn).
- Endpoint đánh dấu "(mở rộng)" ở cột màn hình không cần cho MVP.
- Mọi chỗ ghi [CẦN XÁC NHẬN] là quyết định nghiệp vụ đang mở (BACKEND_DECISIONS §Open).

## Phase 21 — ghi chú triển khai
- Thêm `DELETE /family/invitations/{id}` và `POST /access-requests/{id}/cancel`; bỏ body của `…/accept` (BD-38); `Me.emailVerified` luôn `false`; `AccessRequest.status` thêm `expired`; `DataRequest.windowDays`; `Problem.purpose` (403 `CONSENT_REQUIRED`).
- Lỗi theo RFC 9457: 404 đồng nhất cho người lạ; 403 `PERMISSION_DENIED{memberId, scope}`; 410 cho lời mời/yêu cầu hết hạn; 409 cho chuyển trạng thái không hợp lệ/trùng; 429 có `Retry-After`. `POST /family/invitations` và `POST /data-requests/{id}/respond` dùng `Idempotency-Key`.
- Nguồn sự thật hợp đồng: `openapi.yaml` (đồng bộ từ zod bằng `npm run openapi:sync`).

## Phase 22 — ghi chú triển khai (8 operation `x-implemented`, tổng 57)

| Operation | Thành công | Lỗi đặc thù |
|---|---|---|
| `POST /members/{memberId}/measurements` | 201 `Measurement`; **`Idempotency-Key` bắt buộc** | 422 `VALIDATION_FAILED`/`OUT_OF_TECHNICAL_RANGE` (`errors[{path,message=code}]`), 403/404 theo AccessPolicy, 422 `IDEMPOTENCY_KEY_REUSED` (cùng khóa, nội dung khác), 409 `IDEMPOTENCY_IN_PROGRESS` (cùng khóa đang xử lý) |
| `GET /members/{memberId}/measurements` | 200 phân trang con trỏ (`limit` ≤ 100, mới nhất trước) | 422 con trỏ/khoảng sai |
| `PATCH /measurements/{id}` | 200 | 409 `NOT_EDITABLE` (dòng thiết bị / nhịp tim đi kèm), 404 (không phải của bạn / không tồn tại — không phân biệt) |
| `DELETE /measurements/{id}` | 204 (xóa mềm) | như trên |
| `GET /members/{memberId}/vitals/latest[?metrics=a,b]` | 200 `{memberId, items[], lastSyncAt}` — chỉ các metric/biến thể **có dữ liệu** | 422 metric lạ |
| `GET /members/{memberId}/vitals/{metric}/series?from&to&resolution&variant` | 200 `{points[{t,avg,min,max,avg2,sum,last,count,manualCount,poorCount,quality?}], coverage, unit, timeZone, variant, resolution}` | 422 `RANGE_TOO_LARGE`, độ phân giải không hỗ trợ (giấc ngủ chỉ `day`), biến thể mơ hồ/không hợp lệ |
| `GET /members/{memberId}/baselines` | 200 `{items[{metric, variant, status, reason, baseline|null, sampleDays, sampleCount, minDays, provisional, method, windowStart, windowEnd}]}` | — |
| `POST /ingest/batches` | 200 `{batchId, accepted, duplicates, rejected[{clientRecordId, code}]}` (`Retry-After` ở 429) | 403 `DEVICE_NOT_ASSIGNED` (mặc định)/`CONSENT_REQUIRED`, 413 > 500 bản ghi, 422 `IDEMPOTENCY_KEY_REUSED` (cùng `batchId` khác nội dung), 429 |

Mã `code` theo bản ghi (ingest) và theo trường (nhập tay): `OUT_OF_TECHNICAL_RANGE, INVALID_VALUE, UNSUPPORTED_UNIT, SOURCE_NOT_ALLOWED, MANUAL_NOT_ALLOWED, TIMESTAMP_IN_FUTURE, TIMESTAMP_TOO_OLD, INTERVAL_REQUIRED, INTERVAL_INVALID, VARIANT_REQUIRED, VARIANT_NOT_ALLOWED, IDEMPOTENCY_CONFLICT`. Phản hồi từ chối **không chứa giá trị đo**. Chủ thể luôn lấy từ path (`me` hoặc id đã được `AccessPolicy` cho phép) — body không có `userId`/`subject`/`source`/`verification` (schema strict, 422).

Trạng thái giao diện: *đang tải/trống/thiếu/cũ/bị từ chối/validation* ánh xạ ở `FRONTEND_API_MAPPING.md` §3.4.

## Phase 24 — ghi chú triển khai (21 operation `x-implemented` mới, tổng 78)

- **Alerts (4):** `GET /alerts`, `GET /alerts/{id}`, `PATCH /alerts/{id}` (chỉ chủ; 409 `INVALID_STATE_TRANSITION`), `POST /alerts/{id}/read` (204).
- **Emergency (11):** `POST /emergency/events` (201, `Idempotency-Key`, 409 nếu đã có sự kiện mở, 422 `trigger:'device'`), `GET /emergency/events/current`, `GET /emergency/events/{id}`, `POST …/activate` (200, `Idempotency-Key`), `POST …/cancel`, `POST …/resolve`, `POST …/acknowledge` (**cộng thêm**, BD-57), `PUT …/location` (204; 403 `CONSENT_REQUIRED`), `GET /members/{id}/medical-card`, `GET|PUT /me/emergency-contacts`.
- **Notifications (6):** `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/{id}/read` (204), `POST /notifications/read-all` (204), `GET|PUT /me/notification-preferences`.
- **Chưa triển khai:** `PUT /me/push-tokens/{token}` (không có nhà cung cấp push; vẫn không `x-implemented`).
- Lỗi theo RFC 9457 (`application/problem+json`): 401, 403 `PERMISSION_DENIED{memberId,scope}`/`CONSENT_REQUIRED`, 404 (id không tồn tại **và** id của người khác — cùng phản hồi), 409 `CONFLICT`/`INVALID_STATE_TRANSITION`, 422 `errors[]`. Mọi trao đổi của test tích hợp được kiểm với `openapi.yaml`; mỗi operation `x-implemented` có ít nhất một phản hồi 2xx đã xác minh.
- Không có operation nào tuyên bố gửi SMS/push thật hay điều phối cấp cứu: `dispatchStatus` là hằng `not_supported`; `recipients[].channels[].status` có thể là `not_supported`.

## Phase 25 — ghi chú triển khai (11 operation `x-implemented` mới, tổng 89)
- medications 3 (`GET|POST /members/{id}/medications`, `PATCH /medications/{id}`), dose-events 2 (`GET /members/{id}/dose-events`, `PATCH /dose-events/{id}`), adherence 1, records 5 (`GET|POST /members/{id}/records`, `GET /records/{id}`, `POST /members/{id}/records/uploads`, `GET /records/{id}/file`).
- Luồng 3 bước tải lên: `POST …/records/uploads` → `PUT` thẳng tới object storage (đúng `headers`, đúng số byte) → `POST …/records` `{fileId,…}` (có `Idempotency-Key`). Quét bất đồng bộ: hồ sơ mới ở `file.scanStatus = pending` cho tới khi sạch.
- Mã lỗi mới: `FILE_NOT_UPLOADED` (409), `FILE_NOT_READY` (409), `FILE_BLOCKED` (410), `STORAGE_UNAVAILABLE` (503), `LIMIT_REACHED` (409), 413/415 cho tệp. 429 có `Retry-After`.
- Sai khác so với thiết kế (BD-60…BD-62): không PATCH/DELETE hồ sơ; không lịch theo thứ; `missed` chỉ do hệ thống; adherence trả `rate: null` khi mẫu số 0 và `formula`.

## Phase 26 — quy ước bổ sung
- 31 operation `x-implemented` (tổng 120). Mã lỗi dùng: `SLOT_TAKEN` 409, `SLOT_UNAVAILABLE` 422, `SHARE_EXPIRED` 410, `RANGE_TOO_LARGE` 422, `LIMIT_REACHED` 409, `CONSENT_REQUIRED` 403, `INVALID_STATE_TRANSITION` 409.
- `GET /reports/shared/{token}` là **công khai** (`security: []`), `Cache-Control: no-store`, giới hạn tốc độ theo IP; `POST /reports/{id}/shares` **không** dùng `Idempotency-Key` (bí mật trả một lần).

## Phase 27 — AI
5 operation (tổng 125). `POST /ai/conversations` → 503 `AI_UNAVAILABLE` khi không có nhà cung cấp; tin nhắn dùng `Idempotency-Key`, 429 `RATE_LIMITED` (30/giờ), 409 `LIMIT_REACHED` (200 tin/hội thoại); `AiMessage` có thêm `generator {kind: static_safety|llm|test_adapter, version}` để UI không nhầm văn bản cố định với AI. Danh sách tin nhắn: mới nhất trước, phân trang con trỏ.

## Phase 28 — Nguy cơ
- `GET /members/{memberId}/risk-assessment`: 200 `RiskAssessment` (`available` | `not_available` | `insufficient_data` | `withheld_low_confidence` | `consent_required`; không có xác suất số; luôn có `disclaimer`); 401/403/404; **503 `RISK_ENGINE_UNAVAILABLE`** (+ `Retry-After`) khi engine quá hạn/không phản hồi/sai hợp đồng.
- `GET /members/{memberId}/risk-assessment/history`: 200 `{items}` (tối đa 50, mới nhất trước; rỗng khi thiếu consent); 401/403/404.
- Hợp đồng nội bộ tới FastAPI: `risk-engine.openapi.yaml` (không phải API công khai).
