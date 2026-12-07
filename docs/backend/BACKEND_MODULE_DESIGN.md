# BACKEND MODULE DESIGN (Phase 16)

> 26 nhóm nghiệp vụ trong yêu cầu được gom thành **21 module NestJS + 1 module hạ tầng (`files`) + shared kernel (`common`)**. Gom khi hai nhóm chia sẻ vòng đời dữ liệu và luôn thay đổi cùng nhau; tách khi có chủ sở hữu dữ liệu hoặc yêu cầu bảo mật khác nhau.
> Endpoint chi tiết: `API_DESIGN.md` / `openapi.yaml`. Bảng: `DATABASE_DESIGN.md`. Quyền: `AUTHORIZATION_MATRIX.md`.

## 1. Bảng gom nhóm

| # | Nhóm nghiệp vụ yêu cầu | Module | Lý do gom/tách |
|---|---|---|---|
| 1 | Authentication | `auth` | Bí mật (mật khẩu, OTP, refresh token) cô lập khỏi dữ liệu hồ sơ |
| 2 | Identity and Access Management | `identity` (danh tính, vai trò nền tảng) + `access` (quyết định truy cập) | Danh tính ít đổi; quyết định truy cập là lõi bảo mật dùng bởi mọi module |
| 3 | User Profile | `identity` | Cùng vòng đời với tài khoản |
| 4 | Health Profile | `health-profile` | Dữ liệu sức khỏe nhạy cảm, quyền khác hồ sơ tài khoản |
| 5 | Health Measurements | `health-data` | Khối lượng lớn, mô hình lưu trữ riêng |
| 6 | Device Management | `devices` | Vòng đời thiết bị khác người dùng (chuyển chủ, thay thế) |
| 7 | Family Management | `family` | Quan hệ người–người, lời mời |
| 8 | Family Sharing Permissions | `access` | Quyền chia sẻ là *grant* — cùng mô hình với quyền cho cơ sở y tế |
| 9 | Consent Management | `consent` | Sổ đồng thuận append-only, giá trị pháp lý, tách khỏi grant |
| 10 | Health Alerts | `alerts` | Engine quy tắc + trạng thái xử lý |
| 11 | Emergency SOS | `emergency` | Luồng an toàn cao, yêu cầu độ tin cậy riêng |
| 12 | Notifications | `notifications` | Hạ tầng gửi dùng chung |
| 13 | Healthcare Providers | `care-directory` | Danh bạ dữ liệu tham chiếu, cùng nguồn cập nhật |
| 14 | Doctors | `care-directory` | — |
| 15 | Appointments | `appointments` | Giao dịch đặt chỗ, chống trùng |
| 16 | Medication | `medications` | Thuốc + lịch + liều cùng vòng đời |
| 17 | Medication Adherence | `medications` | Tuân thủ là phép tính trên dose events — không cần bảng riêng |
| 18 | Health Records | `records` | Hồ sơ y tế có nguồn gốc/xác minh |
| 19 | File Management | `files` (hạ tầng) | Dùng chung cho records, reports; quét mã độc, URL ký |
| 20 | Health Reports | `reports` | Tổng hợp chỉ-đọc + chia sẻ có hạn |
| 21 | Prevention Programs | `programs` | — |
| 22 | Health Goals | `programs` | Mục tiêu và chương trình cùng màn hình (16/17), cùng chủ sở hữu |
| 23 | Care Tasks | `family` | Việc chăm sóc gắn quan hệ gia đình (màn 12d) |
| 24 | AI Insights | `ai` | Gateway LLM + insight |
| 25 | Stroke Risk Assessment | `risk` | Tách khỏi `ai`: phải tách LLM khỏi tính nguy cơ (AI_INTEGRATION_ARCHITECTURE §2) |
| 26 | Audit Logging | `audit` | Append-only, mọi module ghi |

## 2. Module Dependency Diagram

Mũi tên = "gọi public service của". Mọi module (trừ `common`, `audit`) đều phụ thuộc `access` và `audit`; để sơ đồ đọc được, hai cạnh này chỉ vẽ cho các module tiêu biểu.

```mermaid
flowchart LR
  common[[common<br/>errors, pagination, idempotency, clock, outbox]]
  auth --> identity
  auth --> notifications
  identity --> audit
  access --> identity
  access --> family
  access --> consent
  access --> audit
  family --> identity
  family --> notifications
  consent --> audit
  healthprofile[health-profile] --> access
  healthdata[health-data] --> access
  healthdata --> devices
  healthdata --> audit
  devices --> identity
  alerts --> healthdata
  alerts --> access
  alerts --> notifications
  emergency --> healthprofile
  emergency --> medications
  emergency --> access
  emergency --> notifications
  emergency --> consent
  appointments --> caredirectory[care-directory]
  appointments --> access
  appointments --> notifications
  medications --> access
  medications --> notifications
  records --> files
  records --> access
  reports --> healthdata
  reports --> medications
  reports --> appointments
  reports --> alerts
  reports --> files
  reports --> access
  programs --> access
  ai --> healthdata
  ai --> access
  ai --> consent
  risk --> healthdata
  risk --> healthprofile
  risk --> access
  risk --> consent
```

Quy tắc chống vòng phụ thuộc: `access` chỉ đọc quan hệ từ `family` qua interface `RelationshipReader`; `family` không gọi `access` (việc tạo grant khi chấp nhận lời mời phát sự kiện `family.relationship.activated` mà `access` lắng nghe).

## 3. Quy ước chung cho mọi module

