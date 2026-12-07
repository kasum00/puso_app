# DATABASE DESIGN (Phase 16)

> PostgreSQL 16. DDL dưới đây là **thiết kế chuẩn** để Phase 18+ chuyển thành Prisma schema + migration SQL. Phần Prisma không biểu diễn được (partition, CHECK, partial unique index, trigger append-only, `tstzrange`) viết bằng SQL thô trong migration (BACKEND_DECISIONS BD-05).
> ERD: `ERD.md`. Kiến trúc dữ liệu đo: `HEALTH_DATA_ARCHITECTURE.md`. Quyền: `AUTHORIZATION_MATRIX.md`.

## 1. Quy ước

| Quy ước | Giá trị |
|---|---|
| Khóa chính | `uuid DEFAULT gen_random_uuid()`; riêng `health_measurements`, `audit_logs`, rollup dùng `bigint GENERATED ALWAYS AS IDENTITY` (khối lượng lớn, không lộ ra ngoài — API dùng `public_id uuid` cho số đo) |
| Thời gian | `timestamptz` (UTC). Ngày theo lịch người dùng: `date` + `users.time_zone` |
| Enum | `text` + `CHECK (col IN (...))` — đổi giá trị không cần `ALTER TYPE` |
| Soft delete | Chỉ nơi cần lịch sử (`deleted_at`); còn lại xóa cứng theo vòng đời |
| Tiền tệ | `integer` VND |
| Tên | snake_case, số nhiều; FK `<entity>_id` |
| Cột chung | `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz` (trigger) — lược bớt trong DDL cho gọn khi không có ý nghĩa nghiệp vụ |

### Phân loại dữ liệu (dùng trong cột "Loại" của §3)

| Mã | Loại | Ví dụ | Yêu cầu |
|---|---|---|---|
| **B** | Nghiệp vụ / tài khoản | users, care_relationships, appointments | PII thường; mã hóa at-rest cấp volume |
| **H** | Dữ liệu đo sức khỏe | health_measurements, rollups, baselines | Dữ liệu sức khỏe (dữ liệu cá nhân nhạy cảm); truy cập qua `access`; audit khi người khác đọc |
| **D** | Dữ liệu thiết bị | devices, device_sync_logs | Kỹ thuật; liên kết tới người qua assignment |
| **A** | Suy luận AI | ai_insights, risk_assessments, ai_messages | Phải truy vết model/version/dữ liệu vào; nhãn "không phải chẩn đoán" |
| **M** | Hồ sơ y tế | health_records, medical_history_items, medications | Nhạy cảm cao; nguồn gốc + trạng thái xác minh |
| **S** | Bảo mật / kiểm toán | auth_sessions, refresh_tokens, audit_logs, consent_records | Append-only hoặc hash; không chứa giá trị sức khỏe |

### Bảng tham khảo trong yêu cầu **không** tạo
| Bảng gợi ý | Quyết định | Lý do |
|---|---|---|
| `family_groups`, `family_members` | Thay bằng `care_relationships` (có hướng, viewer → subject) | Quyền và nhãn quan hệ ("Bố") phụ thuộc góc nhìn người xem; nhóm gia đình chỉ cần cho gói thanh toán — hoãn tới khi làm Subscription (BD-08) |
| `measurement_sources` | Cột `source` + `metric_definitions.allowed_sources` | Danh mục nguồn cố định 5 giá trị |
| `medication_adherence` | Tính từ `dose_events` | Tránh dữ liệu dư thừa lệch nhau |
| `device_pairings` | Gộp vào `device_assignments` | Pairing = một assignment có thời gian hiệu lực |
| `sharing_permissions` | `access_grants` | Cùng mô hình cho người thân và cơ sở y tế |

## 2. Danh sách bảng (64)

| Module | Bảng | Loại | Giai đoạn |
|---|---|---|---|
| auth | otp_challenges, auth_sessions, refresh_tokens | S | MVP |
| identity | users, user_profiles | B | MVP |
| access | access_grants, access_requests, provider_data_requests, provider_data_request_items | B/S | MVP (provider: mở rộng) |
| consent | consent_purposes, consent_records | S | MVP |
| family | care_relationships, family_invitations, care_tasks | B | MVP |
| health-profile | health_profiles, medical_history_items | M | MVP |
| health-data | metric_definitions, health_measurements, measurement_revisions, ingestion_batches, measurement_rollups_hourly, measurement_rollups_daily, personal_baselines | H | MVP |
| devices | devices, device_assignments, device_sync_logs, firmware_releases | D | MVP (registry) / mở rộng |
| alerts | alert_rules, health_alerts, alert_recipients, alert_events | H/A | MVP |
| emergency | emergency_events, emergency_timeline_entries, emergency_contacts | M | Mở rộng |
| notifications | notifications, notification_deliveries, notification_preferences, push_tokens | B | MVP (2 bảng đầu) |
| care-directory | healthcare_providers, doctors, doctor_availability_slots | B | MVP |
| appointments | appointments, appointment_events, follow_up_instructions | B/M | MVP |
| medications | medications, medication_schedules, dose_events | M | MVP |
| records | health_records | M | Mở rộng |
| files | file_objects | M | Mở rộng |
| reports | health_reports, report_shares | M | Mở rộng |
| programs | prevention_programs, program_enrollments, enrollment_actions, health_goals, goal_check_ins | B/H | Mở rộng |
| ai | ai_conversations, ai_messages, ai_insights | A | Mở rộng |
| risk | risk_assessments, risk_model_versions | A | Dài hạn (bảng tạo sớm, rỗng) |
| audit | audit_logs | S | MVP |
| common | idempotency_keys, outbox_events | S | MVP |

## 3. DDL theo module

### 3.1 identity & auth

> **Đồng bộ với mã (Phase 19.1, audit M-2):** khối DDL dưới đây là trạng thái sau migration `20261204000000_auth` + `20261204000100_auth_hardening`. Nguồn sự thật là các file trong `backend/prisma/migrations/`; khác biệt so với thiết kế Phase 16 ghi ở cuối mục.

```sql
CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164       text NOT NULL UNIQUE CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email            text UNIQUE CHECK (email = lower(email)),   -- tùy chọn; chuẩn hóa chữ thường thay cho citext
  password_hash    text,                                -- argon2id; NULL nếu chưa đặt (chỉ module auth đọc)
  phone_verified_at timestamptz,
  status           text NOT NULL DEFAULT 'pending_verification'
                   CHECK (status IN ('pending_verification','active','suspended','deletion_pending','deleted')),
  platform_role    text NOT NULL DEFAULT 'user' CHECK (platform_role IN ('user','provider_staff','admin')),
  time_zone        text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  locale           text NOT NULL DEFAULT 'vi-VN',
  created_at       timestamptz NOT NULL DEFAULT now(),
  deletion_requested_at timestamptz,
  deleted_at       timestamptz,
  CHECK (status <> 'active' OR phone_verified_at IS NOT NULL)
);
-- Loại B. Vòng đời: deletion_pending 30 ngày → ẩn danh hóa PII (phone → hash) [CẦN XÁC NHẬN pháp lý]. Chủ: identity. Quyền: chỉ chính user (+ admin sau này).
-- `suspended` = tạm ngưng hành chính, bền trong DB, đổi qua AccountAccessService (BD-29). Khóa tạm vì
-- đăng nhập sai KHÔNG phải trạng thái tài khoản — nó chỉ nằm trong khóa Redis (BD-30). `locked` của
-- Phase 19 đã bỏ; dữ liệu cũ được chuyển thành `suspended`.

CREATE TABLE user_profiles (
  user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name    text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
  short_name   text,
  birth_date   date CHECK (birth_date > '1900-01-01'),
  sex          text CHECK (sex IN ('female','male','other','unspecified')),
  usage_role   text CHECK (usage_role IN ('self','caregiver','both','senior')),  -- 02c, chỉ là tùy chọn UX
  avatar_file_id uuid,                                  -- FK file_objects (mở rộng)
  updated_at   timestamptz NOT NULL DEFAULT now()
);
-- Loại B. Tuổi hiển thị tính từ birth_date (frontend hiện dùng `age` số).

CREATE TABLE otp_challenges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164    text NOT NULL,
  user_id       uuid REFERENCES users(id) ON DELETE CASCADE,
  purpose       text NOT NULL CHECK (purpose IN ('register','login','recovery','phone_change')),
  code_hash     text NOT NULL,                           -- HMAC-SHA256(OTP_PEPPER, challengeId ‖ code)
  attempts      smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  delivery_status text NOT NULL DEFAULT 'queued'
                CHECK (delivery_status IN ('queued','sent','delivery_failed','suppressed','dev_logged','cancelled')),
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  created_ip_hash text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_phone_created_idx ON otp_challenges (phone_e164, created_at DESC);
CREATE INDEX otp_challenges_user_idx ON otp_challenges (user_id) WHERE user_id IS NOT NULL;   -- FK cascade (A17-05)
CREATE INDEX otp_challenges_created_idx ON otp_challenges (created_at);                       -- job dọn 24 h
-- Loại S. Xóa sau 24 h (job). Không bao giờ lưu mã thô.
-- delivery_status: queued = chờ worker; sent = nhà cung cấp thật đã nhận; delivery_failed = lỗi sau mọi lần thử;
-- suppressed = cố ý không gửi (challenge mồi, BD-24); dev_logged = adapter log, KHÔNG được gửi;
-- cancelled = không gửi vì challenge đã hết hạn/đã dùng/bị thay thế trước khi worker xử lý (BD-28).

CREATE TABLE auth_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_label  text CHECK (char_length(client_label) <= 80),   -- "Chrome trên Android" (từ UA, rút gọn)
  ip_hash       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,                    -- tuổi tối đa tuyệt đối (30 ngày)
  revoked_at    timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('logout','logout_all','reuse_detected','password_changed','password_reset',
                                              'account_suspended','account_deletion','admin','expired')),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);                                  -- FK + danh sách phiên
CREATE INDEX auth_sessions_expires_idx ON auth_sessions (expires_at);                            -- job dọn
CREATE INDEX auth_sessions_revoked_idx ON auth_sessions (revoked_at) WHERE revoked_at IS NOT NULL; -- job dọn
-- Loại S. Giữ 90 ngày sau khi hết hạn/thu hồi rồi xóa.

CREATE TABLE refresh_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,                    -- SHA-256 của token opaque 256-bit
  issued_at     timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,                             -- đã đổi → token mới
  replaced_by   uuid REFERENCES refresh_tokens(id)
);
CREATE INDEX refresh_tokens_session_idx ON refresh_tokens (session_id);
CREATE INDEX refresh_tokens_replaced_by_idx ON refresh_tokens (replaced_by) WHERE replaced_by IS NOT NULL; -- FK tự tham chiếu
-- Loại S. Token đã dùng mà xuất hiện lại → reuse → thu hồi session.
```

