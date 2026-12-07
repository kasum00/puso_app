# ERD — PUSO Backend (Phase 16)

> **Sinh tự động** từ DDL trong `DATABASE_DESIGN.md` (nguồn sự thật duy nhất) bằng script phân tích `CREATE TABLE`; không sửa tay. 64 bảng, chia 6 sơ đồ theo miền + 1 sơ đồ tổng quan quan hệ liên miền.
> Ký hiệu: `PK` khóa chính, `FK` khóa ngoại, `"nullable"` cột cho phép NULL. Kiểu Mermaid: `numeric(10,3)` → `numeric`, `text[]` → `text_arr`. Quan hệ `||--o{` = FK NOT NULL, `|o--o{` = FK nullable, `||--o|` = 1–1 (PK là FK).
> Phase 19.1: ERD được cập nhật theo DDL đã đồng bộ (cột `users.email` là `text`). Giá trị hợp lệ của `users.status`, `auth_sessions.revoke_reason`, `otp_challenges.delivery_status` và danh sách index: DATABASE_DESIGN §3.1.
> `audit_logs`, `idempotency_keys`, `outbox_events` cố ý không có FK (log phải tồn tại độc lập với vòng đời bản ghi nghiệp vụ).

## 1. Identity, Auth, Consent, Audit

```mermaid
erDiagram
  users {
    uuid id PK
    text phone_e164
    text email "nullable"
    text password_hash "nullable"
    timestamptz phone_verified_at "nullable"
    text status
    text platform_role
    text time_zone
    text locale
    timestamptz created_at
    timestamptz deletion_requested_at "nullable"
    timestamptz deleted_at "nullable"
  }
  user_profiles {
    uuid user_id PK,FK
    text full_name
    text short_name "nullable"
    date birth_date "nullable"
    text sex "nullable"
    text usage_role "nullable"
    uuid avatar_file_id "nullable"
    timestamptz updated_at
  }
  otp_challenges {
    uuid id PK
    text phone_e164
    uuid user_id FK "nullable"
    text purpose
    text code_hash
    smallint attempts
    text delivery_status
    timestamptz expires_at
    timestamptz consumed_at "nullable"
    text created_ip_hash "nullable"
    timestamptz created_at
  }
  auth_sessions {
    uuid id PK
    uuid user_id FK
    text client_label "nullable"
    text ip_hash "nullable"
    timestamptz created_at
    timestamptz last_seen_at
    timestamptz expires_at
    timestamptz revoked_at "nullable"
    text revoke_reason "nullable"
  }
  refresh_tokens {
    uuid id PK
    uuid session_id FK
    text token_hash
    timestamptz issued_at
    timestamptz expires_at
    timestamptz used_at "nullable"
    uuid replaced_by FK "nullable"
  }
  consent_purposes {
    text code PK
    integer version
    text title
    text body_markdown
    boolean required_for_device
    interval default_expiry "nullable"
    timestamptz published_at
  }
  consent_records {
    uuid id PK
    uuid user_id FK
    text purpose FK
    integer purpose_version
    boolean granted
    timestamptz expires_at "nullable"
    text source
    timestamptz recorded_at
    text ip_hash "nullable"
    text client_label "nullable"
  }
  push_tokens {
    text token_hash PK
    uuid user_id FK
    uuid session_id FK "nullable"
    text platform
    bytea token_encrypted
    timestamptz created_at
    timestamptz last_used_at "nullable"
  }
  audit_logs {
    bigint id PK
    timestamptz occurred_at PK
    text request_id "nullable"
    text actor_type
    uuid actor_user_id "nullable"
    uuid actor_provider_id "nullable"
    text action
    uuid subject_user_id "nullable"
    text resource_type "nullable"
    text resource_id "nullable"
    text scope "nullable"
    text outcome
    text purpose "nullable"
    text ip_hash "nullable"
    text client_label "nullable"
    jsonb details
  }
  idempotency_keys {
    text key PK
    uuid user_id PK
    text route PK
    text request_hash
    smallint response_status "nullable"
    jsonb response_body "nullable"
    timestamptz created_at
  }
  outbox_events {
    bigint id PK
    text type
    jsonb payload
    timestamptz created_at
    timestamptz published_at "nullable"
    smallint attempts
  }
  users ||--o| user_profiles : "user_id"
  users |o--o{ otp_challenges : "user_id"
  users ||--o{ auth_sessions : "user_id"
  auth_sessions ||--o{ refresh_tokens : "session_id"
  refresh_tokens |o--o{ refresh_tokens : "replaced_by"
  users ||--o{ consent_records : "user_id"
  consent_purposes ||--o{ consent_records : "purpose"
  users ||--o{ push_tokens : "user_id"
  auth_sessions |o--o{ push_tokens : "session_id"
```