- **Cấu trúc thư mục:** module nhỏ dùng cấu trúc **phẳng** (`src/modules/<name>/*.ts`, như `auth` ở Phase 19–19.1); chỉ tách `controllers/`, `application/`, `domain/`, `infrastructure/` khi module đủ lớn để cần. Không tái cấu trúc module đang chạy chỉ để theo quy ước thư mục (quyết định 19.1, audit L). Ranh giới thật được giữ bằng `index.ts` + lint `no-restricted-imports`.
- **Public interface:** chỉ những gì `index.ts` export; module khác không import file nội bộ (lint chặn).
- **Phân quyền:** controller dùng `@RequireScope('vitals', { subjectParam: 'memberId' })` hoặc gọi `AccessPolicy.assert(viewer, subjectId, scope, action)` trong use case khi chủ sở hữu suy ra từ tài nguyên. Danh sách tổng hợp (alerts, appointments, notifications) dùng `AccessQuery.visibleSubjects(viewer, scope)` để **lọc trong SQL**, không lọc sau khi tải.
- **Validation:** DTO bằng `zod` — schema là nguồn duy nhất cho validate *và* cho component request body của `openapi.yaml` (BD-27) (cùng thư viện với frontend; cho phép chia sẻ schema `validateManual` về sau) qua `ZodValidationPipe`. Lỗi → `422 VALIDATION_FAILED` với `errors[]` theo trường.
- **Lỗi:** RFC 9457 `application/problem+json` có `code` máy đọc được (danh mục ở API_DESIGN §5).
- **Sự kiện:** tên `<module>.<entity>.<verb>` thì quá khứ; payload chỉ chứa id, không chứa giá trị sức khỏe.
- **Audit:** mọi đọc dữ liệu sức khỏe *của người khác* và mọi thay đổi quyền/đồng thuận/dữ liệu sức khỏe → `audit.record(...)`.
- **Thời gian:** lưu `timestamptz` UTC; client gửi ISO 8601 có offset; người dùng có `time_zone` (mặc định `Asia/Ho_Chi_Minh`) để tính "hôm nay", bucket ngày.

---

## 4. Thiết kế từng module

Mỗi mục: **Trách nhiệm • Entities • Dependencies • Public interface • Endpoints • DB ownership • Authorization • Events • Validation • Failure scenarios • Testing**.

### 4.1 `auth` — Authentication
- **Trách nhiệm:** đăng ký bằng số điện thoại, OTP, đăng nhập mật khẩu, phát/rotation token, đăng xuất, quản lý phiên, khôi phục tài khoản, rate limit.
- **Entities:** `Credential` (trên `users.password_hash`), `OtpChallenge`, `AuthSession`, `RefreshToken`.
- **Dependencies:** `identity` (tạo/tra user — hiện bảng `users`/`user_profiles` được auth ghi trực tiếp cho tới Phase 20), `audit`, hạ tầng `infra/sms` (`SmsDispatcher` đẩy job vào hàng đợi `sms-delivery`; worker gọi `SmsSender` — BD-28). Module `notifications` (Phase 24) sẽ dùng chung hạ tầng này.
- **Public interface (`modules/auth/index.ts`):** `AuthModule`; `AccountAccessService.revokeAllSessions(userId, reason)` và `AccountAccessService.setAccountStatus(userId, status, actor)` (BD-29) — Phase 20 dùng cho yêu cầu xóa tài khoản, admin dùng cho tạm ngưng; `AUTH_REQUEST_BODIES` (schema zod cho kiểm thử hợp đồng). Xác minh access token nằm trong `common/auth` (`AuthGuard` toàn cục + `SessionState`).
- **Endpoints:** `POST /auth/register`, `/auth/otp/verify` (purpose `register` và `login`), `/auth/otp/resend`, `/auth/otp/login/start` (19.1), `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/sessions`, `DELETE /auth/sessions/{id}`, `POST /auth/sessions/revoke-others`, `/auth/recovery/start`, `/auth/recovery/complete`, `PUT /me/password`.
- **DB ownership:** `otp_challenges`, `auth_sessions`, `refresh_tokens` (cột `password_hash` của `users` chỉ module này đọc/ghi).
- **Authorization:** công khai có rate limit (register/login/otp/recovery); còn lại cần access token của chính user.
- **Events / audit:** `auth.user.registered`, `auth.login.succeeded|failed|locked|throttled|denied`, `auth.otp.attempts_exceeded`, `auth.session.revoked`, `auth.refresh_token.reuse_detected` (→ thu hồi cả phiên), `auth.password.changed|change_failed|reset`, `auth.account.status_changed`. Chưa phát qua outbox (chưa có module tiêu thụ).
- **Validation:** số điện thoại E.164 (VN `+84`), mật khẩu ≥ 8 ký tự và kiểm tra danh sách mật khẩu phổ biến (frontend hiện cho ≥6 → cần sửa khi tích hợp), OTP 6 chữ số, tối đa 5 lần nhập sai/challenge, hết hạn 5 phút.
- **Failure scenarios:** SMS provider lỗi/chậm → worker thử lại, cuối cùng `delivery_failed`; API đã trả 202 và **không** báo "đã gửi" (client không biết kết quả gửi — BD-24), người dùng gửi lại sau `resendAfter`; Redis mất → kiểm tra phiên rơi về PostgreSQL, Redis lỗi hẳn → rate limit và guard fail closed (503/401); refresh token bị dùng lại → thu hồi phiên; đăng ký số đã tồn tại → phản hồi giống hệt (chống dò tài khoản), SMS gửi thông báo "số đã có tài khoản".
- **Testing:** rotation + reuse detection, hết hạn OTP, khóa theo (tài khoản, IP) + throttle tài khoản, không dò được tài khoản, cookie flags, logout xóa phiên, tạm ngưng/xóa có hiệu lực ngay, SMS chậm/lỗi, kiểm thử hợp đồng.

### 4.2 `identity` — Identity & User Profile
- **Trách nhiệm:** tài khoản người (subject của dữ liệu), hồ sơ cơ bản (tên, ngày sinh, giới tính, múi giờ, ngôn ngữ, vai trò sử dụng chọn ở 02c), vai trò nền tảng (`user`, sau này `provider_staff`, `admin`), trạng thái tài khoản, yêu cầu xóa tài khoản.
- **Entities:** `User`, `UserProfile`.
- **Dependencies:** `audit`.
- **Public interface:** `UserDirectory.get(userId)`, `UserDirectory.findByPhone(e164)` (nội bộ, không lộ ra API), `UserDirectory.displayName(userId)`.
- **Endpoints:** `GET /me`, `PATCH /me`, `POST /me/deletion-request`.
- **DB ownership:** `users` (trừ `password_hash`), `user_profiles`.
- **Authorization:** chỉ chính user. Không có endpoint tìm user theo số điện thoại (chống dò); lời mời gia đình đi qua `family`.
- **Events:** `identity.user.profile_updated`, `identity.user.deletion_requested`.
- **Validation:** `birthDate` quá khứ, tuổi 0–120; `usageRole ∈ {self, caregiver, both, senior}` (02c) — chỉ là tùy chọn trải nghiệm, **không** dùng để phân quyền.
- **Failure:** xóa tài khoản phải xử lý dữ liệu đã chia sẻ, báo cáo đã chia sẻ, thiết bị gán — quy trình hoãn 30 ngày **[CẦN XÁC NHẬN pháp lý]**.
- **Testing:** không lộ PII qua `GET /me` của người khác (không tồn tại endpoint), PATCH chỉ trường cho phép.