**Khác biệt so với thiết kế Phase 16 (đã chấp nhận, audit A17-03):**
- `email` là `text` + CHECK chữ thường thay vì `citext` (tránh phụ thuộc extension; tương đương cho so khớp duy nhất).
- `users` có thêm CHECK `active ⇒ phone_verified_at` có giá trị.
- `locked` → `suspended` (BD-29); thêm `revoke_reason` `password_reset`, `account_suspended`, `account_deletion`; thêm `delivery_status` `suppressed`, `dev_logged`, `cancelled`.
- Index có tên tường minh; index một phần `auth_sessions (user_id) WHERE revoked_at IS NULL` được thay bằng index đầy đủ vì xóa cascade và danh sách phiên đều cần.
- `audit_logs` đã tạo ở Phase 19 (BD-25), xem §3.15.

### 3.2 access & consent

```sql
CREATE TABLE access_grants (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,       -- chủ dữ liệu
  grantee_type        text NOT NULL CHECK (grantee_type IN ('user','provider')),
  grantee_user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  grantee_provider_id uuid REFERENCES healthcare_providers(id),
  scope               text NOT NULL CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact')),
  access_level        text NOT NULL DEFAULT 'read' CHECK (access_level IN ('read','read_write')),
  metric_filter       text[],                            -- tùy chọn: giới hạn metric (yêu cầu dữ liệu của bệnh viện "chỉ huyết áp")
  source              text NOT NULL CHECK (source IN ('preset','manual','access_request','provider_data_request')),
  preset_id           text CHECK (preset_id IN ('full','summary','alerts','emergency','appointments')),
  granted_by          uuid NOT NULL REFERENCES users(id),                        -- luôn = subject (hoặc người giám hộ hợp pháp — chưa hỗ trợ)
  granted_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz,                                               -- NULL = tới khi thu hồi
  revoked_at          timestamptz,
  revoked_by          uuid REFERENCES users(id),
  CHECK ((grantee_type = 'user' AND grantee_user_id IS NOT NULL AND grantee_provider_id IS NULL)
      OR (grantee_type = 'provider' AND grantee_provider_id IS NOT NULL AND grantee_user_id IS NULL)),
  CHECK (grantee_user_id IS DISTINCT FROM subject_user_id),
  CHECK (expires_at IS NULL OR expires_at > granted_at)
);
CREATE UNIQUE INDEX access_grants_active_user ON access_grants (subject_user_id, grantee_user_id, scope) WHERE revoked_at IS NULL AND grantee_type = 'user';
CREATE UNIQUE INDEX access_grants_active_provider ON access_grants (subject_user_id, grantee_provider_id, scope) WHERE revoked_at IS NULL AND grantee_type = 'provider';
CREATE INDEX access_grants_by_grantee ON access_grants (grantee_user_id, scope) WHERE revoked_at IS NULL;
-- Loại S/B. KHÔNG xóa: thu hồi = revoked_at (lịch sử quyền là bằng chứng). Giữ ≥ thời gian giữ audit_logs.
-- Quyết định truy cập: EXISTS(active grant AND (expires_at IS NULL OR expires_at > now())) AND consent tương ứng còn hiệu lực.

CREATE TABLE access_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope            text NOT NULL CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact')),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled','expired')),
  message          text CHECK (char_length(message) <= 300),
  created_at       timestamptz NOT NULL DEFAULT now(),
  decided_at       timestamptz
);
CREATE UNIQUE INDEX ON access_requests (requester_user_id, subject_user_id, scope) WHERE status = 'pending';
-- Loại B. Hết hạn sau 30 ngày (job); xóa bản ghi đã quyết định sau 1 năm.

CREATE TABLE provider_data_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id     uuid NOT NULL REFERENCES healthcare_providers(id),
  doctor_id       uuid REFERENCES doctors(id),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose_text    text NOT NULL,
  window_days     smallint NOT NULL CHECK (window_days BETWEEN 1 AND 365),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','expired','revoked')),
  received_at     timestamptz NOT NULL DEFAULT now(),
  responded_at    timestamptz,
  responded_by    uuid REFERENCES users(id)                 -- phải = subject_user_id
);
CREATE TABLE provider_data_request_items (
  request_id   uuid NOT NULL REFERENCES provider_data_requests(id) ON DELETE CASCADE,
  item_code    text NOT NULL,                              -- 'bp', 'meds' (seed hiện tại)
  label        text NOT NULL,
  scope        text NOT NULL,                              -- ánh xạ sang 1 trong 10 scope
  metric_filter text[],
  granted      boolean,                                    -- NULL tới khi trả lời
  PRIMARY KEY (request_id, item_code)
);
-- Loại B. Nguồn tạo yêu cầu: Hospital CRM (ngoài phạm vi) — MVP chỉ seed/admin. Chấp nhận → tạo access_grants(source='provider_data_request', expires_at = now() + window_days).

CREATE TABLE consent_purposes (
  code          text PRIMARY KEY CHECK (code IN ('device_data','ai_analysis','family_sharing','provider_sharing','emergency_location','notifications')),
  version       integer NOT NULL,
  title         text NOT NULL,
  body_markdown text NOT NULL,                             -- văn bản đã duyệt pháp lý
  required_for_device boolean NOT NULL DEFAULT false,
  default_expiry interval,                                 -- 'provider_sharing' = 30 ngày (seed hiện tại)
  published_at  timestamptz NOT NULL
);
CREATE TABLE consent_records (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL REFERENCES consent_purposes(code),
  purpose_version integer NOT NULL,
  granted     boolean NOT NULL,
  expires_at  timestamptz,
  source      text NOT NULL CHECK (source IN ('onboarding','settings','device_pairing','provider_request')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  ip_hash     text,
  client_label text
);
CREATE INDEX ON consent_records (user_id, purpose, recorded_at DESC);
-- Loại S. Append-only (trigger chặn UPDATE/DELETE). Trạng thái hiện tại = bản ghi mới nhất theo (user, purpose).
-- Giữ suốt đời tài khoản + thời hạn chứng minh [CẦN XÁC NHẬN pháp lý].
```

### 3.3 family