## 2. Family & Access

```mermaid
erDiagram
  care_relationships {
    uuid id PK
    uuid viewer_user_id FK
    uuid subject_user_id FK
    text relation_label
    text role
    text status
    uuid created_via_invitation_id "nullable"
    timestamptz created_at
    timestamptz removed_at "nullable"
  }
  family_invitations {
    uuid id PK
    uuid inviter_user_id FK
    text invitee_phone_e164
    text invitee_name
    text relation_label
    text direction
    text token_hash
    text status
    timestamptz expires_at
    uuid accepted_by FK "nullable"
    timestamptz created_at
    timestamptz decided_at "nullable"
  }
  care_tasks {
    uuid id PK
    uuid subject_user_id FK
    uuid created_by FK
    uuid assignee_user_id FK "nullable"
    text assignee_label "nullable"
    text title
    text kind "nullable"
    timestamptz due_at "nullable"
    timestamptz completed_at "nullable"
    uuid completed_by FK "nullable"
    timestamptz created_at
    timestamptz deleted_at "nullable"
  }
  access_grants {
    uuid id PK
    uuid subject_user_id FK
    text grantee_type
    uuid grantee_user_id FK "nullable"
    uuid grantee_provider_id FK "nullable"
    text scope
    text access_level
    text_arr metric_filter "nullable"
    text source
    text preset_id "nullable"
    uuid granted_by FK
    timestamptz granted_at
    timestamptz expires_at "nullable"
    timestamptz revoked_at "nullable"
    uuid revoked_by FK "nullable"
  }
  access_requests {
    uuid id PK
    uuid requester_user_id FK
    uuid subject_user_id FK
    text scope
    text status
    text message "nullable"
    timestamptz created_at
    timestamptz decided_at "nullable"
  }
  provider_data_requests {
    uuid id PK
    uuid provider_id FK
    uuid doctor_id FK "nullable"
    uuid subject_user_id FK
    text purpose_text
    smallint window_days
    text status
    timestamptz received_at
    timestamptz responded_at "nullable"
    uuid responded_by FK "nullable"
  }
  provider_data_request_items {
    uuid request_id PK,FK
    text item_code PK
    text label
    text scope
    text_arr metric_filter "nullable"
    boolean granted "nullable"
  }
  provider_data_requests ||--o{ provider_data_request_items : "request_id"
```

Liên kết ra ngoài miền: `doctors`, `healthcare_providers`, `users` (xem §7).

## 3. Health profile, Health data & Devices