> **Đã triển khai ở Phase 20** (`backend/src/modules/{users,health-profile,consent,audit}`): `identity` = module `users` (`GET/PATCH /me`, `POST /me/deletion-request`; `Me`/`toMe` ở `common/identity`); `health-profile` (`GET/PUT /me/health-profile`, `GET/PUT /me/medical-history` — chỉ của chính chủ); `consent` (`GET /me/consents`, `PUT /me/consents/{purpose}`, `GET /me/consents/history`); phần **đọc** của `audit` = module `audit` (`GET /me/access-log`; `AuditService.record` vẫn ở `common/audit`). `UserDirectory` chưa cần nên chưa có. Module `users` chỉ phụ thuộc `auth` qua `AccountAccessService` (`confirmPassword`, `setAccountStatus`). Xem BD-33…BD-36.

### 4.3 `access` — Authorization & Sharing Permissions
- **Trách nhiệm:** Policy Decision Point duy nhất; quản lý **grant** (chủ dữ liệu → người được cấp: người dùng hoặc cơ sở y tế; theo scope; có thời hạn; thu hồi ngay), preset (5 mức DOCX X.4), access request (người xem xin quyền), data request từ cơ sở y tế (màn 21a/70), tra chủ sở hữu tài nguyên (`resolveOwner`).
- **Entities:** `AccessGrant`, `AccessRequest`, `ProviderDataRequest`, `AccessPreset` (hằng số trong mã, khớp `PRESETS` frontend).
- **Dependencies:** `identity`, `family` (`RelationshipReader`), `consent` (đồng thuận mục đích "chia sẻ gia đình"/"chia sẻ cơ sở y tế" phải còn hiệu lực), `audit`.
- **Public interface:**
  - `AccessPolicy.check(viewer, subjectId, scope, action='read') → Decision{allowed, reason}`; `assert(...)` ném `PermissionDeniedError(subjectId, scope)`.
  - `AccessQuery.visibleSubjects(viewer, scope) → SQL fragment / id list` cho truy vấn danh sách.
  - `AccessPolicy.scopesFor(viewer, subjectId) → Record<Scope, boolean>`.
- **Endpoints:** `GET /members/{memberId}/access`, `GET /family/members/{memberId}/permissions` (grantee xem chủ dữ liệu chia sẻ gì với mình — chỉ đọc), `GET /me/grants`, `PUT /me/grants/users/{granteeUserId}`, `POST /me/grants/users/{granteeUserId}/preset`, `DELETE /me/grants/{grantId}`, `POST /members/{memberId}/access-requests`, `GET /access-requests`, `POST /access-requests/{id}/approve|decline`, `GET /me/data-requests`, `POST /data-requests/{id}/respond`, `GET /me/provider-connections`, `GET /resources/{kind}/{id}/owner`.
- **DB ownership:** `access_grants`, `access_requests`, `provider_data_requests`, `provider_data_request_scopes`.
- **Authorization:** **chỉ chủ dữ liệu** (subject) tạo/sửa/thu hồi grant và trả lời data request về dữ liệu của mình. Người xem chỉ được *xin*. (Khác hành vi demo hiện tại — xem FRONTEND_API_MAPPING §4.)
- **Events:** `access.grant.created`, `access.grant.revoked` (→ `notifications` báo người được cấp; client nhận 403 ở lần gọi kế tiếp), `access.request.created/approved/declined`, `access.data_request.responded`.
- **Validation:** scope ∈ 10 giá trị; `expiresAt` > now; preset ∈ 5 giá trị; grant chỉ tới người có quan hệ `active` (người dùng) hoặc cơ sở y tế đã kết nối.
- **Failure:** thu hồi đồng thời với đọc → giao dịch đọc đã bắt đầu có thể trả dữ liệu một lần cuối; lần đọc sau bị chặn (không cache quyền trong MVP). Hết hạn grant: đánh giá `expires_at > now()` trong truy vấn, không cần job.
- **Testing:** chuyển 23 ca `src/tests/permissions.test.tsx` thành test API; ma trận scope × endpoint (AUTHORIZATION_MATRIX §5); IDOR trên mọi `{id}`; mặc định từ chối với subject lạ; grant hết hạn; consent bị thu hồi vô hiệu grant.

### 4.4 `consent` — Consent Management
- **Trách nhiệm:** sổ đồng thuận theo **mục đích** (thu thập dữ liệu thiết bị, phân tích AI, chia sẻ gia đình, chia sẻ cơ sở y tế, vị trí khi SOS, thông báo; sau này: bảo hiểm, nghiên cứu) với phiên bản văn bản; lịch sử truy cập (đọc từ `audit`).
- **Entities:** `ConsentPurpose` (danh mục có version văn bản), `ConsentRecord` (append-only).
- **Dependencies:** `audit`.
- **Public interface:** `ConsentService.isGranted(userId, purpose) → boolean` (dùng bởi `access`, `ai`, `risk`, `emergency`, `health-data` ingestion).
- **Endpoints:** `GET /me/consents`, `PUT /me/consents/{purpose}`, `GET /me/consents/history`, `GET /me/access-log`.
- **DB ownership:** `consent_purposes`, `consent_records`.
- **Authorization:** chỉ chính user.
- **Events:** `consent.granted`, `consent.withdrawn` (→ `access` coi grant liên quan vô hiệu; `ai` dừng xử lý; `health-data` từ chối ingestion nếu rút `device_data`).
- **Validation:** không cho "chấp nhận tất cả" một lệnh (mỗi mục đích một bản ghi, DOCX II.1.3); `required` purpose (`device_data` khi đang có thiết bị) không rút được trực tiếp — phải ngắt thiết bị (giữ hành vi mock hiện tại).
- **Failure:** rút đồng thuận không xóa dữ liệu đã thu thập (xóa là yêu cầu riêng) **[CẦN XÁC NHẬN pháp lý]**.
- **Testing:** lịch sử đầy đủ, trạng thái hiện tại = bản ghi mới nhất, rút consent chặn đường dẫn phụ thuộc.