```sql
CREATE TABLE care_relationships (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- người xem (con)
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- người được theo dõi (bố)
  relation_label  text NOT NULL CHECK (char_length(relation_label) BETWEEN 1 AND 40),  -- "Bố" theo góc nhìn viewer
  role            text NOT NULL DEFAULT 'family' CHECK (role IN ('family','caregiver','emergency_contact')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  created_via_invitation_id uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  removed_at      timestamptz,
  CHECK (viewer_user_id <> subject_user_id)
);
CREATE UNIQUE INDEX ON care_relationships (viewer_user_id, subject_user_id) WHERE status = 'active';
CREATE INDEX ON care_relationships (subject_user_id) WHERE status = 'active';
-- Loại B. Gỡ quan hệ → thu hồi mọi grant viewer←subject (sự kiện). Giữ bản ghi removed 1 năm.

CREATE TABLE family_invitations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_phone_e164 text NOT NULL,
  invitee_name    text NOT NULL,
  relation_label  text NOT NULL,                       -- nhãn theo góc nhìn người mời
  direction       text NOT NULL CHECK (direction IN ('inviter_views_invitee','invitee_views_inviter')),
  token_hash      text NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','expired','cancelled')),
  expires_at      timestamptz NOT NULL,
  accepted_by     uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz
);
CREATE UNIQUE INDEX ON family_invitations (inviter_user_id, invitee_phone_e164) WHERE status = 'pending';
-- Loại B. Xóa 90 ngày sau khi kết thúc.

CREATE TABLE care_tasks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- việc chăm sóc cho ai
  created_by       uuid NOT NULL REFERENCES users(id),
  assignee_user_id uuid REFERENCES users(id),
  assignee_label   text,                                -- frontend hiện dùng chuỗi tên
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  kind             text CHECK (kind IN ('measure','medication','appointment','errand','other')),
  due_at           timestamptz,
  completed_at     timestamptz,
  completed_by     uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE INDEX ON care_tasks (subject_user_id, due_at) WHERE deleted_at IS NULL;
-- Loại B. Xóa cứng 1 năm sau khi hoàn thành/xóa mềm.
```

### 3.4 health-profile

```sql
CREATE TABLE health_profiles (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  height_cm      numeric(5,1) CHECK (height_cm BETWEEN 50 AND 250),
  blood_type     text CHECK (blood_type IN ('A+','A-','B+','B-','AB+','AB-','O+','O-','unknown')),
  smoking        text CHECK (smoking IN ('never','former','current','unspecified')),
  alcohol        text CHECK (alcohol IN ('none','occasional','regular','unspecified')),
  activity_level text CHECK (activity_level IN ('low','moderate','high','unspecified')),
  activity_goal_min smallint CHECK (activity_goal_min BETWEEN 0 AND 600),
  preferred_provider_id uuid REFERENCES healthcare_providers(id),     -- thẻ y tế: "Hospital preference"
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- Loại M. Cân nặng KHÔNG ở đây: là số đo (health_measurements metric 'weight'), giá trị onboarding được ghi như số đo nhập tay.

CREATE TABLE medical_history_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category    text NOT NULL CHECK (category IN ('condition','allergy','family_history','surgery','other')),
  label       text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),   -- nhãn tự khai ("Tăng huyết áp")
  code_system text,                                     -- ICD-10 khi có nguồn xác minh (dài hạn)
  code        text,
  note        text CHECK (char_length(note) <= 500),
  source      text NOT NULL DEFAULT 'self_reported' CHECK (source IN ('self_reported','provider_verified')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX ON medical_history_items (user_id, category) WHERE deleted_at IS NULL;
-- Loại M. Đọc bởi người khác cần scope 'records'.
```

### 3.4.1 Triển khai Phase 20 (migration `20261205000000_identity_consent`, `20261205000100_medical_history_status`)
Khác với DDL thiết kế ở trên (bản đã triển khai là bản đúng):
- `user_profiles.onboarding_completed_at timestamptz` (NULL = chưa hoàn tất onboarding; lần hoàn tất đầu tiên được giữ).
- `health_profiles`: thêm `goals text[]` (≤ 10), `medical_history_status` (`none_known`/`provided`, NULL = chưa trả lời); **bỏ** `activity_goal_min` và giá trị `unspecified` (NULL thay cho "không rõ"); `preferred_provider_id` chưa có FK (bảng `healthcare_providers` ở Phase 26) và API chỉ nhận NULL.
- `medical_history_items`: thêm `since date`; bỏ `code_system`/`code` (chưa có nguồn mã hóa xác minh); chỉ mục một phần `(user_id, category) WHERE deleted_at IS NULL`.
- `consent_records`: đúng thiết kế; thêm chỉ mục `(user_id, recorded_at DESC, id DESC)` cho lịch sử; trigger `consent_records_no_update_delete` chặn UPDATE/DELETE với mọi role; `puso_app` chỉ SELECT/INSERT. `consent_purposes` giữ nguyên cột đã có (`default_expiry_days`, `published_at` nullable, version 0 = bản nháp).
- `deletion_requests` (mới, không có trong thiết kế gốc): `id, user_id, status (pending/cancelled/completed), requested_at, scheduled_for, ip_hash`; chỉ mục duy nhất một phần `(user_id) WHERE status='pending'`. Chỉ ghi nhận yêu cầu; không có hàng nào chuyển sang `completed` ở Phase 20 vì chưa có quy trình xóa.

### 3.5 health-data

```sql
CREATE TABLE metric_definitions (
  code            text PRIMARY KEY,   -- heart_rate, hrv, blood_pressure, spo2, sleep_duration, sleep_deep, steps, active_minutes, temperature, stress_index, weight, glucose (HEALTH_DATA_ARCHITECTURE §1)
  display_name    text NOT NULL,
  unit            text NOT NULL,
  value_kind      text NOT NULL CHECK (value_kind IN ('instant','interval_sum','session')),
  has_value2      boolean NOT NULL DEFAULT false,      -- huyết áp: tâm trương
  manual_allowed  boolean NOT NULL,                    -- khớp ManualMetric: bp, hr, spo2, weight, temperature, glucose, sleep_duration
  allowed_sources text[] NOT NULL,
  tech_min        numeric NOT NULL, tech_max numeric NOT NULL,         -- giới hạn kỹ thuật (validateManual)
  tech2_min       numeric, tech2_max numeric,
  decimals        smallint NOT NULL,
  rollup          text NOT NULL CHECK (rollup IN ('avg','sum','last'))
);
-- Dữ liệu tham chiếu, seed bằng migration. KHÔNG chứa ngưỡng lâm sàng.

CREATE TABLE health_measurements (
  id               bigint GENERATED ALWAYS AS IDENTITY,
  public_id        uuid NOT NULL DEFAULT gen_random_uuid(),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric           text NOT NULL REFERENCES metric_definitions(code),
  value            numeric(10,3) NOT NULL,
  value2           numeric(10,3),
  unit             text NOT NULL,
  measured_at      timestamptz NOT NULL,
  measured_until   timestamptz,                        -- interval/session (giấc ngủ, bước chân)
  ingested_at      timestamptz NOT NULL DEFAULT now(),
  source           text NOT NULL CHECK (source IN ('watch','cuff','manual','verified_record','import')),
  device_id        uuid REFERENCES devices(id),
  quality          text NOT NULL DEFAULT 'unknown' CHECK (quality IN ('good','fair','poor','unknown')),
  verification     text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified','device_reported','provider_verified')),
  reading_group_id uuid,                               -- gom nhóm: BP + nhịp tim đi kèm
  context          text CHECK (context IN ('fasting','post_meal','random','resting','sleep','exercise')),
  note             text CHECK (char_length(note) <= 200),
  idempotency_key  text NOT NULL,
  batch_id         uuid,
  created_by       uuid REFERENCES users(id),          -- người nhập (manual), NULL với thiết bị
  updated_at       timestamptz,
  deleted_at       timestamptz,
  metadata         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- chỉ dữ liệu kỹ thuật (signal_quality, sensor), có schema theo metric
  PRIMARY KEY (id, measured_at),
  UNIQUE (subject_user_id, source, idempotency_key, measured_at),
  UNIQUE (public_id, measured_at),
  CHECK (source <> 'manual' OR (device_id IS NULL AND verification = 'unverified' AND created_by IS NOT NULL)),
  CHECK (source NOT IN ('watch','cuff') OR device_id IS NOT NULL),
  CHECK (measured_until IS NULL OR measured_until >= measured_at)
) PARTITION BY RANGE (measured_at);
-- Partition theo tháng, tạo trước 3 tháng bằng job; default partition bắt dữ liệu lệch giờ.
CREATE INDEX ON health_measurements (subject_user_id, metric, measured_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ON health_measurements (subject_user_id, source, measured_at DESC) WHERE source = 'manual' AND deleted_at IS NULL;
-- Loại H. Giữ suốt đời tài khoản (dữ liệu của người dùng); xóa khi xóa tài khoản / yêu cầu xóa [CẦN XÁC NHẬN].
-- Ràng buộc CHECK bảo đảm số nhập tay không bao giờ mang nhãn thiết bị/đã xác minh (nguyên tắc frontend).

CREATE TABLE measurement_revisions (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  measurement_id  bigint NOT NULL,
  measured_at     timestamptz NOT NULL,
  revision_no     integer NOT NULL,
  previous        jsonb NOT NULL,                      -- {value, value2, measured_at, context, note}
  change_type     text NOT NULL CHECK (change_type IN ('update','delete')),
  changed_by      uuid NOT NULL REFERENCES users(id),
  changed_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (measurement_id, measured_at) REFERENCES health_measurements (id, measured_at),
  UNIQUE (measurement_id, revision_no)
);
-- Loại H. Lịch sử sửa/xóa số nhập tay (bằng chứng lâm sàng); cùng vòng đời với số đo.

CREATE TABLE ingestion_batches (
  id              uuid PRIMARY KEY,                    -- client tạo (UUID) = khóa idempotency của lô
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id       uuid REFERENCES devices(id),
  session_id      uuid REFERENCES auth_sessions(id),
  received_at     timestamptz NOT NULL DEFAULT now(),
  record_count    integer NOT NULL,
  accepted_count  integer NOT NULL,
  duplicate_count integer NOT NULL,
  rejected_count  integer NOT NULL,
  rejections      jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{index, reason}] — không chứa giá trị
  first_measured_at timestamptz, last_measured_at timestamptz,
  payload_sha256  text NOT NULL
);
-- Loại D. Giữ 180 ngày.

CREATE TABLE measurement_rollups_hourly (
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric          text NOT NULL REFERENCES metric_definitions(code),
  bucket_start    timestamptz NOT NULL,
  sample_count    integer NOT NULL,
  min_value numeric(10,3), max_value numeric(10,3), avg_value numeric(10,3), sum_value numeric(12,3), last_value numeric(10,3),
  avg_value2 numeric(10,3), min_value2 numeric(10,3), max_value2 numeric(10,3),
  manual_count    integer NOT NULL DEFAULT 0,
  poor_quality_count integer NOT NULL DEFAULT 0,
  computed_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_user_id, metric, bucket_start)
);
CREATE TABLE measurement_rollups_daily (LIKE measurement_rollups_hourly INCLUDING ALL);
ALTER TABLE measurement_rollups_daily ADD COLUMN local_date date;   -- ngày theo time_zone của user
-- Loại H. Dữ liệu dẫn xuất — có thể xóa & tính lại từ health_measurements. Hourly giữ 400 ngày; daily giữ suốt đời.

CREATE TABLE personal_baselines (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric          text NOT NULL REFERENCES metric_definitions(code),
  method_code     text NOT NULL,                       -- vd 'median_28d_v1' — phương pháp có version, cần duyệt
  window_start    timestamptz NOT NULL, window_end timestamptz NOT NULL,
  value numeric(10,3), value2 numeric(10,3),
  sample_count    integer NOT NULL,
  status          text NOT NULL CHECK (status IN ('sufficient','insufficient_data')),
  computed_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON personal_baselines (subject_user_id, metric, computed_at DESC);
-- Loại H. Giữ lịch sử 2 năm (để giải thích thay đổi).
```