```mermaid
erDiagram
  deletion_requests {
    uuid id PK
    uuid user_id FK
    text status "pending|cancelled|completed"
    timestamptz requested_at
    timestamptz scheduled_for "Phase 20: chỉ ghi nhận yêu cầu"
  }
  health_profiles {
    uuid user_id PK,FK
    numeric height_cm "nullable"
    text blood_type "nullable"
    text smoking "nullable"
    text alcohol "nullable"
    text activity_level "nullable"
    text_array goals
    text medical_history_status "none_known|provided, NULL = chưa trả lời"
    uuid preferred_provider_id "nullable, chưa FK (Phase 26)"
    timestamptz updated_at
  }
  medical_history_items {
    uuid id PK
    uuid user_id FK
    text category
    text label
    text note "nullable"
    date since "nullable"
    text source "self_reported|provider_verified"
    timestamptz recorded_at
    timestamptz deleted_at "nullable"
  }
  metric_definitions {
    text code PK
    text display_name
    text unit
    text value_kind
    boolean has_value2
    boolean manual_allowed
    text_arr allowed_sources
    numeric tech_min
    numeric tech_max
    numeric tech2_min "nullable"
    numeric tech2_max "nullable"
    smallint decimals
    text rollup
  }
  health_measurements {
    bigint id PK
    uuid public_id
    uuid subject_user_id FK
    text metric FK
    numeric value
    numeric value2 "nullable"
    text unit
    timestamptz measured_at PK
    timestamptz measured_until "nullable"
    timestamptz ingested_at
    text source
    uuid device_id FK "nullable"
    text quality
    text verification
    uuid reading_group_id "nullable"
    text context "nullable"
    text note "nullable"
    text idempotency_key
    uuid batch_id "nullable"
    uuid created_by FK "nullable"
    timestamptz updated_at "nullable"
    timestamptz deleted_at "nullable"
    jsonb metadata
  }
  measurement_revisions {
    bigint id PK
    bigint measurement_id FK
    timestamptz measured_at
    integer revision_no
    jsonb previous
    text change_type
    uuid changed_by FK
    timestamptz changed_at
  }
  ingestion_batches {
    uuid id PK
    uuid subject_user_id FK
    uuid device_id FK "nullable"
    uuid session_id FK "nullable"
    timestamptz received_at
    integer record_count
    integer accepted_count
    integer duplicate_count
    integer rejected_count
    jsonb rejections
    timestamptz first_measured_at "nullable"
    timestamptz last_measured_at "nullable"
    text payload_sha256
  }
  measurement_rollups_hourly {
    uuid subject_user_id PK,FK
    text metric PK,FK
    timestamptz bucket_start PK
    integer sample_count
    numeric min_value "nullable"
    numeric max_value "nullable"
    numeric avg_value "nullable"
    numeric sum_value "nullable"
    numeric last_value "nullable"
    numeric avg_value2 "nullable"
    numeric min_value2 "nullable"
    numeric max_value2 "nullable"
    integer manual_count
    integer poor_quality_count
    timestamptz computed_at
  }
  measurement_rollups_daily {
    uuid subject_user_id PK,FK
    text metric PK,FK
    timestamptz bucket_start PK
    integer sample_count
    numeric min_value "nullable"
    numeric max_value "nullable"
    numeric avg_value "nullable"
    numeric sum_value "nullable"
    numeric last_value "nullable"
    numeric avg_value2 "nullable"
    numeric min_value2 "nullable"
    numeric max_value2 "nullable"
    integer manual_count
    integer poor_quality_count
    timestamptz computed_at
    date local_date "nullable"
  }
  personal_baselines {
    uuid id PK
    uuid subject_user_id FK
    text metric FK
    text method_code
    timestamptz window_start
    timestamptz window_end
    numeric value "nullable"
    numeric value2 "nullable"
    integer sample_count
    text status
    timestamptz computed_at
  }
  devices {
    uuid id PK
    text serial_number
    text model
    text hardware_revision "nullable"
    text firmware_version "nullable"
    smallint battery_pct "nullable"
    timestamptz last_seen_at "nullable"
    timestamptz last_sync_at "nullable"
    jsonb sensor_status
    bytea public_key "nullable"
    text lifecycle_status
    timestamptz created_at
  }
  device_assignments {
    uuid id PK
    uuid device_id FK
    uuid subject_user_id FK
    uuid assigned_by FK
    text display_name "nullable"
    timestamptz valid_from
    timestamptz valid_to "nullable"
    text end_reason "nullable"
  }
  device_sync_logs {
    bigint id PK
    uuid device_id FK
    uuid batch_id FK "nullable"
    timestamptz reported_at
    smallint battery_pct "nullable"
    text firmware_version "nullable"
    text connection "nullable"
    text wearing_status "nullable"
    jsonb sensor_status "nullable"
  }
  firmware_releases {
    uuid id PK
    text model
    text version
    text release_notes
    bigint size_bytes "nullable"
    smallint min_battery_pct
    timestamptz published_at "nullable"
  }
  metric_definitions ||--o{ health_measurements : "metric"
  devices |o--o{ health_measurements : "device_id"
  health_measurements ||--o{ measurement_revisions : "measurement_id"
  devices |o--o{ ingestion_batches : "device_id"
  metric_definitions ||--o{ measurement_rollups_hourly : "metric"
  metric_definitions ||--o{ measurement_rollups_daily : "metric"
  metric_definitions ||--o{ personal_baselines : "metric"
  devices ||--o{ device_assignments : "device_id"
  devices ||--o{ device_sync_logs : "device_id"
  ingestion_batches |o--o{ device_sync_logs : "batch_id"
```

