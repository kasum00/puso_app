-- Phase 36 (BD-103): lifestyle goals (progress is DERIVED from the person's own entries, never stored) and in-app lifestyle reminders.
-- No new access scope: goals reuse `lifestyle` / `lifestyle_sensitive` by pillar; reminders are the owner's own configuration (never readable by others).

-- 1. Goals. The (pillar, measure) pairs are the closed catalogue of what can be counted from existing entries; `direction = at_most` is only
--    allowed for measures where "less" is a goal the person may set (a limit they chose). No title/free text: nothing sensitive in the row.
CREATE TABLE lifestyle_goals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pillar          text NOT NULL CHECK (pillar IN ('nutrition', 'activity', 'sleep', 'stress', 'substances', 'social')),
  measure         text NOT NULL,
  direction       text NOT NULL DEFAULT 'at_least' CHECK (direction IN ('at_least', 'at_most')),
  target_value    numeric(12, 3) NOT NULL CHECK (target_value > 0),
  period          text NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'archived')),
  due_date        date,
  time_zone       text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT lifestyle_goals_measure_ck CHECK ((pillar, measure) IN (
    ('activity', 'steps_total'), ('activity', 'active_minutes_total'), ('activity', 'workouts'),
    ('sleep', 'sleep_nights'), ('sleep', 'sleep_minutes_avg'),
    ('nutrition', 'meals'), ('nutrition', 'vegetable_times'), ('nutrition', 'fruit_times'), ('nutrition', 'sugary_drink_times'),
    ('stress', 'stress_checkins'), ('stress', 'relaxation_minutes'), ('stress', 'relaxation_sessions'),
    ('substances', 'substance_tobacco'), ('substances', 'substance_vaping'), ('substances', 'substance_alcohol'), ('substances', 'substance_passive_smoke'),
    ('social', 'social_contacts'), ('social', 'social_minutes'))),
  CONSTRAINT lifestyle_goals_direction_ck CHECK (direction = 'at_least' OR measure IN ('sugary_drink_times', 'substance_tobacco', 'substance_vaping', 'substance_alcohol', 'substance_passive_smoke'))
);
CREATE UNIQUE INDEX lifestyle_goals_active_uq ON lifestyle_goals (subject_user_id, measure, period, direction) WHERE status = 'active';
CREATE INDEX lifestyle_goals_subject_idx ON lifestyle_goals (subject_user_id, created_at DESC, id DESC);

-- 2. Reminders: a recurring in-app prompt at a local wall-clock time. `next_due_at` is the only scheduling state; the worker advances it in the same
--    transaction that creates the notification (source_key = reminder id + local date makes a retry or a second worker a no-op).
CREATE TABLE lifestyle_reminders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pillar              text NOT NULL CHECK (pillar IN ('nutrition', 'activity', 'sleep', 'stress', 'substances', 'social')),
  local_time          text NOT NULL CHECK (local_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekdays            smallint[] NOT NULL CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]),
  time_zone           text NOT NULL,
  enabled             boolean NOT NULL DEFAULT true,
  next_due_at         timestamptz,
  last_fired_on       date,
  created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (enabled OR next_due_at IS NULL)
);
CREATE UNIQUE INDEX lifestyle_reminders_slot_uq ON lifestyle_reminders (subject_user_id, pillar, local_time) ;
CREATE INDEX lifestyle_reminders_due_idx ON lifestyle_reminders (next_due_at) WHERE enabled;
CREATE INDEX lifestyle_reminders_subject_idx ON lifestyle_reminders (subject_user_id, created_at, id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON lifestyle_goals TO puso_app; -- no DELETE: a goal is archived, not erased
    GRANT SELECT, INSERT, UPDATE, DELETE ON lifestyle_reminders TO puso_app;
  END IF;
END $$;
