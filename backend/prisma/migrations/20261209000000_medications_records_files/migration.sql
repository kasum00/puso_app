-- Phase 25 — medications, medical records, files (DATABASE_DESIGN §3.11–§3.12). Forward-only.
-- Nothing here seeds a drug catalog, a clinical rule or a retention period. Medical files and records are never deleted
-- by an automatic rule: only ABANDONED temporary uploads (no record ever referenced them) are cleaned up.

-- =========================================================================================== medications
CREATE TABLE medications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  dose_text       text CHECK (dose_text IS NULL OR char_length(dose_text) BETWEEN 1 AND 60),   -- text as entered; never parsed or computed
  instructions    text CHECK (instructions IS NULL OR char_length(instructions) <= 300),      -- user-entered; never interpreted
  source          text NOT NULL DEFAULT 'user_entered' CHECK (source IN ('user_entered', 'verified_prescription')),
  active          boolean NOT NULL DEFAULT true,
  started_on      date,
  ended_on        date,
  discontinued_at timestamptz,
  -- Schedule times are wall-clock times in THIS zone (a snapshot of the owner's zone at creation), so a later profile change
  -- never silently shifts an existing schedule.
  time_zone       text NOT NULL CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  revision        integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT medications_dates_ck CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on),
  CONSTRAINT medications_discontinued_ck CHECK (active OR discontinued_at IS NOT NULL)
);
CREATE INDEX medications_subject_idx ON medications (subject_user_id, created_at DESC, id DESC);

-- One row = one daily time. `days_of_week` exists for forward compatibility; only the full week (daily) is accepted today.
-- `effective_from`/`effective_until` are INSTANTS: a schedule change closes the old rows and opens new ones at the same
-- instant, so history keeps meaning what it meant and no occurrence is generated twice.
CREATE TABLE medication_schedules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id   uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  time_of_day     time(0) NOT NULL,
  days_of_week    smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
  effective_from  timestamptz NOT NULL,
  effective_until timestamptz,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT medication_schedules_window_ck CHECK (effective_until IS NULL OR effective_until >= effective_from),
  CONSTRAINT medication_schedules_days_ck CHECK (days_of_week = '{1,2,3,4,5,6,7}')
);
CREATE INDEX medication_schedules_med_idx ON medication_schedules (medication_id, effective_from);

CREATE TABLE dose_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id   uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  schedule_id     uuid REFERENCES medication_schedules(id) ON DELETE SET NULL,
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- denormalized: every query filters on the subject in SQL
  scheduled_for   timestamptz NOT NULL,
  local_date      date NOT NULL,                                          -- the occurrence's calendar date in the medication's zone
  status          text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'taken', 'skipped', 'missed')),
  recorded_at     timestamptz,
  recorded_by     uuid,
  taken_at        timestamptz,
  reminded_at     timestamptz,
  revision        integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT dose_events_occurrence_uq UNIQUE (medication_id, scheduled_for),
  -- A person's own confirmation always has an author and a time; `scheduled` has neither; `missed` is set by the system.
  CONSTRAINT dose_events_recorded_ck CHECK (
    (status IN ('taken', 'skipped') AND recorded_by IS NOT NULL AND recorded_at IS NOT NULL)
    OR (status = 'scheduled' AND recorded_by IS NULL AND recorded_at IS NULL AND taken_at IS NULL)
    OR (status = 'missed' AND recorded_by IS NULL AND taken_at IS NULL)),
  CONSTRAINT dose_events_taken_at_ck CHECK (taken_at IS NULL OR status = 'taken')
);
CREATE INDEX dose_events_subject_idx ON dose_events (subject_user_id, scheduled_for DESC);
CREATE INDEX dose_events_open_idx ON dose_events (scheduled_for) WHERE status = 'scheduled';

-- Append-only histories: who changed what, and when. Values of free-text fields are NOT copied here.
CREATE TABLE dose_event_revisions (
  id            bigserial PRIMARY KEY,
  dose_event_id uuid NOT NULL REFERENCES dose_events(id) ON DELETE CASCADE,
  at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  from_status   text NOT NULL,
  to_status     text NOT NULL,
  actor_kind    text NOT NULL CHECK (actor_kind IN ('user', 'system')),
  actor_user_id uuid,
  taken_at      timestamptz
);
CREATE INDEX dose_event_revisions_event_idx ON dose_event_revisions (dose_event_id, id);