Liên kết ra ngoài miền: `auth_sessions`, `healthcare_providers`, `users` (xem §7).

## 4. Alerts, Emergency & Notifications

```mermaid
erDiagram
  alert_rules {
    uuid id PK
    text code
    integer version
    text kind
    jsonb definition
    text severity
    text approval_status
    text clinical_owner "nullable"
    text evidence_ref "nullable"
    jsonb approved_wording "nullable"
    timestamptz approved_at "nullable"
    interval cooldown
  }
  health_alerts {
    uuid id PK
    uuid subject_user_id FK
    uuid rule_id FK
    text severity
    text state
    text dedup_key
    timestamptz triggered_at
    tstzrange data_window
    jsonb evidence
    timestamptz resolved_at "nullable"
  }
  alert_recipients {
    uuid alert_id PK,FK
    uuid user_id PK,FK
    timestamptz read_at "nullable"
    timestamptz notified_at "nullable"
  }
  alert_events {
    bigint id PK
    uuid alert_id FK
    text from_state "nullable"
    text to_state
    uuid actor_user_id FK "nullable"
    text note "nullable"
    timestamptz at
  }
  emergency_events {
    uuid id PK
    uuid subject_user_id FK
    text trigger_source
    text state
    text dispatch_status
    timestamptz started_at
    timestamptz activated_at "nullable"
    timestamptz cancelled_at "nullable"
    timestamptz resolved_at "nullable"
    numeric location_lat "nullable"
    numeric location_lng "nullable"
    integer location_accuracy_m "nullable"
    timestamptz location_captured_at "nullable"
  }
  emergency_timeline_entries {
    bigint id PK
    uuid event_id FK
    timestamptz at
    text kind
    uuid actor_user_id FK "nullable"
    uuid target_user_id FK "nullable"
  }
  emergency_contacts {
    uuid id PK
    uuid user_id FK
    uuid contact_user_id FK "nullable"
    text name
    text phone_e164
    text relation_label
    smallint priority
  }
  notifications {
    uuid id PK
    uuid recipient_user_id FK
    text category
    text priority
    text template_code
    jsonb params
    uuid about_subject_id FK "nullable"
    text about_scope "nullable"
    text link_path "nullable"
    text dedup_key "nullable"
    timestamptz created_at
    timestamptz read_at "nullable"
    timestamptz expires_at "nullable"
  }
  notification_deliveries {
    bigint id PK
    uuid notification_id FK
    text channel
    text status
    smallint attempts
    text provider_ref "nullable"
    text last_error_code "nullable"
    timestamptz updated_at
  }
  notification_preferences {
    uuid user_id PK,FK
    time quiet_from "nullable"
    time quiet_to "nullable"
    jsonb channels
    timestamptz updated_at
  }
  alert_rules ||--o{ health_alerts : "rule_id"
  health_alerts ||--o{ alert_recipients : "alert_id"
  health_alerts ||--o{ alert_events : "alert_id"
  emergency_events ||--o{ emergency_timeline_entries : "event_id"
  notifications ||--o{ notification_deliveries : "notification_id"
```

Liên kết ra ngoài miền: `users` (xem §7).

## 5. Care directory, Appointments, Medications, Records & Reports