### 3.6 devices

```sql
CREATE TABLE devices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_number    text NOT NULL UNIQUE,                 -- định dạng nhà sản xuất [EXT]
  model            text NOT NULL CHECK (model IN ('puso_watch_s2','puso_cuff')),
  hardware_revision text,
  firmware_version text,
  battery_pct      smallint CHECK (battery_pct BETWEEN 0 AND 100),
  last_seen_at     timestamptz,                         -- lần app báo cáo gần nhất
  last_sync_at     timestamptz,
  sensor_status    jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{id, ok, code}] — mã, không phải văn bản UI
  public_key       bytea,                               -- nếu phần cứng hỗ trợ ký dữ liệu [EXT]
  lifecycle_status text NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active','retired','lost','rma')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
-- Loại D. Bản ghi thiết bị tồn tại độc lập với người dùng (chuyển chủ, bảo hành).

CREATE TABLE device_assignments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id        uuid NOT NULL REFERENCES devices(id),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- người đeo
  assigned_by      uuid NOT NULL REFERENCES users(id),                     -- người ghép (có thể là con ghép cho bố)
  display_name     text,                                                   -- "PUSO Watch – Bố"
  valid_from       timestamptz NOT NULL DEFAULT now(),
  valid_to         timestamptz,
  end_reason       text CHECK (end_reason IN ('unpaired','transferred','replaced','lost','account_deleted'))
);
CREATE UNIQUE INDEX ON device_assignments (device_id) WHERE valid_to IS NULL;
CREATE INDEX ON device_assignments (subject_user_id) WHERE valid_to IS NULL;
-- Loại D. Giữ vĩnh viễn (để xác định số đo cũ thuộc ai). Ghép cho người khác cần người đó đồng ý [CẦN XÁC NHẬN].

CREATE TABLE device_sync_logs (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id     uuid NOT NULL REFERENCES devices(id),
  batch_id      uuid REFERENCES ingestion_batches(id),
  reported_at   timestamptz NOT NULL DEFAULT now(),
  battery_pct   smallint, firmware_version text, connection text CHECK (connection IN ('connected','disconnected','unknown')),
  wearing_status text CHECK (wearing_status IN ('worn','not_worn','unknown')),
  sensor_status jsonb
);
CREATE INDEX ON device_sync_logs (device_id, reported_at DESC);
-- Loại D. Giữ 90 ngày.

CREATE TABLE firmware_releases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model         text NOT NULL,
  version       text NOT NULL,
  release_notes text NOT NULL,
  size_bytes    bigint,
  min_battery_pct smallint NOT NULL DEFAULT 30,       -- UI 19b "yêu cầu trên 30%"
  published_at  timestamptz,
  UNIQUE (model, version)
);
-- Nguồn: nhà sản xuất [EXT]. Gói firmware không lưu ở backend trong thiết kế này.
```

### 3.7 alerts

```sql
CREATE TABLE alert_rules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL,
  version         integer NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('clinical','technical')),
  definition      jsonb NOT NULL,                      -- tham số rule (do clinical owner cung cấp)
  severity        text NOT NULL CHECK (severity IN ('monitor','attention','recommended_checkup','urgent','emergency')),
  approval_status text NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft','approved','retired')),
  clinical_owner  text,                                -- bắt buộc với kind='clinical' khi approved
  evidence_ref    text,
  approved_wording jsonb,                              -- tiêu đề/giải thích/hành động đã duyệt
  approved_at     timestamptz,
  cooldown        interval NOT NULL DEFAULT '24 hours',
  UNIQUE (code, version),
  CHECK (kind <> 'clinical' OR approval_status <> 'approved' OR (clinical_owner IS NOT NULL AND evidence_ref IS NOT NULL))
);
-- Ràng buộc: rule lâm sàng không thể ở trạng thái approved nếu thiếu người chịu trách nhiệm lâm sàng + nguồn bằng chứng (DOCX XLV).

CREATE TABLE health_alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rule_id         uuid NOT NULL REFERENCES alert_rules(id),
  severity        text NOT NULL,
  state           text NOT NULL DEFAULT 'new' CHECK (state IN ('new','acknowledged','follow_up','resolved')),
  dedup_key       text NOT NULL,
  triggered_at    timestamptz NOT NULL DEFAULT now(),
  data_window     tstzrange NOT NULL,                  -- cửa sổ dữ liệu đã dùng
  evidence        jsonb NOT NULL,                      -- tham chiếu public_id số đo + giá trị tóm tắt hiển thị
  resolved_at     timestamptz
);
CREATE UNIQUE INDEX ON health_alerts (subject_user_id, rule_id, dedup_key) WHERE state <> 'resolved';
CREATE INDEX ON health_alerts (subject_user_id, triggered_at DESC);
-- Loại H/A. Giữ suốt đời tài khoản (lịch sử cảnh báo là một phần hồ sơ) [CẦN XÁC NHẬN].

CREATE TABLE alert_recipients (
  alert_id   uuid NOT NULL REFERENCES health_alerts(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at    timestamptz,
  notified_at timestamptz,
  PRIMARY KEY (alert_id, user_id)
);
-- Quyền xem vẫn kiểm tra grant tại thời điểm đọc (recipient chỉ là trạng thái đã đọc/đã báo).

CREATE TABLE alert_events (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id  uuid NOT NULL REFERENCES health_alerts(id) ON DELETE CASCADE,
  from_state text, to_state text NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  note      text CHECK (char_length(note) <= 500),
  at        timestamptz NOT NULL DEFAULT now()
);
```

### 3.8 emergency