### 4.5 `health-profile`
- **Trách nhiệm:** thông tin nền sức khỏe (chiều cao, nhóm máu, hút thuốc/rượu/vận động tự khai, mục tiêu), tiền sử bệnh/dị ứng/thuốc tự khai/tiền sử gia đình (02d, 02e), bệnh viện ưu tiên cho thẻ y tế.
- **Entities:** `HealthProfile`, `MedicalHistoryItem` (category: `condition | allergy | family_history | surgery | other`, source: `self_reported | provider_verified`).
- **Dependencies:** `access`, `audit`.
- **Public interface:** `HealthProfileReader.forSubject(subjectId)` (dùng bởi `emergency` thẻ y tế, `risk`).
- **Endpoints:** `GET /members/{memberId}/health-profile`, `PUT /me/health-profile`, `GET /members/{memberId}/medical-history`, `PUT /me/medical-history`.
- **DB ownership:** `health_profiles`, `medical_history_items`.
- **Authorization:** đọc của người khác: thông số cơ thể cần `vitals`, tiền sử/dị ứng cần `records` (giữ quy tắc mock: không có `records` → `conditions=[]`, `allergies=[]` kèm `redacted: ['records']`). Ghi: chỉ chính chủ.
- **Events:** `health_profile.updated`.
- **Validation:** chiều cao 50–250 cm, nhóm máu ∈ danh mục; tiền sử là nhãn tự do có giới hạn độ dài — **không** suy diễn chẩn đoán.
- **Failure:** onboarding bị gián đoạn → mỗi bước lưu riêng, idempotent (PUT).
- **Testing:** redaction theo scope, ghi của người khác bị 403.

### 4.6 `health-data` — Health Measurements
- **Trách nhiệm:** lưu số đo (thiết bị, nhập tay, hồ sơ xác minh), ingestion theo lô có idempotency, chống trùng, đánh dấu chất lượng, rollup giờ/ngày, chuỗi biểu đồ, giá trị mới nhất, baseline cá nhân (thuật toán có version), sửa/xóa số nhập tay có lịch sử.
- **Entities:** `MetricDefinition` (danh mục), `Measurement`, `MeasurementRevision`, `IngestionBatch`, `Rollup` (hourly/daily), `PersonalBaseline`.
- **Dependencies:** `access`, `devices` (`DeviceAssignmentReader.verify(deviceId, subjectId, at)`), `consent` (`device_data`), `audit`.
- **Public interface:** `MeasurementReader.latest(subjectId)`, `.series(subjectId, metric, range)`, `.window(subjectId, metrics, from, to)` (cho `risk`, `ai`, `reports`, `alerts`).
- **Endpoints:** `GET /members/{memberId}/vitals/latest`, `GET /members/{memberId}/vitals/{metric}/series`, `GET /members/{memberId}/baselines`, `GET /members/{memberId}/measurements`, `POST /members/{memberId}/measurements`, `PATCH /measurements/{id}`, `DELETE /measurements/{id}`, `POST /ingest/batches`.
- **DB ownership:** `metric_definitions`, `health_measurements` (partitioned), `measurement_revisions`, `ingestion_batches`, `measurement_rollups_hourly`, `measurement_rollups_daily`, `personal_baselines`.
- **Authorization:** đọc cần `vitals`; ghi nhập tay: chủ dữ liệu, hoặc người có grant `vitals` mức `read_write` **[CẦN XÁC NHẬN nghiệp vụ — mock hiện cho phép khi có `vitals`]**; ingestion: phiên của chủ thiết bị + thiết bị đang gán cho subject.
- **Events:** `health_data.measurements.ingested{subjectId, metrics, from, to}` (outbox → rollup, alerts), `health_data.manual.created/updated/deleted`.
- **Validation:** khoảng kỹ thuật theo `metric_definitions` (giống `validateManual`: BP tâm thu 60–260, tâm trương 30–160, tâm thu > tâm trương, HR 30–220, SpO₂ 70–100, nhiệt độ 34–43, cân nặng 20–300, đường huyết 1–35 mmol/L, ngủ 30–960 phút; không ở tương lai; ≤ 90 ngày về trước cho nhập tay). Đây là **giới hạn kỹ thuật vật lý**, không phải ngưỡng lâm sàng.
- **Failure:** lô trùng (`batchId` đã xử lý) → trả lại kết quả cũ; bản ghi trùng (`idempotency_key`) → đếm `duplicates`; dữ liệu đến muộn → rollup bucket bị ảnh hưởng được tính lại; ngoài khoảng kỹ thuật → `rejected[]` có lý do, không lưu.
- **Testing:** idempotency, late data, rollup đúng, redaction, partition pruning (EXPLAIN), hiệu năng series 90 ngày < 200 ms p95 trên dữ liệu mẫu.

### 4.7 `devices` — Device Management
- **Trách nhiệm:** danh mục thiết bị (serial, model, firmware), gán thiết bị cho subject (pairing), đổi tên, gỡ gán, chuyển chủ, trạng thái mới nhất (pin, đồng bộ, firmware, cảm biến) từ báo cáo của app, thông tin bản firmware.
- **Entities:** `Device`, `DeviceAssignment`, `DeviceSyncLog`, `FirmwareRelease`.
- **Dependencies:** `identity`, `access` (xem thiết bị người thân cần scope `device`), `audit`.
- **Public interface:** `DeviceAssignmentReader.verify(deviceId, subjectId, at)`, `DeviceStatusReader.forSubject(subjectId)`.
- **Endpoints:** `GET /devices`, `POST /devices/pairings`, `PATCH /devices/{deviceId}`, `DELETE /devices/{deviceId}/assignment`, `GET /devices/{deviceId}/diagnostics`, `GET /devices/{deviceId}/firmware`, `POST /devices/{deviceId}/status-reports`.
- **DB ownership:** `devices`, `device_assignments`, `device_sync_logs`, `firmware_releases`.
- **Authorization:** người gán/chủ subject; người thân đọc trạng thái khi có `device`.
- **Events:** `devices.assignment.created/ended`, `devices.status.reported` (→ `alerts` cảnh báo kỹ thuật: mất kết nối, pin yếu, khoảng trống dữ liệu).
- **Validation:** serial đúng định dạng nhà sản xuất **[EXT — chưa có]**; một thiết bị chỉ một assignment hiệu lực (partial unique index).
- **Failure:** thiết bị đang gán cho người khác → `409 DEVICE_ALREADY_ASSIGNED` (không tiết lộ là ai); "connect/disconnect/calibrate/firmware update" là thao tác BLE trên app — backend chỉ ghi nhận kết quả.
- **Testing:** không gán trùng, chuyển chủ kết thúc assignment cũ, dữ liệu sau thời điểm gỡ gán bị từ chối ở ingestion.