```mermaid
erDiagram
  healthcare_providers {
    uuid id PK
    text name
    text address
    numeric lat "nullable"
    numeric lng "nullable"
    text phone "nullable"
    text hours_text "nullable"
    text_arr specialties
    text tagline "nullable"
    text partner_status
    text data_connection
    boolean active
  }
  doctors {
    uuid id PK
    uuid provider_id FK
    text full_name
    text title "nullable"
    text specialty
    smallint experience_years "nullable"
    text_arr languages
    text bio "nullable"
    integer fee_vnd "nullable"
    boolean active
  }
  doctor_availability_slots {
    uuid id PK
    uuid doctor_id FK
    timestamptz starts_at
    timestamptz ends_at
    smallint capacity
    text source
  }
  appointments {
    uuid id PK
    uuid patient_user_id FK
    uuid booked_by FK
    uuid doctor_id FK
    uuid provider_id FK
    timestamptz starts_at
    text status
    text reason
    text note "nullable"
    integer fee_vnd_estimate "nullable"
    text external_ref "nullable"
    timestamptz created_at
    timestamptz updated_at
  }
  appointment_events {
    bigint id PK
    uuid appointment_id FK
    text kind
    timestamptz previous_starts_at "nullable"
    uuid actor_user_id FK "nullable"
    timestamptz at
  }
  follow_up_instructions {
    uuid id PK
    uuid appointment_id FK
    jsonb items
    text source
    timestamptz next_visit_at "nullable"
    timestamptz created_at
  }
  medications {
    uuid id PK
    uuid subject_user_id FK
    text name
    text dose_text
    text instructions "nullable"
    text purpose "nullable"
    text source
    uuid prescription_record_id FK "nullable"
    uuid created_by FK
    boolean active
    date started_on "nullable"
    date ended_on "nullable"
    timestamptz created_at
  }
  medication_schedules {
    uuid id PK
    uuid medication_id FK
    time time_of_day
    smallint_arr days_of_week
    date valid_from
    date valid_to "nullable"
  }
  dose_events {
    uuid id PK
    uuid medication_id FK
    uuid schedule_id FK "nullable"
    timestamptz scheduled_for
    text status
    timestamptz recorded_at "nullable"
    uuid recorded_by FK "nullable"
  }
  health_records {
    uuid id PK
    uuid subject_user_id FK
    text kind
    text origin
    text verification
    text title
    date record_date
    uuid provider_id FK "nullable"
    text provider_name "nullable"
    text summary "nullable"
    jsonb structured "nullable"
    uuid file_id FK "nullable"
    uuid uploaded_by FK "nullable"
    timestamptz created_at
    timestamptz deleted_at "nullable"
  }
  file_objects {
    uuid id PK
    uuid owner_user_id FK
    text storage_key
    text declared_mime
    text detected_mime "nullable"
    bigint size_bytes "nullable"
    text sha256 "nullable"
    text scan_status
    timestamptz created_at
    timestamptz deleted_at "nullable"
  }
  health_reports {
    uuid id PK
    uuid owner_user_id FK
    text kind
    tstzrange period
    jsonb content
    jsonb excluded
    text generator_version
    uuid pdf_file_id FK "nullable"
    timestamptz generated_at
  }
  report_shares {
    uuid id PK
    uuid report_id FK
    uuid shared_by FK
    text recipient_type
    uuid recipient_user_id FK "nullable"
    uuid recipient_provider_id FK "nullable"
    text link_token_hash "nullable"
    timestamptz expires_at
    timestamptz revoked_at "nullable"
    timestamptz created_at
  }
  healthcare_providers ||--o{ doctors : "provider_id"
  doctors ||--o{ doctor_availability_slots : "doctor_id"
  doctors ||--o{ appointments : "doctor_id"
  healthcare_providers ||--o{ appointments : "provider_id"
  appointments ||--o{ appointment_events : "appointment_id"
  appointments ||--o{ follow_up_instructions : "appointment_id"
  health_records |o--o{ medications : "prescription_record_id"
  medications ||--o{ medication_schedules : "medication_id"
  medications ||--o{ dose_events : "medication_id"
  medication_schedules |o--o{ dose_events : "schedule_id"
  healthcare_providers |o--o{ health_records : "provider_id"
  file_objects |o--o{ health_records : "file_id"
  file_objects |o--o{ health_reports : "pdf_file_id"
  health_reports ||--o{ report_shares : "report_id"
  healthcare_providers |o--o{ report_shares : "recipient_provider_id"
```

Liên kết ra ngoài miền: `users` (xem §7).

## 6. Programs, Goals, AI & Risk