CREATE TABLE medication_revisions (
  id             bigserial PRIMARY KEY,
  medication_id  uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  revision       integer NOT NULL,
  at             timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_user_id  uuid NOT NULL,
  changed_fields text[] NOT NULL,
  UNIQUE (medication_id, revision)
);

-- =========================================================================================== files
-- A file is unusable until a scan says `clean`; the database itself refuses a `clean` row without a completed scan and keeps
-- quarantine and approved objects under different key prefixes.
CREATE TABLE file_objects (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key      text NOT NULL UNIQUE,
  original_name    text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 200),   -- sanitized display name; never used as a key
  declared_mime    text NOT NULL,
  detected_mime    text,
  size_bytes       bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 15728640),
  sha256           text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  scan_status      text NOT NULL DEFAULT 'pending_upload' CHECK (scan_status IN ('pending_upload', 'pending_scan', 'scanning', 'clean', 'infected', 'failed', 'deleted')),
  scan_attempts    integer NOT NULL DEFAULT 0 CHECK (scan_attempts >= 0),
  scan_started_at  timestamptz,
  scanned_at       timestamptz,
  scan_detail      text CHECK (scan_detail IS NULL OR char_length(scan_detail) <= 120),  -- a short code or a signature name, never content
  upload_expires_at timestamptz NOT NULL,                                                -- when the presigned PUT stops working
  complete_by      timestamptz NOT NULL,                                                  -- last moment a record may adopt the upload
  completed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at       timestamptz,
  CONSTRAINT file_objects_clean_ck CHECK (scan_status <> 'clean' OR (sha256 IS NOT NULL AND detected_mime IS NOT NULL AND scanned_at IS NOT NULL AND completed_at IS NOT NULL)),
  CONSTRAINT file_objects_prefix_ck CHECK (scan_status <> 'clean' OR storage_key LIKE 'clean/%'),
  CONSTRAINT file_objects_quarantine_ck CHECK (scan_status IN ('clean', 'deleted') OR storage_key LIKE 'quarantine/%'),
  CONSTRAINT file_objects_deleted_ck CHECK ((scan_status = 'deleted') = (deleted_at IS NOT NULL))
);
CREATE INDEX file_objects_owner_idx ON file_objects (owner_user_id, created_at DESC);
CREATE INDEX file_objects_scan_idx ON file_objects (scan_status, created_at) WHERE scan_status IN ('pending_upload', 'pending_scan', 'scanning');

CREATE TABLE health_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('lab', 'prescription', 'imaging', 'visit', 'upload', 'other')),
  origin          text NOT NULL CHECK (origin IN ('verified_record', 'user_upload', 'device')),
  verification    text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified')),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  recorded_at     timestamptz NOT NULL,
  provider_name   text CHECK (provider_name IS NULL OR char_length(provider_name) BETWEEN 1 AND 120),
  summary         text,
  file_id         uuid UNIQUE REFERENCES file_objects(id),
  uploaded_by     uuid,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at      timestamptz,
  -- A document the user uploaded is NEVER "verified": only a provider-sourced record can be (no such source exists yet).
  CONSTRAINT health_records_upload_unverified_ck CHECK (origin <> 'user_upload' OR verification = 'unverified')
);
CREATE INDEX health_records_subject_idx ON health_records (subject_user_id, recorded_at DESC, id DESC) WHERE deleted_at IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON medications, medication_schedules TO puso_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON dose_events TO puso_app;          -- DELETE = regenerating FUTURE, unrecorded occurrences after a schedule change
    GRANT SELECT, INSERT ON dose_event_revisions, medication_revisions TO puso_app;   -- append-only
    GRANT SELECT, INSERT, UPDATE ON file_objects TO puso_app;                 -- no DELETE: a file row is marked `deleted`, never removed
    GRANT SELECT, INSERT, UPDATE ON health_records TO puso_app;               -- no DELETE: nothing deletes a medical record automatically
    GRANT USAGE, SELECT ON SEQUENCE dose_event_revisions_id_seq, medication_revisions_id_seq TO puso_app;
  END IF;
END
$$;