### 4.8 `family` — Family Management & Care Tasks
- **Trách nhiệm:** quan hệ chăm sóc giữa hai người dùng (có nhãn quan hệ theo góc nhìn người xem: "Bố", "Mẹ"), lời mời (12a, 12b), gỡ quan hệ, danh sách thành viên hiển thị (11, 20), việc chăm sóc (12d), nhắc đo (nudge).
- **Entities:** `CareRelationship`, `FamilyInvitation`, `CareTask`, `Nudge`.
- **Dependencies:** `identity`, `notifications`, `audit` (và phát sự kiện cho `access`).
- **Public interface:** `RelationshipReader.active(viewerId, subjectId)`, `.listForViewer(viewerId)`.
- **Endpoints:** `GET /family/members`, `GET /family/members/{memberId}`, `DELETE /family/members/{memberId}`, `POST /family/invitations`, `GET /family/invitations`, `POST /family/invitations/{id}/accept`, `POST /family/invitations/{id}/decline`, `GET /care-tasks`, `POST /care-tasks`, `PATCH /care-tasks/{id}`, `DELETE /care-tasks/{id}`, `POST /members/{memberId}/nudges`.
- **DB ownership:** `care_relationships`, `family_invitations`, `care_tasks`.
- **Authorization:** danh sách thành viên đi qua `access` để redact trạng thái/thiết bị/liên hệ theo scope (`summary`, `device`, `contact`) — tương đương `redactMember`. Care task về subject X cần `summary` của X (giữ quy tắc mock).
- **Events:** `family.invitation.sent/accepted/declined`, `family.relationship.activated/removed` (→ `access` xóa grant liên quan khi quan hệ bị gỡ), `family.task.completed`.
- **Validation:** lời mời gửi tới số điện thoại; token mời một lần, hết hạn 7 ngày; không tự mời chính mình; tối đa số quan hệ theo gói **[CẦN XÁC NHẬN — "tối đa 5 thành viên" trong màn 24]**.
- **Failure:** người được mời chưa có tài khoản → SMS mời tải app (khi có nhà cung cấp SMS); lời mời trùng → trả lời mời đang chờ.
- **Testing:** chấp nhận tạo quan hệ hai chiều? → **Không**: quan hệ có hướng (viewer → subject); chấp nhận lời mời tạo một quan hệ theo chiều đã mời, chủ dữ liệu cấp grant riêng (preset mặc định: không cấp gì cho tới khi chủ dữ liệu chọn) **[CẦN XÁC NHẬN: mặc định preset khi chấp nhận]**.

### 4.9 `alerts` — Health Alerts
- **Trách nhiệm:** tạo cảnh báo từ quy tắc **đã duyệt** (rule có version), cảnh báo kỹ thuật (thiết bị/khoảng trống dữ liệu), trạng thái xử lý (`new → acknowledged → followUp → resolved`), đã đọc theo người nhận, lịch sử, gợi ý hành động (nội dung đã duyệt), leo thang (giai đoạn mở rộng).
- **Entities:** `AlertRule` (version, trạng thái duyệt, clinical owner), `HealthAlert`, `AlertRecipient`, `AlertEvent` (lịch sử chuyển trạng thái).
- **Dependencies:** `health-data` (đọc cửa sổ dữ liệu), `access` (người nhận = chủ + grantee có `alerts`), `notifications`, `audit`.
- **Endpoints:** `GET /alerts`, `GET /alerts/{alertId}`, `PATCH /alerts/{alertId}` (state), `POST /alerts/{alertId}/read`.
- **DB ownership:** `alert_rules`, `health_alerts`, `alert_recipients`, `alert_events`.
- **Authorization:** đọc cần `alerts` với subject; đổi trạng thái: chủ dữ liệu và grantee có `alerts` (hành động chăm sóc) **[CẦN XÁC NHẬN]**.
- **Events:** `alerts.alert.created` (→ notifications), `alerts.alert.state_changed`.
- **Validation:** chuyển trạng thái hợp lệ theo máy trạng thái; dedup theo `(rule_id, subject_id, dedup_key)` trong cửa sổ cooldown.
- **Failure:** không có rule đã duyệt → không sinh cảnh báo lâm sàng (chỉ cảnh báo kỹ thuật); dữ liệu chất lượng kém → rule không chạy, ghi `skipped_low_quality`.
- **Testing:** dedup/cooldown, máy trạng thái, người nhận đúng theo grant tại thời điểm tạo **và** tại thời điểm đọc (thu hồi sau khi tạo → không xem được).

### 4.10 `emergency` — Emergency SOS
- **Trách nhiệm:** vòng đời sự kiện SOS (`countdown → active → resolved | cancelled`), timeline trung thực, liên hệ khẩn cấp, thẻ y tế (tổng hợp từ health-profile + medications + contacts), vị trí (chỉ khi có consent `emergency_location`), thông báo người thân. **Điều phối 115/đối tác: không triển khai** — trạng thái `dispatch: not_supported`.
- **Entities:** `EmergencyEvent`, `EmergencyTimelineEntry`, `EmergencyContact`.
- **Dependencies:** `health-profile`, `medications`, `access`, `consent`, `notifications`, `audit`.
- **Endpoints:** `POST /emergency/events`, `GET /emergency/events/current`, `GET /emergency/events/{eventId}`, `POST /emergency/events/{eventId}/activate|cancel|resolve`, `PUT /emergency/events/{eventId}/location`, `GET /members/{memberId}/medical-card`, `GET /me/emergency-contacts`, `PUT /me/emergency-contacts`.
- **DB ownership:** `emergency_events`, `emergency_timeline_entries`, `emergency_contacts`.
- **Authorization:** tạo/kích hoạt/hủy: chính chủ; người thân có `sos` xem sự kiện đang hoạt động và thẻ y tế; vị trí chỉ hiển thị khi sự kiện `active` (và tới khi `resolved`) **[CẦN XÁC NHẬN thời gian giữ quyền xem vị trí sau sự kiện]**.
- **Events:** `emergency.event.activated` (→ notifications ưu tiên cao, bỏ qua giờ yên lặng), `emergency.event.cancelled/resolved`.
- **Validation:** một sự kiện mở/subject (partial unique); idempotency cho `activate`.
- **Failure:** gửi thông báo người thân thất bại → timeline ghi "chưa gửi được" (không ghi "đã thông báo"); app mất mạng → SOS phải có đường dự phòng gọi 115 trực tiếp trên điện thoại (đã có ở UI).
- **Testing:** timeline chỉ ghi điều đã xảy ra; không lộ vị trí ngoài cửa sổ; tải đồng thời kích hoạt kép.

