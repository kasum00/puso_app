-- Phase 34 — stress & harmful substances (BD-95/BD-98/BD-100). Self-reported labels and counts only; no score, no threshold, no sensor value.

-- 1. New scope `lifestyle_sensitive` (stress, substances). In NO preset; `lifestyle` does not open it; existing grants are untouched.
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
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive'));
ALTER TABLE access_requests ADD CONSTRAINT access_requests_scopes_check
  CHECK (cardinality(scopes) BETWEEN 1 AND 12
         AND scopes <@ ARRAY['summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive']::text[]);
ALTER TABLE provider_data_request_items ADD CONSTRAINT provider_data_request_items_scope_check
  CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact','lifestyle','lifestyle_sensitive'));

-- 2. Entry kinds: the pillar/kind pairing is enforced by the database.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.conname FROM pg_constraint c WHERE c.contype = 'c' AND c.conrelid = 'lifestyle_entries'::regclass AND pg_get_constraintdef(c.oid) LIKE '%sleep_diary%'
  LOOP
    EXECUTE format('ALTER TABLE lifestyle_entries DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_kind_check
  CHECK (kind IN ('workout', 'sleep_diary', 'meal', 'diet_habit', 'stress_checkin', 'relaxation', 'substance_log'));
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_pillar_kind_check
  CHECK ((pillar = 'activity' AND kind = 'workout') OR (pillar = 'sleep' AND kind = 'sleep_diary')
      OR (pillar = 'nutrition' AND kind IN ('meal', 'diet_habit'))
      OR (pillar = 'stress' AND kind IN ('stress_checkin', 'relaxation'))
      OR (pillar = 'substances' AND kind = 'substance_log'));