```mermaid
erDiagram
  prevention_programs {
    uuid id PK
    text code
    text name
    smallint total_weeks
    jsonb phases
    text content_status
    text clinical_owner "nullable"
  }
  program_enrollments {
    uuid id PK
    uuid program_id FK
    uuid subject_user_id FK
    uuid enrolled_by FK
    uuid supervising_doctor_id FK "nullable"
    text status
    date started_on
    jsonb baseline_snapshot "nullable"
  }
  enrollment_actions {
    uuid id PK
    uuid enrollment_id FK
    text label
    date due_on
    timestamptz done_at "nullable"
    uuid done_by FK "nullable"
  }
  health_goals {
    uuid id PK
    uuid subject_user_id FK
    text category
    text label
    numeric target_value
    text unit
    text period
    time reminder_time "nullable"
    smallint frequency_per_week "nullable"
    text status
    timestamptz created_at
  }
  goal_check_ins {
    uuid id PK
    uuid goal_id FK
    date local_date
    numeric amount
    text source
    timestamptz created_at
  }
  ai_conversations {
    uuid id PK
    uuid user_id FK
    timestamptz created_at
    timestamptz last_message_at "nullable"
    timestamptz expires_at
  }
  ai_messages {
    uuid id PK
    uuid conversation_id FK
    text role
    text content
    uuid_arr subjects_in_context
    text_arr scopes_in_context
    text provider "nullable"
    text model "nullable"
    text prompt_version "nullable"
    text_arr guardrail_flags
    jsonb links "nullable"
    timestamptz created_at
  }
  ai_insights {
    uuid id PK
    uuid subject_user_id FK
    text kind
    text title
    text body
    text advice "nullable"
    text disclaimer
    text generator
    text generator_version
    tstzrange input_window
    jsonb input_refs
    text data_quality
    timestamptz created_at
  }
  risk_model_versions {
    uuid id PK
    text code
    text version
    text kind
    text validation_status
    text clinical_owner "nullable"
    text model_card_ref "nullable"
    numeric min_data_completeness "nullable"
    timestamptz approved_at "nullable"
  }
  risk_assessments {
    uuid id PK
    uuid subject_user_id FK
    uuid model_version_id FK
    text status
    text category "nullable"
    numeric data_completeness
    text confidence "nullable"
    jsonb factors
    tstzrange input_window
    jsonb input_refs
    timestamptz computed_at
  }
  prevention_programs ||--o{ program_enrollments : "program_id"
  program_enrollments ||--o{ enrollment_actions : "enrollment_id"
  health_goals ||--o{ goal_check_ins : "goal_id"
  ai_conversations ||--o{ ai_messages : "conversation_id"
  risk_model_versions ||--o{ risk_assessments : "model_version_id"
```

Liên kết ra ngoài miền: `doctors`, `users` (xem §7).

## 7. Tổng quan quan hệ liên miền

Chỉ tên bảng; mỗi cạnh là một FK đi qua ranh giới miền. Các FK tới `users` được gộp thành một cạnh mỗi bảng để sơ đồ đọc được.

