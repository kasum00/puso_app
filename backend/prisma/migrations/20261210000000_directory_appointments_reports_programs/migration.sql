-- Phase 26 — care directory, appointments, reports/snapshots/share links, programs, goals. Forward-only.
-- Nothing here seeds a provider, a doctor, a slot, a program or any clinical content: the REAL registries start EMPTY.
-- Rows with source = 'synthetic_fixture' exist only for tests/development and are filtered out of every read unless CATALOG_FIXTURE_MODE
-- is on (which the environment check refuses in staging/production).

-- =========================================================================================== directory (reference data, entered by PUSO staff)
CREATE TABLE healthcare_providers (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  provider_type          text NOT NULL CHECK (provider_type IN ('hospital', 'clinic', 'pharmacy', 'other')),
  address                text CHECK (address IS NULL OR char_length(address) <= 300),
  phone                  text CHECK (phone IS NULL OR char_length(phone) <= 30),
  lat                    numeric(9,6) CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng                    numeric(9,6) CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  departments            text[] NOT NULL DEFAULT '{}',
  emergency              boolean NOT NULL DEFAULT false,
  -- true only when PUSO has an agreed channel that actually receives booking requests. Default false: a request that nobody receives is not offered.
  accepts_online_booking boolean NOT NULL DEFAULT false,
  source                 text NOT NULL CHECK (source IN ('puso_entered', 'synthetic_fixture')),
  -- A real entry must name who verified its source and when; a fixture needs neither (and is never shown in production).
  verified_by            text,
  verified_at            timestamptz,
  active                 boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT healthcare_providers_verified_ck CHECK (source = 'synthetic_fixture' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX healthcare_providers_active_idx ON healthcare_providers (name, id) WHERE active;

CREATE TABLE doctors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id      uuid NOT NULL REFERENCES healthcare_providers(id),
  full_name        text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  title            text CHECK (title IS NULL OR char_length(title) <= 60),
  specialty        text NOT NULL CHECK (char_length(specialty) BETWEEN 1 AND 100),
  experience_years smallint CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 80),
  languages        text[] NOT NULL DEFAULT '{vi}',
  bio              text CHECK (bio IS NULL OR char_length(bio) <= 1000),
  source           text NOT NULL CHECK (source IN ('puso_entered', 'synthetic_fixture')),
  verified_by      text,
  verified_at      timestamptz,
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT doctors_verified_ck CHECK (source = 'synthetic_fixture' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX doctors_provider_idx ON doctors (provider_id, full_name, id) WHERE active;

-- Availability exists ONLY if somebody entered it. `provider_feed` is reserved for a future partner feed: nothing writes it today.
CREATE TABLE doctor_availability_slots (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id  uuid NOT NULL REFERENCES doctors(id),
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  source     text NOT NULL CHECK (source IN ('manual', 'provider_feed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT doctor_availability_slots_window_ck CHECK (ends_at > starts_at),
  CONSTRAINT doctor_availability_slots_uq UNIQUE (doctor_id, starts_at)
);

-- =========================================================================================== appointments
-- A request, not a confirmation: it is created `pending`. Only the provider side (not built) can confirm/decline/complete.
CREATE TABLE appointments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booked_by       uuid NOT NULL REFERENCES users(id),
  provider_id     uuid NOT NULL REFERENCES healthcare_providers(id),
  doctor_id       uuid REFERENCES doctors(id),
  department      text CHECK (department IS NULL OR char_length(department) <= 100),
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled', 'declined', 'no_show')),
  reason          text CHECK (reason IS NULL OR char_length(reason) <= 500),
  external_ref    text,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT appointments_window_ck CHECK (ends_at IS NULL OR ends_at > starts_at)
);
-- The database itself refuses a double booking: one active request per doctor and instant, whatever the application did.
CREATE UNIQUE INDEX appointments_no_double_booking ON appointments (doctor_id, starts_at) WHERE doctor_id IS NOT NULL AND status IN ('pending', 'confirmed');
-- and one active request per patient, provider and instant (also covers requests with no doctor).
CREATE UNIQUE INDEX appointments_no_duplicate_request ON appointments (patient_user_id, provider_id, starts_at) WHERE status IN ('pending', 'confirmed');
CREATE INDEX appointments_patient_idx ON appointments (patient_user_id, starts_at DESC, id DESC);

CREATE OR REPLACE FUNCTION appointment_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('cancelled', 'declined', 'completed', 'no_show') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'appointment % is %, a final state', OLD.id, OLD.status USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('cancelled', 'declined', 'completed', 'no_show') AND (NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id) THEN
    RAISE EXCEPTION 'appointment % is final and cannot be moved', OLD.id USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'pending' AND NEW.status IN ('completed', 'no_show') THEN
    RAISE EXCEPTION 'a pending appointment cannot be completed' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'confirmed' AND NEW.status IN ('declined') THEN
    RAISE EXCEPTION 'a confirmed appointment cannot be declined' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER appointments_state BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION appointment_state_guard();

CREATE TABLE appointment_events (
  id                 bigserial PRIMARY KEY,
  appointment_id     uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('requested', 'rescheduled', 'cancelled', 'confirmed', 'declined', 'completed')),
  previous_starts_at timestamptz,
  actor_user_id      uuid,
  at                 timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX appointment_events_idx ON appointment_events (appointment_id, id);

-- Instructions after a visit come ONLY from the provider side. Nothing in PUSO writes this table today (no Hospital CRM): screen 75 shows "none".
CREATE TABLE follow_up_instructions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  items          jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  source         text NOT NULL DEFAULT 'provider' CHECK (source IN ('provider')),
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX follow_up_instructions_idx ON follow_up_instructions (appointment_id, created_at DESC);

-- =========================================================================================== reports
-- A snapshot is immutable (no UPDATE/DELETE privilege). Every section remembers WHOSE data and WHICH scope it came from, so a
-- later read re-checks the permission instead of trusting the moment of creation.
CREATE TABLE health_reports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('personal', 'family')),
  period_from       date NOT NULL,
  period_to         date NOT NULL,
  time_zone         text NOT NULL,
  members           uuid[] NOT NULL,
  content           jsonb NOT NULL CHECK (jsonb_typeof(content) = 'array'),
  excluded          jsonb NOT NULL DEFAULT '[]'::jsonb,
  generator_version text NOT NULL,
  generated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT health_reports_period_ck CHECK (period_to >= period_from AND period_to - period_from <= 366)
);
CREATE INDEX health_reports_owner_idx ON health_reports (owner_user_id, generated_at DESC, id DESC);

-- Only `link` shares exist: a user/provider recipient has no read surface in the approved contract, so none is offered (BD-66).
-- Only the SHA-256 of the token is stored: the link cannot be reconstructed from the database.
CREATE TABLE report_shares (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id       uuid NOT NULL REFERENCES health_reports(id) ON DELETE CASCADE,
  shared_by       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_type  text NOT NULL DEFAULT 'link' CHECK (recipient_type = 'link'),
  link_token_hash text NOT NULL UNIQUE CHECK (link_token_hash ~ '^[0-9a-f]{64}$'),
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz,
  view_count      integer NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  last_viewed_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT report_shares_expiry_ck CHECK (expires_at > created_at AND expires_at <= created_at + interval '90 days')
);
CREATE INDEX report_shares_owner_idx ON report_shares (shared_by, created_at DESC, id DESC);
CREATE INDEX report_shares_report_idx ON report_shares (report_id);

-- =========================================================================================== programs & goals
-- Program CONTENT is clinical content: it may be listed only when `approved`. The registry starts empty; nobody here writes clinical text.
CREATE TABLE prevention_programs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  title          text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  summary        text CHECK (summary IS NULL OR char_length(summary) <= 1000),
  total_weeks    smallint NOT NULL CHECK (total_weeks BETWEEN 1 AND 104),
  -- [{week:int, actions:[{id:uuid,title:text}]}]
  plan           jsonb NOT NULL CHECK (jsonb_typeof(plan) = 'array'),
  content_status text NOT NULL DEFAULT 'draft' CHECK (content_status IN ('draft', 'medical_review', 'approved', 'retired')),
  clinical_owner text,
  approved_at    timestamptz,
  source         text NOT NULL CHECK (source IN ('puso_entered', 'synthetic_fixture')),
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT prevention_programs_approved_ck CHECK (content_status NOT IN ('approved', 'retired') OR (clinical_owner IS NOT NULL AND approved_at IS NOT NULL))
);

