-- Phase 32 — Lifestyle Medicine foundation (LIFESTYLE_MEDICINE_PLAN §7, BD-95/BD-96).
-- Self-reported activity and sleep only. No sensor-derived value exists: `source` can only be 'self_report'.

-- 1. New scope `lifestyle` (nutrition, activity, sleep). No preset contains it; existing grants are untouched.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.conrelid::regclass::text AS t, c.conname FROM pg_constraint c
           WHERE c.contype = 'c' AND c.conrelid::regclass::text IN ('access_grants', 'access_requests', 'provider_data_request_items')
             AND pg_get_constraintdef(c.oid) LIKE '%''contact''%' AND pg_get_constraintdef(c.oid) LIKE '%''sos''%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.t, r.conname);
  END LOOP;
END $$;
ALTER TABLE access_grants ADD CONSTRAINT access_grants_scope_check
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle'));
ALTER TABLE access_requests ADD CONSTRAINT access_requests_scopes_check
  CHECK (cardinality(scopes) BETWEEN 1 AND 11
         AND scopes <@ ARRAY['summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle']::text[]);
ALTER TABLE provider_data_request_items ADD CONSTRAINT provider_data_request_items_scope_check
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle'));

-- 2. Consent purpose (version 0 = DRAFT, same rule as the others: staging/production refuse it until legal text exists, L1).
ALTER TABLE consent_purposes DROP CONSTRAINT consent_purposes_code_check;
ALTER TABLE consent_purposes ADD CONSTRAINT consent_purposes_code_check
  CHECK (code IN ('device_data', 'ai_analysis', 'family_sharing', 'provider_sharing', 'emergency_location', 'notifications', 'lifestyle_self_report'));
INSERT INTO consent_purposes (code, version, title, body_markdown, required_for_device, default_expiry_days, published_at) VALUES
  ('lifestyle_self_report', 0, 'Ghi nhận lối sống tự khai', 'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL);

-- 3. Steps and active minutes may be entered by hand (sleep_duration already can). Quality stays 'fair'/unverified.
UPDATE metric_definitions SET manual_allowed = true, allowed_sources = array_append(allowed_sources, 'manual')
 WHERE code IN ('steps', 'active_minutes') AND NOT ('manual' = ANY (allowed_sources));

-- 4. Entries: tags and diary data that have no measurement home. Numeric values live ONLY in health_measurements (one source of truth);
--    `measurement_ids` points at them. Soft delete only; the subject is always the author (BD-11 / BD-46 are still open).
CREATE TABLE lifestyle_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pillar          text NOT NULL CHECK (pillar IN ('nutrition', 'activity', 'sleep', 'stress', 'substances', 'social')),
  kind            text NOT NULL CHECK (kind IN ('workout', 'sleep_diary')),
  local_date      date NOT NULL,
  occurred_at     timestamptz NOT NULL,
  time_zone       text NOT NULL,
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  source          text NOT NULL DEFAULT 'self_report' CHECK (source = 'self_report'),
  measurement_ids uuid[] NOT NULL DEFAULT '{}',
  created_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz,
  deleted_at      timestamptz,
  CHECK ((pillar = 'activity' AND kind = 'workout') OR (pillar = 'sleep' AND kind = 'sleep_diary')),
  CHECK (created_by = subject_user_id)
);
CREATE INDEX lifestyle_entries_subject_idx ON lifestyle_entries (subject_user_id, pillar, local_date DESC, created_at DESC, id DESC) WHERE deleted_at IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON lifestyle_entries TO puso_app; -- no DELETE: removal is a soft delete
  END IF;
END $$;
