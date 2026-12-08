-- Phase 33 — Nutrition (self-reported). Two new entry kinds for the `nutrition` pillar; no new table, no measurement, no nutrient value.
--   meal       : one eating occasion (type, food-group tags, optional description, optional relative portion)
--   diet_habit : one local day's self-reported counts (vegetable / fruit / sugary-drink / salty-food times). A missing field = not reported; 0 = "none".
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.conname FROM pg_constraint c WHERE c.conrelid = 'lifestyle_entries'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%sleep_diary%'
  LOOP
    EXECUTE format('ALTER TABLE lifestyle_entries DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_kind_check CHECK (kind IN ('workout', 'sleep_diary', 'meal', 'diet_habit'));
ALTER TABLE lifestyle_entries ADD CONSTRAINT lifestyle_entries_pillar_kind_check CHECK (
  (pillar = 'activity' AND kind = 'workout') OR (pillar = 'sleep' AND kind = 'sleep_diary') OR (pillar = 'nutrition' AND kind IN ('meal', 'diet_habit')));
