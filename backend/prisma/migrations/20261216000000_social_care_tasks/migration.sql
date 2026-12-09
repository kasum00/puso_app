-- Phase 35 — social connection (self-report), care tasks and family nudges (BD-97, BD-102). No sensor, no inference from private communications, no score.

-- 1. New scope `care_requests`: permission to ASK a relative (a care task, a nudge). In NO preset; no read scope implies it; existing grants are untouched.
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
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive','care_requests'));
ALTER TABLE access_requests ADD CONSTRAINT access_requests_scopes_check
  CHECK (cardinality(scopes) BETWEEN 1 AND 13
         AND scopes <@ ARRAY['summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive','care_requests']::text[]);
ALTER TABLE provider_data_request_items ADD CONSTRAINT provider_data_request_items_scope_check
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive','care_requests'));

-- 2. Consent purpose (version 0 = DRAFT: staging/production refuse it until approved legal text exists).
ALTER TABLE consent_purposes DROP CONSTRAINT consent_purposes_code_check;
ALTER TABLE consent_purposes ADD CONSTRAINT consent_purposes_code_check
  CHECK (code IN ('device_data', 'ai_analysis', 'family_sharing', 'provider_sharing', 'emergency_location', 'notifications', 'lifestyle_self_report', 'lifestyle_family_checkin'));
INSERT INTO consent_purposes (code, version, title, body_markdown, required_for_device, default_expiry_days, published_at) VALUES
  ('lifestyle_family_checkin', 0, 'Nhận yêu cầu và nhắc từ người thân', 'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL);

-- 3. Social entries reuse lifestyle_entries; the pillar/kind pairing stays enforced by the database.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.conname FROM pg_constraint c WHERE c.contype = 'c' AND c.conrelid = 'lifestyle_entries'::regclass AND pg_get_constraintdef(c.oid) LIKE '%substance_log%'
  LOOP
    EXECUTE format('ALTER TABLE lifestyle_entries DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_kind_check
  CHECK (kind IN ('workout', 'sleep_diary', 'meal', 'diet_habit', 'stress_checkin', 'relaxation', 'substance_log', 'social_contact'));
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_pillar_kind_check
  CHECK ((pillar = 'activity' AND kind = 'workout') OR (pillar = 'sleep' AND kind = 'sleep_diary')
      OR (pillar = 'nutrition' AND kind IN ('meal', 'diet_habit'))
      OR (pillar = 'stress' AND kind IN ('stress_checkin', 'relaxation'))
      OR (pillar = 'substances' AND kind = 'substance_log')
      OR (pillar = 'social' AND kind = 'social_contact'));

-- 4. Care tasks: a REQUEST from a relative to the subject, with a FIXED kind (no free text). Only the subject answers it (done / declined); the requester may cancel it.
--    Not a write on the subject's data: completing a task records nothing about health or feelings.
CREATE TABLE care_tasks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('measure_bp', 'measure_glucose', 'take_meds', 'call_back', 'check_in')),
  due_at            timestamptz,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'declined', 'cancelled')),
  responded_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (requester_user_id <> subject_user_id),
  CHECK ((status = 'open') = (responded_at IS NULL))
);
CREATE UNIQUE INDEX care_tasks_open_uq ON care_tasks (requester_user_id, subject_user_id, kind) WHERE status = 'open';
CREATE INDEX care_tasks_subject_idx ON care_tasks (subject_user_id, created_at DESC, id DESC);
CREATE INDEX care_tasks_requester_idx ON care_tasks (requester_user_id, created_at DESC, id DESC);

-- 5. Nudges: one row per accepted nudge, kept so the per-pair daily limit is a plain count. No text, no health value.
CREATE TABLE care_nudges (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('measure_bp', 'measure_glucose', 'take_meds', 'check_in', 'general')),
  local_date        date NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (sender_user_id <> recipient_user_id)
);
CREATE INDEX care_nudges_pair_idx ON care_nudges (sender_user_id, recipient_user_id, local_date);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON care_tasks TO puso_app; -- no DELETE: a cancelled/answered task stays as history until retention
    GRANT SELECT, INSERT ON care_nudges TO puso_app;
  END IF;
END $$;