### 4.11 `notifications`
- **Trách nhiệm:** hộp thư trong app, phát theo kênh (in-app MVP; SMS cho OTP; push giai đoạn mở rộng), tùy chọn (giờ yên lặng, kênh), dedup/cooldown/expiry, ưu tiên khẩn cấp.
- **Entities:** `Notification`, `NotificationDelivery`, `NotificationPreference`, `PushToken` (mở rộng).
- **Dependencies:** `access` (chỉ hiển thị thông báo về subject khi người nhận còn scope — tương đương `filterNotifications`).
- **Endpoints:** `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/{id}/read`, `POST /notifications/read-all`, `GET/PUT /me/notification-preferences` (mở rộng), `PUT /me/push-tokens/{token}` (mở rộng).
- **DB ownership:** `notifications`, `notification_deliveries`, `notification_preferences`, `push_tokens`.
- **Events:** tiêu thụ sự kiện của module khác; phát `notifications.delivery.failed`.
- **Validation:** `link` chỉ là đường dẫn nội bộ trong danh sách route (chống open redirect).
- **Failure:** kênh ngoài lỗi → retry với backoff (BullMQ), giới hạn số lần, ghi `failed`.
- **Testing:** lọc theo quyền tại thời điểm đọc, read-all chỉ đánh dấu thông báo người nhận thấy được.

### 4.12 `care-directory` — Healthcare Providers & Doctors
- **Trách nhiệm:** danh bạ cơ sở y tế, khoa, bác sĩ, lịch trống (nếu đối tác cung cấp). Dữ liệu tham chiếu do PUSO quản trị (seed/admin) — **không** tự thu thập.
- **Entities:** `HealthcareProvider`, `Doctor`, `DoctorAvailabilitySlot`.
- **Endpoints:** `GET /providers`, `GET /providers/{providerId}`, `GET /doctors`, `GET /doctors/{doctorId}`, `GET /doctors/{doctorId}/availability`.
- **DB ownership:** `healthcare_providers`, `doctors`, `doctor_availability_slots`.
- **Authorization:** mọi người dùng đã đăng nhập (dữ liệu công khai trong app).
- **Validation/Failure:** khoảng cách chỉ tính khi client gửi tọa độ (không lưu tọa độ); đánh giá/xếp hạng hiện ở seed — **không có nguồn thật [CẦN XÁC NHẬN nguồn rating]**, API trả `rating: null` cho tới khi có nguồn.
- **Testing:** lọc/tìm kiếm, phân trang.

### 4.13 `appointments`
- **Trách nhiệm:** yêu cầu đặt lịch, đổi lịch, hủy, theo dõi sau khám (75), chống trùng khung giờ. Khi chưa tích hợp bệnh viện, lịch mới ở trạng thái `pending` (chờ cơ sở xác nhận) — không hiển thị như đã xác nhận.
- **Entities:** `Appointment`, `AppointmentEvent`, `FollowUpInstruction`.
- **Dependencies:** `care-directory`, `access` (`appointments`), `notifications`, `audit`.
- **Endpoints:** `GET /appointments`, `GET /appointments/{id}`, `POST /appointments`, `PATCH /appointments/{id}` (đổi lịch), `POST /appointments/{id}/cancel`, `GET /appointments/{id}/follow-up`.
- **DB ownership:** `appointments`, `appointment_events`, `follow_up_instructions`.
- **Authorization:** đọc/ghi cho subject khác cần `appointments` (ghi: **[CẦN XÁC NHẬN]** người thân đặt lịch thay cha mẹ — mock cho phép).
- **Events:** `appointments.requested/rescheduled/cancelled/confirmed`.
- **Validation:** `startsAt` tương lai; khung giờ thuộc availability (nếu có); chống trùng bằng partial unique index `(doctor_id, starts_at) WHERE status IN ('pending','confirmed')` + `Idempotency-Key`.
- **Failure:** trùng → `409 SLOT_TAKEN`; bệnh viện từ chối (khi có tích hợp) → `declined` + thông báo.
- **Testing:** race đặt cùng slot (song song), idempotency, phân quyền.

### 4.14 `medications` — Medication & Adherence
- **Trách nhiệm:** danh sách thuốc (nguồn: người dùng nhập / đơn thuốc đã xác minh), lịch uống, sinh dose events, ghi nhận liều (đã uống/bỏ lỡ), tỷ lệ tuân thủ (tính toán, không lưu), nhắc giờ (qua notifications).
- **Entities:** `Medication`, `MedicationSchedule`, `DoseEvent`.
- **Endpoints:** `GET/POST /members/{memberId}/medications`, `PATCH /medications/{id}`, `GET /members/{memberId}/dose-events`, `PATCH /dose-events/{id}`, `GET /members/{memberId}/medication-adherence`.
- **DB ownership:** `medications`, `medication_schedules`, `dose_events`.
- **Authorization:** `meds`; ghi cho người khác **[CẦN XÁC NHẬN]** (mock cho phép người có `meds`).
- **Events:** `medications.dose.recorded`, `medications.dose.missed` (job đánh dấu quá hạn).
- **Validation:** giờ HH:mm; tên thuốc bắt buộc; **không** kiểm tra tương tác thuốc/liều (ngoài phạm vi, cần nguồn dược được duyệt). Banner "theo chỉ định của bác sĩ" giữ nguyên.
- **Failure:** đổi lịch không xóa dose event đã ghi nhận.
- **Testing:** sinh dose events theo múi giờ người dùng, tuân thủ 14 ngày (khớp màn 68 "26/28 liều").