```sql
CREATE TABLE emergency_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trigger_source   text NOT NULL CHECK (trigger_source IN ('app_hold','app_confirm','watch','phone')),
  state            text NOT NULL CHECK (state IN ('countdown','active','cancelled','resolved')),
  dispatch_status  text NOT NULL DEFAULT 'not_supported' CHECK (dispatch_status IN ('not_supported','requested','accepted','dispatched','failed')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  activated_at     timestamptz, cancelled_at timestamptz, resolved_at timestamptz,
  location_lat     numeric(9,6), location_lng numeric(9,6), location_accuracy_m integer, location_captured_at timestamptz,
  CHECK ((location_lat IS NULL) = (location_lng IS NULL))
);
CREATE UNIQUE INDEX ON emergency_events (subject_user_id) WHERE state IN ('countdown','active');
-- Loại M. Vị trí chỉ được ghi khi consent 'emergency_location' còn hiệu lực; xóa tọa độ sau 30 ngày kể từ resolved [CẦN XÁC NHẬN].

CREATE TABLE emergency_timeline_entries (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id  uuid NOT NULL REFERENCES emergency_events(id) ON DELETE CASCADE,
  at        timestamptz NOT NULL DEFAULT now(),
  kind      text NOT NULL CHECK (kind IN ('created','activated','cancelled','location_captured','contact_notified','contact_notify_failed','contact_acknowledged','dispatch_not_supported','resolved')),
  actor_user_id uuid REFERENCES users(id),
  target_user_id uuid REFERENCES users(id)
);
-- Chỉ ghi điều đã xảy ra thật (không có 'dispatched' khi chưa có đối tác).

CREATE TABLE emergency_contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_user_id uuid REFERENCES users(id),           -- nếu là người dùng PUSO
  name        text NOT NULL, phone_e164 text NOT NULL, relation_label text NOT NULL,
  priority    smallint NOT NULL CHECK (priority BETWEEN 1 AND 5),
  UNIQUE (user_id, priority)
);
-- Loại M (PII của bên thứ ba). Chỉ chủ sở hữu đọc/ghi; hiển thị trên thẻ y tế cho người có 'sos'.
```

### 3.9 notifications

```sql
CREATE TABLE notifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category         text NOT NULL CHECK (category IN ('alert','appointment','device','medication','family','program','system','emergency')),
  priority         text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','emergency')),
  template_code    text NOT NULL,                       -- nội dung render từ template + params (không lưu văn bản tự do chứa giá trị đo)
  params           jsonb NOT NULL DEFAULT '{}'::jsonb,
  about_subject_id uuid REFERENCES users(id),          -- thông báo về dữ liệu của người khác
  about_scope      text,                                -- scope cần có để còn thấy thông báo
  link_path        text CHECK (link_path ~ '^/[a-z0-9/_\-?=&]*$'),
  dedup_key        text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  read_at          timestamptz,
  expires_at       timestamptz
);
CREATE INDEX ON notifications (recipient_user_id, created_at DESC);
CREATE UNIQUE INDEX ON notifications (recipient_user_id, dedup_key) WHERE dedup_key IS NOT NULL AND read_at IS NULL;
-- Loại B. Xóa sau 180 ngày.

CREATE TABLE notification_deliveries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel         text NOT NULL CHECK (channel IN ('in_app','push','sms','email')),
  status          text NOT NULL CHECK (status IN ('queued','sent','failed','suppressed')),
  attempts        smallint NOT NULL DEFAULT 0,
  provider_ref    text, last_error_code text,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
-- Loại S. 90 ngày.

CREATE TABLE notification_preferences (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  quiet_from  time, quiet_to time,
  channels    jsonb NOT NULL DEFAULT '{}'::jsonb,       -- {category: [channels]}
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE push_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES auth_sessions(id) ON DELETE CASCADE,
  platform    text NOT NULL CHECK (platform IN ('ios','android','web')),
  token_encrypted bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
-- Mở rộng. Token xóa khi phiên bị thu hồi.
```

### 3.10 care-directory & appointments

```sql
CREATE TABLE healthcare_providers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  address       text NOT NULL,
  lat numeric(9,6), lng numeric(9,6),
  phone         text,
  hours_text    text,
  specialties   text[] NOT NULL DEFAULT '{}',
  tagline       text,
  partner_status text NOT NULL DEFAULT 'listed' CHECK (partner_status IN ('listed','partner','unlisted')),
  data_connection text NOT NULL DEFAULT 'none' CHECK (data_connection IN ('none','read_results','sync')),
  active        boolean NOT NULL DEFAULT true
);
CREATE INDEX ON healthcare_providers USING gin (specialties);
-- Loại B (dữ liệu tham chiếu). Nguồn: PUSO vận hành nhập [CẦN XÁC NHẬN quy trình].

CREATE TABLE doctors (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id   uuid NOT NULL REFERENCES healthcare_providers(id),
  full_name     text NOT NULL, title text,
  specialty     text NOT NULL,
  experience_years smallint,
  languages     text[] NOT NULL DEFAULT '{vi}',
  bio           text,
  fee_vnd       integer CHECK (fee_vnd >= 0),
  active        boolean NOT NULL DEFAULT true
);
CREATE TABLE doctor_availability_slots (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id   uuid NOT NULL REFERENCES doctors(id),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL CHECK (ends_at > starts_at),
  capacity    smallint NOT NULL DEFAULT 1,
  source      text NOT NULL CHECK (source IN ('manual','provider_feed')),
  UNIQUE (doctor_id, starts_at)
);
-- Không có nguồn lịch trống thật → UI hiện dùng 6 khung cố định; xem FRONTEND_API_MAPPING.

CREATE TABLE appointments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booked_by        uuid NOT NULL REFERENCES users(id),
  doctor_id        uuid NOT NULL REFERENCES doctors(id),
  provider_id      uuid NOT NULL REFERENCES healthcare_providers(id),
  starts_at        timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','completed','cancelled','declined','no_show')),
  reason           text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 300),
  note             text,
  fee_vnd_estimate integer,
  external_ref     text,                                -- mã bên bệnh viện (khi tích hợp)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX appointments_no_double_booking ON appointments (doctor_id, starts_at) WHERE status IN ('pending','confirmed');
CREATE INDEX ON appointments (patient_user_id, starts_at DESC);
-- Loại B/M. Giữ suốt đời tài khoản. Frontend 'upcoming' = pending|confirmed trong tương lai (adapter ánh xạ, hiển thị "chờ xác nhận" cho pending).

CREATE TABLE appointment_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('requested','rescheduled','cancelled','confirmed','declined','completed','reminder_sent')),
  previous_starts_at timestamptz,
  actor_user_id uuid REFERENCES users(id),
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE follow_up_instructions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  items          jsonb NOT NULL,                       -- [{text, kind}] từ bác sĩ — chỉ do cơ sở y tế/nguồn xác minh tạo
  source         text NOT NULL CHECK (source IN ('provider','provider_verified_upload')),
  next_visit_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
-- Loại M. MVP: không có nguồn tạo (cần Hospital CRM) → màn 75 hiển thị trạng thái "chưa có hướng dẫn".
```

### 3.11 medications

```sql
CREATE TABLE medications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  dose_text       text NOT NULL,                       -- "5mg", "1 viên" — văn bản, không tính liều
  instructions    text,                                -- mealNote: "Sau ăn"
  purpose         text,
  source          text NOT NULL CHECK (source IN ('user_entered','verified_prescription')),
  prescription_record_id uuid REFERENCES health_records(id),
  created_by      uuid NOT NULL REFERENCES users(id),
  active          boolean NOT NULL DEFAULT true,
  started_on      date, ended_on date,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON medications (subject_user_id) WHERE active;

CREATE TABLE medication_schedules (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id  uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  time_of_day    time NOT NULL,                        -- giờ địa phương của subject
  days_of_week   smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
  valid_from     date NOT NULL, valid_to date
);

CREATE TABLE dose_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id  uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  schedule_id    uuid REFERENCES medication_schedules(id),
  scheduled_for  timestamptz NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','taken','missed','skipped')),
  recorded_at    timestamptz,
  recorded_by    uuid REFERENCES users(id),
  UNIQUE (medication_id, scheduled_for)
);
CREATE INDEX ON dose_events (medication_id, scheduled_for DESC);
-- Loại M. Sinh trước 7 ngày bằng job; 'missed' khi quá scheduled_for + cửa sổ (cấu hình sản phẩm, mặc định 2 h) [CẦN XÁC NHẬN].
-- Tuân thủ = taken / (taken+missed) trong cửa sổ; tính trong truy vấn.
```

### 3.12 records, files, reports