-- Approved content never changes: the only allowed edit of an approved/retired row is approved -> retired.
CREATE OR REPLACE FUNCTION program_content_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.content_status IN ('approved', 'retired') THEN
    IF NEW.plan IS DISTINCT FROM OLD.plan OR NEW.title IS DISTINCT FROM OLD.title OR NEW.summary IS DISTINCT FROM OLD.summary OR NEW.total_weeks IS DISTINCT FROM OLD.total_weeks
       OR NEW.code IS DISTINCT FROM OLD.code OR NEW.clinical_owner IS DISTINCT FROM OLD.clinical_owner OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'approved program content is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW.content_status IS DISTINCT FROM OLD.content_status AND NOT (OLD.content_status = 'approved' AND NEW.content_status = 'retired') THEN
      RAISE EXCEPTION 'an approved program can only be retired' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevention_programs_content BEFORE UPDATE ON prevention_programs FOR EACH ROW EXECUTE FUNCTION program_content_guard();

CREATE TABLE program_enrollments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id          uuid NOT NULL REFERENCES prevention_programs(id),
  subject_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrolled_by         uuid NOT NULL REFERENCES users(id),
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'withdrawn')),
  started_on          date NOT NULL,
  consent_recorded_at timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_enrollments_self_ck CHECK (enrolled_by = subject_user_id)
);
CREATE UNIQUE INDEX program_enrollments_active_uq ON program_enrollments (program_id, subject_user_id) WHERE status = 'active';
CREATE INDEX program_enrollments_subject_idx ON program_enrollments (subject_user_id, started_on DESC, id DESC);