### 4.15 `records` — Health Records
- **Trách nhiệm:** hồ sơ y tế (xét nghiệm, đơn thuốc, chẩn đoán hình ảnh, lần khám, tải lên), nguồn gốc (`verified_record | user_upload | device`), tệp đính kèm.
- **Entities:** `HealthRecord`.
- **Dependencies:** `files`, `access` (`records`), `audit`.
- **Endpoints:** `GET /members/{memberId}/records`, `GET /records/{id}`, `POST /members/{memberId}/records/uploads` (xin URL tải lên), `POST /members/{memberId}/records`, `GET /records/{id}/file`.
- **DB ownership:** `health_records`.
- **Validation:** tệp tải lên luôn `origin=user_upload`, `verification=unverified`; không tự trích xuất (OCR là FUTURE trong DOCX).
- **Testing:** không tải được tệp chưa quét sạch; URL ký hết hạn; IDOR.

### 4.16 `files` (hạ tầng)
- **Trách nhiệm:** cấp presigned URL, xác nhận tải lên, kiểm tra MIME thật (magic bytes), kích thước (≤ 15 MB theo UI 18b), SHA-256, quét mã độc (ClamAV container), URL đọc ngắn hạn.
- **DB ownership:** `file_objects`. **Không** có endpoint riêng — được gọi qua `records`/`reports`.
- **Failure:** quét lỗi → `scan_status=failed`, tệp không phát hành.

### 4.17 `reports`
- **Trách nhiệm:** tạo báo cáo cá nhân/gia đình **trên server** từ dữ liệu được phép tại thời điểm tạo, liệt kê phạm vi bị loại trừ (`excluded`), snapshot, chia sẻ có hạn và thu hồi, xuất PDF (mở rộng).
- **Entities:** `HealthReport` (snapshot), `ReportShare`.
- **Endpoints:** `GET /reports/personal`, `GET /reports/family`, `POST /reports`, `GET /reports/{id}`, `POST /reports/{id}/shares`, `GET /reports/shares`, `DELETE /reports/shares/{shareId}`.
- **DB ownership:** `health_reports`, `report_shares`.
- **Authorization:** báo cáo gia đình chỉ gồm subject + scope người xem có; chia sẻ chỉ tới người/cơ sở có quan hệ; thu hồi ngay.
- **Testing:** báo cáo không chứa scope bị thu hồi, share hết hạn trả 410.

### 4.18 `programs` — Prevention Programs & Goals
- **Trách nhiệm:** danh mục chương trình (nội dung chương trình cần duyệt lâm sàng), ghi danh, hành động theo tuần, mục tiêu cá nhân, check-in tiến độ, tổng kết tuần.
- **Entities:** `PreventionProgram`, `ProgramEnrollment`, `EnrollmentAction`, `HealthGoal`, `GoalCheckIn`.
- **Endpoints:** `GET /programs`, `GET /programs/{id}`, `POST /programs/{id}/enrollments`, `GET /program-enrollments`, `GET /program-enrollments/{id}`, `PATCH /program-enrollments/{id}/actions/{actionId}`, `GET/POST /members/{memberId}/goals`, `PATCH /goals/{id}`, `POST /goals/{id}/check-ins`, `GET /members/{memberId}/goals/weekly-summary`.
- **DB ownership:** `prevention_programs`, `program_enrollments`, `enrollment_actions`, `health_goals`, `goal_check_ins`.
- **Authorization:** người thân xem tiến độ chương trình qua `summary` (DOCX XIV.5 "Family participation", hiện Missing ở RTM) **[CẦN XÁC NHẬN scope]**; ghi danh cho cha mẹ cần đồng thuận của chính cha mẹ (màn 17a có ô đồng ý).
- **Testing:** tiến độ, tuần hiện tại theo ngày ghi danh, phân quyền.

### 4.19 `ai` — AI Insights & Assistant
- **Trách nhiệm:** insight văn bản (nội dung giải thích, không chẩn đoán), trợ lý hội thoại qua LLM gateway với guardrail, lưu hội thoại có thời hạn, ghi vết nguồn dữ liệu đã dùng. Chi tiết: AI_INTEGRATION_ARCHITECTURE.md.
- **Entities:** `AiConversation`, `AiMessage`, `AiInsight`.
- **Endpoints:** `GET /members/{memberId}/insights/latest`, `POST /ai/conversations`, `GET /ai/conversations/{id}/messages`, `POST /ai/conversations/{id}/messages`, `DELETE /ai/conversations/{id}`.
- **DB ownership:** `ai_conversations`, `ai_messages`, `ai_insights`.
- **Authorization:** ngữ cảnh cho LLM được **lọc theo quyền trước khi gọi** (`vitals` + `insights` cho người thân); consent `ai_analysis` của subject phải còn hiệu lực.
- **Failure:** LLM không khả dụng → `503 AI_UNAVAILABLE` (trạng thái "AI tạm thời không khả dụng" DOCX LXIV); câu trả lời vi phạm guardrail → thay bằng câu từ chối an toàn.
- **Testing:** prompt injection, rò rỉ dữ liệu người thân không có quyền, không có xác suất đột quỵ trong đầu ra.

### 4.20 `risk` — Stroke Risk Assessment
- **Trách nhiệm:** lưu kết quả đánh giá nguy cơ từ **engine/mô hình đã được thẩm định**, với version, độ đầy đủ dữ liệu, độ tin cậy, yếu tố; khi chưa có engine được duyệt trả `status: not_available` (không dùng dữ liệu seed).
- **Entities:** `RiskAssessment`, `RiskModelVersion` (registry tối thiểu).
- **Endpoints:** `GET /members/{memberId}/risk-assessment`, `GET /members/{memberId}/risk-assessment/history`.
- **DB ownership:** `risk_assessments`, `risk_model_versions`.
- **Authorization:** `insights`; consent `ai_analysis`.
- **Testing:** không bao giờ trả mức nguy cơ khi `data_completeness` dưới ngưỡng của model card; trả đúng version.