```sql
CREATE TABLE file_objects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key   text NOT NULL UNIQUE,                  -- không đoán được, không chứa PII
  declared_mime text NOT NULL, detected_mime text,
  size_bytes    bigint CHECK (size_bytes BETWEEN 1 AND 15728640),
  sha256        text,
  scan_status   text NOT NULL DEFAULT 'pending_upload' CHECK (scan_status IN ('pending_upload','pending_scan','clean','infected','failed')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
-- Loại M. Tệp chỉ phát hành khi scan_status='clean'. Xóa object khi deleted_at + 30 ngày.

CREATE TABLE health_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('lab','prescription','imaging','visit','discharge','upload')),
  origin          text NOT NULL CHECK (origin IN ('verified_record','user_upload','device')),
  verification    text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified','provider_verified')),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  record_date     date NOT NULL,
  provider_id     uuid REFERENCES healthcare_providers(id),
  provider_name   text,
  summary         text,
  structured      jsonb,                               -- kết quả có cấu trúc khi nguồn xác minh cung cấp
  file_id         uuid REFERENCES file_objects(id),
  uploaded_by     uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CHECK (origin <> 'user_upload' OR verification = 'unverified')
);
CREATE INDEX ON health_records (subject_user_id, record_date DESC) WHERE deleted_at IS NULL;
-- Loại M. Giữ suốt đời tài khoản.

CREATE TABLE health_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- người tạo/xem
  kind            text NOT NULL CHECK (kind IN ('personal','family')),
  period          tstzrange NOT NULL,
  content         jsonb NOT NULL,                      -- sections (khớp ReportSection) — chỉ dữ liệu được phép lúc tạo
  excluded        jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{subjectId, scopes}]
  generator_version text NOT NULL,
  pdf_file_id     uuid REFERENCES file_objects(id),
  generated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE report_shares (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id        uuid NOT NULL REFERENCES health_reports(id) ON DELETE CASCADE,
  shared_by        uuid NOT NULL REFERENCES users(id),
  recipient_type   text NOT NULL CHECK (recipient_type IN ('user','provider','link')),
  recipient_user_id uuid REFERENCES users(id),
  recipient_provider_id uuid REFERENCES healthcare_providers(id),
  link_token_hash  text UNIQUE,
  expires_at       timestamptz NOT NULL,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at <= created_at + interval '90 days')
);
-- Loại M. Báo cáo gia đình chỉ được chia sẻ nếu mọi subject trong đó đã cấp grant cho người nhận [CẦN XÁC NHẬN] — mặc định: chỉ chia sẻ báo cáo cá nhân ra ngoài gia đình.
-- Snapshot xóa 1 năm sau khi tạo; share hết hạn xóa sau 90 ngày.
```

### 3.13 programs & goals

```sql
CREATE TABLE prevention_programs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL UNIQUE,
  name           text NOT NULL,
  total_weeks    smallint NOT NULL CHECK (total_weeks BETWEEN 1 AND 104),
  phases         jsonb NOT NULL,                       -- lộ trình (nội dung đã duyệt lâm sàng)
  content_status text NOT NULL DEFAULT 'draft' CHECK (content_status IN ('draft','medical_review','approved','retired')),
  clinical_owner text
);
CREATE TABLE program_enrollments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id      uuid NOT NULL REFERENCES prevention_programs(id),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrolled_by     uuid NOT NULL REFERENCES users(id),
  supervising_doctor_id uuid REFERENCES doctors(id),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('pending_consent','active','completed','withdrawn')),
  started_on      date NOT NULL,
  baseline_snapshot jsonb,                             -- {bpSys, bpDia, measuredAt} tại lúc ghi danh
  UNIQUE (program_id, subject_user_id, started_on)
);
CREATE UNIQUE INDEX ON program_enrollments (program_id, subject_user_id) WHERE status IN ('pending_consent','active');
CREATE TABLE enrollment_actions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES program_enrollments(id) ON DELETE CASCADE,
  label         text NOT NULL, due_on date NOT NULL,
  done_at       timestamptz, done_by uuid REFERENCES users(id)
);
CREATE TABLE health_goals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category        text NOT NULL CHECK (category IN ('activity','blood_pressure','sleep','hydration','weight','medication','checkup')),
  label           text NOT NULL,
  target_value    numeric NOT NULL CHECK (target_value > 0),
  unit            text NOT NULL,
  period          text NOT NULL CHECK (period IN ('daily','weekly')),
  reminder_time   time,
  frequency_per_week smallint CHECK (frequency_per_week BETWEEN 1 AND 7),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE goal_check_ins (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id   uuid NOT NULL REFERENCES health_goals(id) ON DELETE CASCADE,
  local_date date NOT NULL,
  amount    numeric NOT NULL CHECK (amount > 0),
  source    text NOT NULL CHECK (source IN ('manual','derived_from_measurements')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON goal_check_ins (goal_id, local_date);
-- Loại B/H. Ngưỡng/gợi ý mục tiêu ("30 phút phù hợp với nhịp tim nghỉ") phải là nội dung đã duyệt — không tính trong DB.
```

### 3.14 ai & risk

```sql
CREATE TABLE ai_conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  expires_at timestamptz NOT NULL                      -- mặc định 30 ngày [CẦN XÁC NHẬN]
);
CREATE TABLE ai_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant','system_refusal')),
  content         text NOT NULL CHECK (char_length(content) <= 4000),
  subjects_in_context uuid[] NOT NULL DEFAULT '{}',    -- những subject có dữ liệu được đưa vào ngữ cảnh
  scopes_in_context text[] NOT NULL DEFAULT '{}',
  provider        text, model text, prompt_version text,
  guardrail_flags text[] NOT NULL DEFAULT '{}',
  links           jsonb,                               -- [{label, path}] — path nội bộ
  created_at      timestamptz NOT NULL DEFAULT now()
);
-- Loại A. Xóa theo expires_at của conversation. Không dùng để huấn luyện nếu chưa có consent 'research' (chưa thiết kế).

CREATE TABLE ai_insights (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('daily_summary','trend_explanation','alert_explanation','data_gap')),
  title           text NOT NULL, body text NOT NULL, advice text,
  disclaimer      text NOT NULL,
  generator       text NOT NULL CHECK (generator IN ('template','llm')),
  generator_version text NOT NULL,
  input_window    tstzrange NOT NULL,
  input_refs      jsonb NOT NULL,                      -- metric + rollup bucket ids đã dùng
  data_quality    text NOT NULL CHECK (data_quality IN ('good','limited','poor','none')),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ai_insights (subject_user_id, created_at DESC);
-- Loại A. Giữ 1 năm.

CREATE TABLE risk_model_versions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL, version text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('rules','ml')),
  validation_status text NOT NULL DEFAULT 'development' CHECK (validation_status IN ('development','clinical_validation','approved','suspended','retired')),
  clinical_owner   text, model_card_ref text, min_data_completeness numeric(3,2),
  approved_at      timestamptz,
  UNIQUE (code, version)
);
CREATE TABLE risk_assessments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model_version_id uuid NOT NULL REFERENCES risk_model_versions(id),
  status           text NOT NULL CHECK (status IN ('computed','insufficient_data','withheld_low_confidence','not_available')),
  category         text CHECK (category IN ('low','moderate','elevated')),   -- không có xác suất số
  data_completeness numeric(3,2) NOT NULL,
  confidence       text CHECK (confidence IN ('low','medium','high')),
  factors          jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{code, kind: risk|protective|unknown, evidenceRef}]
  input_window     tstzrange NOT NULL,
  input_refs       jsonb NOT NULL,
  computed_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'computed' OR category IS NULL)
);
CREATE INDEX ON risk_assessments (subject_user_id, computed_at DESC);
-- Loại A. Chỉ ghi khi model_version.validation_status='approved' (kiểm tra ở ứng dụng + trigger). Giữ suốt đời tài khoản.
```

### 3.15 audit & common

```sql
CREATE TABLE audit_logs (
  id             bigint GENERATED ALWAYS AS IDENTITY,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  request_id     text,
  actor_type     text NOT NULL CHECK (actor_type IN ('user','provider','system','admin')),
  actor_user_id  uuid,                                 -- không FK: log phải tồn tại sau khi xóa user
  actor_provider_id uuid,
  action         text NOT NULL,                        -- 'health.vitals.read', 'access.grant.revoke', ...
  subject_user_id uuid,
  resource_type  text, resource_id text,
  scope          text,
  outcome        text NOT NULL CHECK (outcome IN ('allowed','denied','error')),
  purpose        text,
  ip_hash        text, client_label text,
  details        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- KHÔNG chứa giá trị sức khỏe
  PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);
CREATE INDEX ON audit_logs (subject_user_id, occurred_at DESC);
CREATE INDEX ON audit_logs (actor_user_id, occurred_at DESC);
-- Loại S. Trigger BEFORE UPDATE OR DELETE → RAISE. Role ứng dụng chỉ có INSERT/SELECT. Giữ tối thiểu 2 năm [CẦN XÁC NHẬN pháp lý]; partition cũ chuyển lưu trữ lạnh.

CREATE TABLE idempotency_keys (
  key           text NOT NULL,
  user_id       uuid NOT NULL,
  route         text NOT NULL,
  request_hash  text NOT NULL,
  response_status smallint, response_body jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route, key)
);
-- Xóa sau 24 h. Cùng key + request khác → 422 IDEMPOTENCY_KEY_REUSED.

CREATE TABLE outbox_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type         text NOT NULL,
  payload      jsonb NOT NULL,                         -- chỉ id
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts     smallint NOT NULL DEFAULT 0
);
CREATE INDEX ON outbox_events (created_at) WHERE published_at IS NULL;
-- Ghi cùng giao dịch nghiệp vụ; worker đọc và đẩy vào BullMQ. Xóa sau 7 ngày khi đã publish.
```