```mermaid
erDiagram
  healthcare_providers |o--o{ access_grants : "grantee_provider_id"
  healthcare_providers ||--o{ provider_data_requests : "provider_id"
  doctors |o--o{ provider_data_requests : "doctor_id"
  healthcare_providers |o--o{ health_profiles : "preferred_provider_id"
  auth_sessions |o--o{ ingestion_batches : "session_id"
  doctors |o--o{ program_enrollments : "supervising_doctor_id"
  users ||--o{ access_grants : "subject_user_id/grantee_user_id/granted_by/revoked_by"
  users ||--o{ access_requests : "requester_user_id/subject_user_id"
  users ||--o{ provider_data_requests : "subject_user_id/responded_by"
  users ||--o{ care_relationships : "viewer_user_id/subject_user_id"
  users ||--o{ family_invitations : "inviter_user_id/accepted_by"
  users ||--o{ care_tasks : "subject_user_id/created_by/assignee_user_id/completed_by"
  users ||--o{ health_profiles : "user_id"
  users ||--o{ deletion_requests : "user_id"
  users ||--o{ medical_history_items : "user_id"
  users ||--o{ health_measurements : "subject_user_id/created_by"
  users ||--o{ measurement_revisions : "changed_by"
  users ||--o{ ingestion_batches : "subject_user_id"
  users ||--o{ measurement_rollups_hourly : "subject_user_id"
  users ||--o{ personal_baselines : "subject_user_id"
  users ||--o{ device_assignments : "subject_user_id/assigned_by"
  users ||--o{ health_alerts : "subject_user_id"
  users ||--o{ alert_recipients : "user_id"
  users |o--o{ alert_events : "actor_user_id"
  users ||--o{ emergency_events : "subject_user_id"
  users |o--o{ emergency_timeline_entries : "actor_user_id/target_user_id"
  users ||--o{ emergency_contacts : "user_id/contact_user_id"
  users ||--o{ notifications : "recipient_user_id/about_subject_id"
  users ||--o{ notification_preferences : "user_id"
  users ||--o{ appointments : "patient_user_id/booked_by"
  users |o--o{ appointment_events : "actor_user_id"
  users ||--o{ medications : "subject_user_id/created_by"
  users |o--o{ dose_events : "recorded_by"
  users ||--o{ file_objects : "owner_user_id"
  users ||--o{ health_records : "subject_user_id/uploaded_by"
  users ||--o{ health_reports : "owner_user_id"
  users ||--o{ report_shares : "shared_by/recipient_user_id"
  users ||--o{ program_enrollments : "subject_user_id/enrolled_by"
  users |o--o{ enrollment_actions : "done_by"
  users ||--o{ health_goals : "subject_user_id"
  users ||--o{ ai_conversations : "user_id"
  users ||--o{ ai_insights : "subject_user_id"
  users ||--o{ risk_assessments : "subject_user_id"
  users ||--o{ measurement_rollups_daily : "subject_user_id"
```

## 8. Ghi chú thiết kế

- **Người là subject duy nhất.** Mọi dữ liệu sức khỏe gắn `subject_user_id → users.id`. Không có bảng "member" riêng: `FamilyMember` của frontend được dựng từ `care_relationships` + `user_profiles` + quyết định của `access` (FRONTEND_API_MAPPING §3).
- **Quyền là dữ liệu có lịch sử.** `access_grants` không bao giờ bị xóa; thu hồi = `revoked_at`.
- **Số đo được phân vùng theo tháng** (`health_measurements`, PK gồm `measured_at`), nên FK từ `measurement_revisions` là khóa ghép `(measurement_id, measured_at)`.
- **Tách dữ liệu suy luận khỏi dữ liệu đo.** `ai_insights`, `risk_assessments` tham chiếu dữ liệu đầu vào qua `input_refs`/`input_window`, không sao chép giá trị đo.
- **Thứ tự migration:** `healthcare_providers`, `doctors`, `devices`, `file_objects`, `health_records` phải tạo trước các bảng tham chiếu chúng (`access_grants`, `health_profiles`, `medications`, …); thứ tự trình bày trong DATABASE_DESIGN theo module, không theo thứ tự tạo.

## Phase 21 — quan hệ đã triển khai
```mermaid
erDiagram
  users ||--o{ care_relationships : "viewer / subject"
  users ||--o{ family_invitations : "inviter (invitee_phone, không FK)"
  users ||--o{ access_grants : "subject (granted_by = subject) / grantee"
  users ||--o{ access_requests : "requester / subject"
  users ||--o{ provider_data_requests : "subject"
  provider_data_requests ||--o{ provider_data_request_items : "items"
  care_relationships ||..o{ access_grants : "quan hệ active là điều kiện (không FK)"
```

## Phase 22 — quan hệ đã triển khai (health-data)

```mermaid
erDiagram
  users ||--o{ health_measurements : "subject_user_id (CASCADE)"
  metric_definitions ||--o{ health_measurements : "metric"
  users ||--o{ measurement_keys : "subject_user_id"
  users ||--o{ measurement_revisions : "subject_user_id"
  users ||--o{ ingestion_batches : "subject_user_id"
  users ||--o{ measurement_rollups_hourly : "subject_user_id"
  users ||--o{ measurement_rollups_daily : "subject_user_id"
  metric_definitions ||--o{ measurement_rollups_hourly : "metric"
  metric_definitions ||--o{ measurement_rollups_daily : "metric"
  health_measurements }o..o{ measurement_keys : "public_id ↔ measurement_public_id (không FK: bảng partition)"
  health_measurements }o..o{ measurement_revisions : "public_id (không FK)"
  health_measurements }o..o{ ingestion_batches : "batch_id (không FK)"
```