### 4.21 `audit` — Audit Logging
- **Trách nhiệm:** ghi append-only mọi truy cập/thay đổi nhạy cảm; truy vấn cho người dùng ("ai đã xem dữ liệu của tôi" — 21b) và cho vận hành (sau này). Không lưu giá trị sức khỏe trong log.
- **Entities:** `AuditLog`.
- **Public interface:** `AuditService.record({actor, action, subjectId, resource, scope, outcome, purpose, requestId})` — ghi đồng bộ trong cùng giao dịch với thao tác ghi; với thao tác đọc ghi bất đồng bộ qua hàng đợi bền (outbox) để không làm chậm đọc.
- **DB ownership:** `audit_logs` (partition theo tháng, trigger chặn UPDATE/DELETE).
- **Testing:** không UPDATE/DELETE được; mọi endpoint đọc dữ liệu người khác sinh đúng 1 bản ghi; không chứa giá trị đo.

### 4.22 `common` (shared kernel)
- Lỗi chuẩn, phân trang cursor, `Idempotency-Key` (bảng `idempotency_keys`, TTL 24 h), clock (để test), outbox (`outbox_events`), request id, logger pino có redaction, cấu hình (zod-validated env).

## Phase 21 — module `access` (đã triển khai)
- **Sở hữu:** `care_relationships`, `family_invitations`, `access_grants`, `access_requests`, `provider_data_requests(_items)`.
- **Public:** `AccessPolicy` (`authorize`, `decide`, `effectiveAccess`, `auditRead`), `RESOURCES`/`SCOPES`. Phụ thuộc: `ConsentModule` (đồng thuận), `CoreModule` (audit, Redis, `ConsentWithdrawalHooks`). `consent` không import `access`: nó gọi hook (`common/consent`).
- **PEP:** `health-profile` (`MemberReadsController` → `HealthProfileService.readMember`). Không có `@RequireScope`/`AccessQuery`/serializer redaction như thiết kế — PEP gọi `authorize` trực tiếp; `effectiveAccess` thay cho `visibleSubjects`. `family` được gộp vào module `access` (cùng giao dịch/khóa với grant).
- Không triển khai: `care-tasks`, nudge.

## Phase 22 — module `health-data` (đã triển khai)

`backend/src/modules/health-data`: `metrics.ts` (danh mục, `MetricCatalog` đọc `metric_definitions`), `validation.ts` (`validateRecord` — kiểm tra kỹ thuật thuần), `schemas.ts` (zod strict, đồng bộ vào OpenAPI), `measurements.service.ts` (nhập tay, sửa, xóa mềm, danh sách, `RollupWriter`), `ingest.service.ts` (lô), `reads.service.ts` (latest, series, baseline), `rollup.ts` (`recomputeRollups`, `rebuildRollups`), `health-data.controller.ts` (3 controller: `members/:memberId`, `measurements`, `ingest`).

- **Phụ thuộc:** `AccessPolicy` (mọi thao tác), `AuditService`, `ConsentService` (`device_data`), `OutboxService`, `RateLimiter`, `Clock`. Không phụ thuộc `devices`/`alerts` (chưa có).
- **Quy tắc kiến trúc (có test cấu trúc):** controller không chạm DB; mọi service gọi `policy.authorize` **trước** đọc/ghi dữ liệu; không `$queryRawUnsafe`; không `DELETE` cứng trên số đo; không lấy chủ thể từ body/query/header.
- **Worker:** handler `health.measurements.changed` → `rebuildRollups` (idempotent, ≤ 120 ngày); job `health-partitions` (hằng ngày) tạo trước partition tháng tới.
- **Cấu hình:** `HEALTH_INGEST_FIXTURE_MODE` (mặc định `false`, từ chối ở staging/production), `HEALTH_BASELINE_MIN_DAYS` (chưa đặt).

## Phase 25 — module `medications`, `records`, hạ tầng `infra/storage` (đã triển khai)
- **`medications`** (`src/modules/medications`): service thuốc (tạo/sửa/ngừng, lịch hằng ngày), `dose-events` (sinh 7 ngày tới, xác nhận, quét `missed` mỗi 60 s, nhắc), `adherence` (công thức BD-61). Phụ thuộc: `access` (`AccessPolicy`, scope `meds`), `audit`, `notifications` (nhắc trong ứng dụng), `Clock` dùng chung. Không phụ thuộc `records`.
- **`records`** (`src/modules/records`): hồ sơ + `files.service` (xin presigned PUT, hoàn tất qua tạo hồ sơ, xin URL tải) + `scan` (worker: AV → magic bytes → gỡ metadata ảnh → `clean/`). Scope `records`. Chỉ chủ ghi (BD-46).
- **`infra/storage`**: cổng `ObjectStore` (S3-compatible, SigV4 tự viết) và `ClamdScanner` (INSTREAM). Hạ tầng thuần: không biết nghiệp vụ; mọi khóa do server sinh.
- **Worker:** hàng đợi `files` (quét), job định kỳ: sinh liều (10 phút), `missed` + nhắc (60 s), phục hồi quét kẹt, dọn upload bỏ dở. Mọi job idempotent.
- **Ngoài phạm vi (không tạo module):** đơn thuốc/danh mục/tương tác, OCR/AI đọc hồ sơ, tích hợp bệnh viện, sửa/xóa hồ sơ (BD-62).

## Phase 26 — module mới
`directory` (danh bạ, tra cứu lịch), `appointments` (yêu cầu/đổi/hủy, follow-up), `reports` (builder + snapshot + link chia sẻ), `programs` (chương trình, đăng ký, mục tiêu). Phụ thuộc qua `index.ts`: `reports` dùng `AdherenceService` (`medications`) và `GoalsService` (`programs`) để báo cáo không bao giờ lệch với endpoint gốc; `access` mở thêm `DataRequestsService.createByOperator` (intake phía PUSO, không HTTP — BD-69) và `GET /me/provider-connections`.

## Phase 27 — module `ai`
`AiService` (hội thoại/tin nhắn), `InsightsService`, `ContextBuilder` (qua `ReadsService` của `health-data`), `guardrails` (hàm thuần), `llm.gateway` (cổng + `NoLlmGateway` + bộ điều hợp xác định). Chọn bộ điều hợp **một chỗ** (`AiModule`, theo `LLM_PROVIDER`). Job `purge-ai-conversations` ở worker bảo trì.

## Phase 28 — module `risk`
`RiskService` (quyền → consent → model approved → completeness → engine → lưu), `RiskController`, `RISK_ENGINE` (chọn ở một chỗ trong `RiskModule`: `NoRiskEngine` mặc định | `FastApiRiskEngine`). Phụ thuộc: access, consent, health-data (index). Không import module khác ngoài index.