## 4. Quyền ở tầng database

| Role PostgreSQL | Quyền |
|---|---|
| `puso_migrator` | DDL; chỉ dùng trong CI/CD migration |
| `puso_app` | SELECT/INSERT/UPDATE/DELETE trên bảng nghiệp vụ; **chỉ INSERT/SELECT** trên `audit_logs`, `consent_records`; không có quyền DDL |
| `puso_readonly` | SELECT trên view đã ẩn danh hóa (vận hành, sau này) |

Row-Level Security (RLS): **không dùng ở MVP** — quyết định truy cập phức tạp (grant + consent + quan hệ + hết hạn) nằm ở `access` module; RLS trùng lặp logic và khó kiểm thử với Prisma. Xem lại khi có nhiều client truy cập DB trực tiếp (BD-07).

## 5. Vòng đời & lưu giữ (tóm tắt)

| Nhóm | Lưu giữ đề xuất | Trạng thái |
|---|---|---|
| Số đo, hồ sơ y tế, cảnh báo, lịch hẹn, thuốc | Suốt đời tài khoản; xóa/ẩn danh khi xóa tài khoản | **[CẦN XÁC NHẬN pháp lý]** — đặc biệt nếu PUSO trở thành bên lưu giữ hồ sơ bệnh án |
| Rollup giờ | 400 ngày (tính lại được) | Kỹ thuật |
| Phiên, refresh token | 90 ngày sau khi hết hạn | Kỹ thuật |
| OTP | 24 giờ | Kỹ thuật |
| Audit log, consent records, access grants | ≥ 2 năm, không sửa | **[CẦN XÁC NHẬN pháp lý]** |
| Hội thoại AI | 30 ngày | **[CẦN XÁC NHẬN]** |
| Vị trí SOS | 30 ngày sau khi kết thúc sự kiện | **[CẦN XÁC NHẬN]** |
| Thông báo | 180 ngày | Sản phẩm |
| Backup | Xem DEPLOYMENT_ARCHITECTURE §7 | — |

## Phase 21 — sai khác triển khai so với DDL thiết kế
Migration `20261206000000_email_not_identifier`, `…000100_access_family`, `…000200_grants_cascade_erasure`.
- `users.email`: bỏ ràng buộc duy nhất (BD-37).
- `access_grants`: **một dòng mỗi scope**; thêm `grant_set_id` (nhóm thao tác, là `Grant.id` của API), `revoke_reason` (`user|replaced|consent_withdrawn|relationship_removed|…`, CHECK cặp với `revoked_at`), `source`, `metric_filter`; CHECK `granted_by = subject_user_id`, grantee ≠ subject; trigger chỉ-thêm-và-thu-hồi (chặn sửa, chặn DELETE trực tiếp; cho phép khi `pg_trigger_depth() > 1` do xóa người dùng).
- `family_invitations`: **không có `token_hash`** (BD-38); lưu số E.164 được mời; một `pending` mỗi (người mời, số); trạng thái cuối bất biến.
- `care_relationships`: `role ∈ {family, caregiver, emergency_contact}` (không có `guardian`); `removed` là trạng thái cuối; một `active` mỗi cặp.
- `access_requests`: mảng `scopes` thay vì bảng con; `status` thêm `expired`; một `pending` mỗi (requester, subject).
- `provider_data_requests` (+`_items`): `responded_by` = subject; không FK `provider_id` (Phase 26).
- Quyền `puso_app`: SELECT, INSERT, UPDATE; không DELETE/TRUNCATE.

## Phase 22 — sai khác triển khai so với DDL thiết kế (migration `20261207000000_health_data`)

Migration tiến duy nhất (không sửa migration cũ). Sai khác so với §3.5 thiết kế:

| Hạng mục | Thiết kế | Thực tế |
|---|---|---|
| `health_measurements` | PK `(id, measured_at)`, UNIQUE `(subject, source, key, measured_at)` | PK `(id, measured_at)`, `UNIQUE (public_id, measured_at)`; **không** UNIQUE theo khóa idempotency (xem `measurement_keys`). Cột thêm: `public_id` (id công khai), `variant` (`''` nếu không có), `idempotency_key`, `updated_at`. `device_id` chưa có FK (Phase 23) |
| `measurement_keys` | không có | PK `(subject_user_id, source, idempotency_key)` + `payload_sha256` + `measurement_public_id`; đăng ký idempotency **toàn cục** xuyên partition (BD-44) |
| `measurement_revisions` | FK vào số đo | không FK (bảng partition); `UNIQUE (measurement_public_id, revision_no)`; `previous` jsonb |
| `ingestion_batches` | PK `batch_id` | PK `(subject_user_id, id)`, `payload_sha256`, `result` jsonb (kết quả được phát lại nguyên văn) |
| `measurement_rollups_hourly/daily` | khóa `(subject, metric, bucket)` | khóa thêm `variant`; daily có `local_date`, `time_zone`; cột `used_count`, `poor_count`, `manual_count`, thống kê thành phần 2 |
| `personal_baselines` | bảng | **không tạo** — baseline tính lúc đọc (BD-48) |
| `metric_definitions` | — | thêm `stale_after_hours`, `variant_kind` (`method|context`), `variants[]` |

**Partition:** `PARTITION BY RANGE (measured_at)` theo tháng, tên `health_measurements_pYYYYMM`, partition `health_measurements_default`; migration tạo tháng −3…+3. Hàm `SECURITY DEFINER` (chỉ role app được `EXECUTE`): `ensure_health_partitions(from_month, to_month)` (tạo + chuyển dòng từ DEFAULT, biên 2000-01 … hiện tại + 24 tháng) và `health_default_partition_rows()`. Index: `health_measurements_latest_idx`, `health_measurements_list_idx` (từng phần, `WHERE deleted_at IS NULL`), `health_measurements_group_idx` (từng phần theo `reading_group_id`) — **chỉ có trong SQL** (Prisma không biểu diễn được); test migration kiểm tra sự tồn tại. CHECK: NaN bị loại; `measured_until ≥ measured_at`; nhập tay ⇒ không `device_id`, `unverified`, có `created_by`; watch/cuff ⇒ có `device_id`, `device_reported`; `provider_verified ⇔ verified_record`; huyết áp ⇔ có `value2` và tâm thu > tâm trương; biến thể HRV/glucose hợp lệ, metric khác `variant=''`.

**Quyền role `puso_app`:** `health_measurements` SELECT/INSERT/UPDATE (không DELETE/TRUNCATE); `measurement_keys`, `measurement_revisions`, `ingestion_batches` SELECT/INSERT (chỉ thêm); hai bảng rollup đầy đủ CRUD (dữ liệu dẫn xuất); EXECUTE hai hàm partition. Xóa người dùng cascade qua FK; bản ghi `consent_records` chặn xóa (Phase 20, chưa đổi).

**Sao lưu/khôi phục:** `pg_dump -Fc`/`pg_restore` giữ nguyên cấu trúc partition, dòng ở partition thường và DEFAULT, đăng ký khóa, rollup, index SQL-only và quyền (kiểm thử `migrations.spec`). **Lưu giữ:** chưa có chính sách (không có job xóa/detach partition) — chờ quyết định pháp lý.

## Phase 24 — sai khác triển khai so với DDL thiết kế (migration `20261208000000_alerts_notifications_emergency`)

Forward-only; không seed hàng nào (registry quy tắc **rỗng**). 11 bảng: `alert_rules`, `health_alerts`, `alert_recipients`, `alert_events`, `notifications`, `notification_deliveries`, `notification_preferences`, `emergency_events`, `emergency_timeline_entries`, `emergency_recipients`, `emergency_contacts`. Prisma khai báo các bảng này; `interval`/`tstzrange` (`alert_rules.cooldown`, `health_alerts.data_window`) là `Unsupported(...)` nên hàng của hai bảng đó tạo bằng SQL thô; CHECK, trigger và partial index nằm riêng trong SQL (partial index: `health_alerts_open_dedup_idx`, `notifications_dedup_idx`, `notifications_unread_idx`, `notification_deliveries_status_idx`, `emergency_events_open_idx`, `emergency_contacts_linked_idx` — được `migrations.spec` canh giữ).

