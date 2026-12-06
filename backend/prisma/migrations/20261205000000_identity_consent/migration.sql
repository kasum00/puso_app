-- Phase 20: identity, health profile, consent ledger, deletion requests.
-- Forward-only and backward compatible with the Phase 19.1 application (new columns are nullable,
-- new tables are unused by the previous version). See docs/backend/MIGRATION_POLICY.md.

-- ---------------------------------------------------------------------------
-- identity: onboarding completion is a timestamp (first completion wins).
-- ---------------------------------------------------------------------------
ALTER TABLE user_profiles ADD COLUMN onboarding_completed_at timestamptz;

-- ---------------------------------------------------------------------------
-- health-profile (DATABASE_DESIGN §3.4). NULL means "not provided".
-- preferred_provider_id has no foreign key yet: healthcare_providers arrives in Phase 26 and the
-- API refuses any non-null value until then.
-- ---------------------------------------------------------------------------
CREATE TABLE health_profiles (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  height_cm             numeric(5,1) CHECK (height_cm BETWEEN 50 AND 250),
  blood_type            text CHECK (blood_type IN ('A+','A-','B+','B-','AB+','AB-','O+','O-','unknown')),
  smoking               text CHECK (smoking IN ('never','former','current')),
  alcohol               text CHECK (alcohol IN ('none','occasional','regular')),
  activity_level        text CHECK (activity_level IN ('low','moderate','high')),
  goals                 text[] NOT NULL DEFAULT '{}' CHECK (cardinality(goals) <= 10),
  preferred_provider_id uuid,
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE medical_history_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category    text NOT NULL CHECK (category IN ('condition','allergy','family_history','surgery','other')),
  label       text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  note        text CHECK (char_length(note) <= 500),
  since       date,
  source      text NOT NULL DEFAULT 'self_reported' CHECK (source IN ('self_reported','provider_verified')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX medical_history_items_user_idx ON medical_history_items (user_id, category) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- consent ledger (DATABASE_DESIGN §3.2): append-only. The current state of a purpose is its newest
-- record. puso_app has INSERT/SELECT only and a trigger blocks UPDATE/DELETE for every role.
-- ---------------------------------------------------------------------------
CREATE TABLE consent_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose         text NOT NULL REFERENCES consent_purposes(code),
  purpose_version integer NOT NULL,
  granted         boolean NOT NULL,
  expires_at      timestamptz,
  source          text NOT NULL CHECK (source IN ('onboarding','settings','device_pairing','provider_request')),
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  ip_hash         text,
  client_label    text
);
CREATE INDEX consent_records_user_purpose_idx ON consent_records (user_id, purpose, recorded_at DESC, id DESC);
CREATE INDEX consent_records_user_time_idx ON consent_records (user_id, recorded_at DESC, id DESC);

CREATE OR REPLACE FUNCTION consent_records_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'consent_records is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER consent_records_no_update_delete
  BEFORE UPDATE OR DELETE ON consent_records
  FOR EACH ROW EXECUTE FUNCTION consent_records_append_only();

-- ---------------------------------------------------------------------------
-- account deletion requests. Recording the request and ending access is implemented; erasing the
-- data after `scheduled_for` is NOT (legal retention rules are an open question, see
-- BACKEND_DECISIONS BD-33).
-- ---------------------------------------------------------------------------
CREATE TABLE deletion_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','cancelled','completed')),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  scheduled_for timestamptz NOT NULL,
  ip_hash       text,
  CHECK (scheduled_for > requested_at)
);
-- At most one pending request per user: a double submit or a race gets CONFLICT, not a second row.
CREATE UNIQUE INDEX deletion_requests_one_pending_idx ON deletion_requests (user_id) WHERE status = 'pending';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON health_profiles, deletion_requests TO puso_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON medical_history_items TO puso_app;
    GRANT SELECT, INSERT ON consent_records TO puso_app;
  END IF;
END
$$;