Ghi chú: nét đứt = tham chiếu logic không có FK vì `health_measurements` là bảng partition (PK chứa `measured_at`). `device_id` chưa có FK tới `devices` (Phase 23). `personal_baselines` **không** được tạo (BD-48).

## Phase 24 — quan hệ đã triển khai (alerts, notifications, emergency)

```mermaid
erDiagram
  users ||--o{ health_alerts : "subject_user_id"
  alert_rules ||--o{ health_alerts : "rule_id (version cụ thể)"
  health_alerts ||--o{ alert_recipients : "alert_id"
  users ||--o{ alert_recipients : "user_id"
  health_alerts ||--o{ alert_events : "alert_id (chỉ-thêm)"
  users ||--o{ notifications : "recipient_user_id"
  users |o--o{ notifications : "about_subject_id"
  notifications ||--o{ notification_deliveries : "UNIQUE(notification_id, channel)"
  users ||--o| notification_preferences : "user_id"
  users ||--o{ emergency_events : "subject_user_id (≤ 1 mở)"
  emergency_events ||--o{ emergency_timeline_entries : "event_id (chỉ-thêm)"
  emergency_events ||--o{ emergency_recipients : "event_id"
  users ||--o{ emergency_recipients : "user_id"
  users ||--o{ emergency_contacts : "user_id (≤ 5)"
  users |o--o{ emergency_contacts : "contact_user_id (liên kết, tùy chọn)"
```

- `notifications.about_subject_id` + `about_scope` là **ràng buộc quyền lúc đọc**, không phải khóa ngoại tới grant: người nhận thấy thông báo khi hiện tại còn `(subject, scope)` trong `effectiveAccess` hoặc còn là liên hệ đã liên kết.
- `emergency_recipients` là ảnh chụp lúc kích hoạt (ai được báo); quyền đọc sự kiện không đọc từ bảng này mà tính lại bằng `AccessPolicy` / `isLinkedContact`.
- `alert_rules` không có khóa ngoại từ người dùng: nó là dữ liệu cấu hình do operator quản lý; `health_alerts.rule_id` trỏ đúng **version** đã sinh cảnh báo.

## Phase 25 — quan hệ đã triển khai (medications, records, files)
```mermaid
erDiagram
  users ||--o{ medications : "subject_user_id"
  medications ||--o{ medication_schedules : "giờ hằng ngày"
  medications ||--o{ dose_events : "UNIQUE(medication_id, scheduled_for)"
  medication_schedules ||--o{ dose_events : "schedule_id (SET NULL)"
  dose_events ||--o{ dose_event_revisions : "chỉ-thêm"
  medications ||--o{ medication_revisions : "chỉ-thêm"
  users ||--o{ file_objects : "owner_user_id"
  users ||--o{ health_records : "subject_user_id"
  file_objects ||--o| health_records : "file_id UNIQUE"
```
Không có quan hệ hồ sơ↔thuốc, thuốc↔thiết bị hay thuốc↔danh mục (không có danh mục). `dose_events.subject_user_id` phi chuẩn hóa có chủ đích.

## Phase 26
`healthcare_providers` 1—N `doctors` 1—N `doctor_availability_slots`; `appointments` N—1 `users` (bệnh nhân, người đặt), N—1 `healthcare_providers`, N—0..1 `doctors`; `appointments` 1—N `appointment_events`, 1—N `follow_up_instructions`. `health_reports` N—1 `users` (chủ) 1—N `report_shares`. `prevention_programs` 1—N `program_enrollments` (N—1 `users`) 1—N `enrollment_actions`. `health_goals` N—1 `users` 1—N `goal_check_ins`.

## Phase 27
`users` 1—N `ai_conversations` (chủ) và 1—N (subject) ; `ai_conversations` 1—N `ai_messages` (cascade). `insight_templates` độc lập (tham chiếu).

## Phase 28
`users 1—N risk_assessments N—1 risk_model_versions` (FK model không cascade: model đã tạo kết quả không xóa được).