| Mục | Thiết kế gốc | Triển khai | Lý do |
|---|---|---|---|
| `alert_rules` | version, definition, severity, approval | + `enabled`, `retired_at`, `created_at`; CHECK `enabled ⇒ approved`, `approved ⇒ approved_wording/approved_at`, lâm sàng cần `clinical_owner`+`evidence_ref`; trigger `alert_rules_guard` (đã duyệt bất biến, `retired` cuối, chỉ xóa được bản nháp) | "chỉ quy tắc được duyệt chạy" phải do DB bảo đảm, không chỉ do code |
| `health_alerts` | state, dedup, window | partial unique index một cảnh báo mở / (đối tượng, quy tắc, điều kiện); trigger cấm sửa sự thật và sửa sau `resolved` | dedup đúng khi đồng thời; lịch sử không bị viết lại |
| `alert_events` | lịch sử chuyển trạng thái | chỉ-thêm với `puso_app` (không UPDATE/DELETE) | provenance |
| `notifications` | title/body | **không lưu văn bản**: `template_code`, `params` (chỉ id), `about_subject_id`, `about_scope`, `link_path`, `dedup_key`, **`source_key` + `UNIQUE(recipient_user_id, source_key)`** | không PHI; tạo idempotent; quyền tính lúc đọc |
| `notification_deliveries` | status `queued/sent/delivered/failed` | `queued, sent, failed, suppressed, not_supported` (**không `delivered`**), `UNIQUE(notification_id, channel)` | không có gì xác nhận đã tới thiết bị; kênh không nhà cung cấp phải trung thực |
| `notification_preferences` | cột kênh | `channels jsonb` dạng API `{inApp,push,sms}` + `quiet_from/quiet_to` (`time`) | khớp hợp đồng |
| `emergency_events` | trạng thái, vị trí | + `countdown_ends_at`, `resolution_outcome`, `resolution_note ≤ 300`; CHECK trạng thái↔mốc thời gian, vị trí (cả ba cột cùng có/không); partial unique index một sự kiện mở / người; `dispatch_status` mặc định `not_supported` (API luôn trả hằng số này) | khóa đồng thời ở DB |
| `emergency_timeline_entries` | kind | + `detail`; chỉ-thêm; kind gồm `contact_acknowledged`, `dispatch_not_supported` | timeline trung thực |
| `emergency_recipients` | (không có) | bảng mới: người nhận chốt lúc kích hoạt (`grant`/`contact`), `acknowledged_at` | idempotent và xác nhận theo người |
| `emergency_contacts` | liên hệ | `UNIQUE(user_id, priority)`, CHECK ưu tiên 1–5, số E.164, `contact_user_id ≠ user_id`; `puso_app` chỉ SELECT/INSERT/DELETE | giới hạn ≤ 5, ghi bằng thay thế cả danh sách |

Quyền `puso_app`: `alert_rules` chỉ SELECT; `alert_events` và `emergency_timeline_entries` SELECT+INSERT; `notifications`/`notification_deliveries` thêm UPDATE/DELETE (đọc, đánh dấu đã đọc, retry, xóa sau 180 ngày); không TRUNCATE ở đâu. Lưu giữ: thông báo 180 ngày; tọa độ sự kiện đã kết thúc 30 ngày (job hằng ngày). Xóa người dùng cascade sang toàn bộ bảng trên (test).

## Phase 25 — sai khác triển khai so với DDL thiết kế (migration `20261209000000_medications_records_files`)
Migration chỉ-tiến, 7 bảng, **không seed** (không danh mục thuốc, không quy tắc lâm sàng, không hạn lưu giữ). Quyết định: BD-58…BD-63.
- **`medications`**: `dose_text` là **một chuỗi tự do** (không tách hàm lượng/đơn vị); `time_zone` là ảnh chụp múi giờ chủ lúc tạo; `source ∈ {user_entered, verified_prescription}` (không có đường ghi giá trị sau); `revision` + `medication_revisions` (chỉ-thêm, chỉ lưu **tên trường** đã đổi, không lưu giá trị).
- **`medication_schedules`**: mỗi hàng một giờ hằng ngày; `effective_from/until` là **thời điểm**; `days_of_week` bị CHECK cố định cả tuần (không mô phỏng lịch theo thứ).
- **`dose_events`**: `UNIQUE (medication_id, scheduled_for)` (sinh idempotent); `local_date` lưu ngày địa phương; `status ∈ {scheduled,taken,skipped,missed}`; CHECK `dose_events_recorded_ck` (taken/skipped có người ghi + thời điểm; scheduled không có; missed do hệ thống); `reminded_at` (một nhắc/lần uống); `subject_user_id` phi chuẩn hóa để mọi truy vấn lọc theo chủ ngay trong SQL. `dose_event_revisions` chỉ-thêm (trạng thái trước/sau, `actor_kind` user|system).
- **`file_objects`**: máy trạng thái `pending_upload→pending_scan→scanning→clean|infected|failed|deleted`; CHECK: `clean` bắt buộc `sha256`, `detected_mime`, `scanned_at`, `completed_at` và khóa `clean/…`; trạng thái khác `clean/deleted` bắt buộc khóa `quarantine/…`; kích thước 1 B–15 MiB; `original_name` chỉ để hiển thị.
- **`health_records`**: `kind` (lab/prescription/imaging/visit/upload/other), `origin`, `verification`; CHECK `user_upload ⇒ unverified`; `file_id` **UNIQUE** (một tệp chỉ một hồ sơ); `deleted_at` tồn tại nhưng **không có thao tác xóa** (BD-62).
- **Quyền DB:** vai trò ứng dụng **không có `DELETE`** trên `medications`, `medication_schedules`, `health_records`, `file_objects`, bảng revision; bảng revision chỉ `SELECT, INSERT` (chỉ-thêm). `dose_events` có `DELETE` **chỉ** để sinh lại các lần uống TƯƠNG LAI chưa ai chạm sau khi đổi lịch (mã chỉ xóa `scheduled` chưa có revision).
- **Giao dịch + object storage:** DB và bucket sao lưu **cùng nhau** (BD-58); không có khóa ngoại tới object nên khôi phục lệch ⇒ tệp 409, không mất bảo mật.

## Phase 26 — danh bạ, lịch hẹn, báo cáo, chương trình, mục tiêu (migration `20261210000000`, 14 bảng, không seed)
- **Tham chiếu (puso_app chỉ SELECT):** `healthcare_providers`, `doctors`, `doctor_availability_slots`, `prevention_programs` — `source IN ('puso_entered','synthetic_fixture')`; dòng thật bắt buộc `verified_by/verified_at`; chương trình `approved/retired` bắt buộc `clinical_owner/approved_at`; trigger `program_content_guard` (nội dung đã duyệt bất biến, chỉ `approved→retired`).
- **Lịch hẹn:** `appointments` (+ `appointment_events`, `follow_up_instructions`); unique một phần `appointments_no_double_booking (doctor_id, starts_at)` và `appointments_no_duplicate_request (patient, provider, starts_at)` cho `pending/confirmed`; trigger `appointment_state_guard`.
- **Báo cáo:** `health_reports` (bất biến: puso_app SELECT/INSERT), `report_shares` (`link_token_hash` unique — chỉ SHA-256; ≤ 90 ngày; `view_count`).
- **Chương trình/mục tiêu:** `program_enrollments` (tự đăng ký; unique một phần một `active`/chương trình/người), `enrollment_actions`, `health_goals`, `goal_check_ins`. Không có DELETE nào cho `puso_app`.

## Phase 27 — hội thoại AI và insight template (migration `20261211000000`, 3 bảng, không seed)
`ai_conversations` (chủ, subject, `expires_at` ≤ 90 ngày CHECK), `ai_messages` (`safety_flag`, `sources[]`, `generator_kind` — CHECK: tin trợ lý bắt buộc có nguồn sinh), `insight_templates` (`code,version` duy nhất; `approved/retired` cần `clinical_owner`+`approved_at`; trigger `insight_template_guard`). `puso_app`: SELECT/INSERT/DELETE hội thoại và tin nhắn (xóa thật), chỉ SELECT template.

## Phase 28 — registry model và kết quả nguy cơ (migration `20261212000000`, 2 bảng, không seed)
`risk_model_versions` (thêm `input_spec jsonb`, `source`, `created_at`; CHECK duyệt đủ trường; trigger chuyển trạng thái một chiều + bất biến sau duyệt) và `risk_assessments` (append-only; trigger `risk_assessment_guard` chỉ nhận model `approved` và completeness ≥ `min_data_completeness`). Role ứng dụng: registry chỉ SELECT; kết quả SELECT/INSERT. Giữ suốt đời tài khoản (Loại A); CASCADE theo user.