-- The actions are COPIED at enrollment: retiring or replacing the program later never rewrites a person's plan.
CREATE TABLE enrollment_actions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id     uuid NOT NULL REFERENCES program_enrollments(id) ON DELETE CASCADE,
  program_action_id uuid NOT NULL,
  week              smallint NOT NULL CHECK (week >= 1),
  title             text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  done_at           timestamptz,
  done_by           uuid,
  CONSTRAINT enrollment_actions_uq UNIQUE (enrollment_id, program_action_id),
  CONSTRAINT enrollment_actions_done_ck CHECK ((done_at IS NULL) = (done_by IS NULL))
);

CREATE TABLE health_goals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  metric          text,
  target_value    numeric(12,3) NOT NULL CHECK (target_value > 0),
  target_unit     text NOT NULL CHECK (char_length(target_unit) BETWEEN 1 AND 30),
  period          text NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'archived')),
  due_date        date,
  time_zone       text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX health_goals_subject_idx ON health_goals (subject_user_id, created_at DESC, id DESC);

CREATE TABLE goal_check_ins (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id    uuid NOT NULL REFERENCES health_goals(id) ON DELETE CASCADE,
  value      numeric(12,3) NOT NULL CHECK (value > 0),
  at         timestamptz NOT NULL,
  local_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX goal_check_ins_idx ON goal_check_ins (goal_id, local_date);

-- =========================================================================================== privileges
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    -- Reference data and provider-side facts are read by the API; they are written only by PUSO staff tooling (the migration role / future admin).
    GRANT SELECT ON healthcare_providers, doctors, doctor_availability_slots, follow_up_instructions TO puso_app;
    GRANT SELECT, INSERT, UPDATE ON appointments TO puso_app;                 -- no DELETE: a request is cancelled, never erased
    GRANT SELECT, INSERT ON appointment_events TO puso_app;                   -- append-only
    GRANT SELECT, INSERT ON health_reports TO puso_app;                       -- an immutable snapshot
    GRANT SELECT, INSERT, UPDATE ON report_shares TO puso_app;                -- revoke / count a view; no DELETE
    GRANT SELECT ON prevention_programs TO puso_app;                          -- content is approved out of band, never by the API
    GRANT SELECT, INSERT, UPDATE ON program_enrollments, enrollment_actions TO puso_app;
    GRANT SELECT, INSERT, UPDATE ON health_goals TO puso_app;
    GRANT SELECT, INSERT ON goal_check_ins TO puso_app;
    GRANT USAGE, SELECT ON SEQUENCE appointment_events_id_seq TO puso_app;
  END IF;
END
$$;
