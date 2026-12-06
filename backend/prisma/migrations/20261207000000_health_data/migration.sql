-- Phase 22: health data core (partitioned measurements, idempotency registry, revisions, batches, rollups).
-- Forward-only. Backward compatible: the Phase 21 application does not touch these tables.
-- Deviations from DATABASE_DESIGN §3.5 / HEALTH_DATA_ARCHITECTURE are listed in BD-44…BD-49 and PHASE_22_REPORT.

-- ---------------------------------------------------------------------------
-- Metric catalogue additions (reference data; technical limits only, never clinical thresholds)
-- ---------------------------------------------------------------------------
ALTER TABLE metric_definitions
  ADD COLUMN stale_after_hours integer NOT NULL DEFAULT 24 CHECK (stale_after_hours BETWEEN 1 AND 8760),
  ADD COLUMN variant_kind      text    CHECK (variant_kind IN ('method', 'context')),
  ADD COLUMN variants          text[]  NOT NULL DEFAULT '{}',
  ADD CHECK ((variant_kind IS NULL) = (cardinality(variants) = 0));
COMMENT ON COLUMN metric_definitions.stale_after_hours IS 'Product freshness parameter (NOT clinical). Provisional, needs product confirmation.';
COMMENT ON COLUMN metric_definitions.variant_kind IS 'Measurements with different variants are never combined: hrv by method, glucose by context.';
UPDATE metric_definitions SET stale_after_hours = 168 WHERE code IN ('weight', 'glucose');
UPDATE metric_definitions SET variant_kind = 'method',  variants = ARRAY['rmssd', 'sdnn'] WHERE code = 'hrv';
UPDATE metric_definitions SET variant_kind = 'context', variants = ARRAY['fasting', 'post_meal', 'random', 'unspecified'] WHERE code = 'glucose';

-- ---------------------------------------------------------------------------
-- Raw measurements: partitioned by month of measurement time (UTC).
-- ---------------------------------------------------------------------------
CREATE TABLE health_measurements (
  id               bigint GENERATED ALWAYS AS IDENTITY,
  public_id        uuid NOT NULL DEFAULT gen_random_uuid(),
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric           text NOT NULL REFERENCES metric_definitions(code),
  variant          text NOT NULL DEFAULT '',
  value            numeric(10,3) NOT NULL,
  value2           numeric(10,3),
  unit             text NOT NULL,
  measured_at      timestamptz NOT NULL,
  measured_until   timestamptz,
  ingested_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  source           text NOT NULL CHECK (source IN ('watch', 'cuff', 'manual', 'verified_record', 'import')),
  device_id        uuid,                                   -- FK to devices is added by Phase 23 (no devices table yet)
  quality          text NOT NULL DEFAULT 'unknown' CHECK (quality IN ('good', 'fair', 'poor', 'unknown')),
  verification     text NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'device_reported', 'provider_verified')),
  reading_group_id uuid,
  context          text CHECK (context IN ('fasting', 'post_meal', 'random', 'resting', 'sleep', 'exercise')),
  note             text CHECK (char_length(note) <= 200),
  idempotency_key  text NOT NULL,
  batch_id         uuid,
  created_by       uuid REFERENCES users(id),
  updated_at       timestamptz,
  deleted_at       timestamptz,
  metadata         jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (id, measured_at),
  UNIQUE (public_id, measured_at),
  CHECK (value <> 'NaN'::numeric AND (value2 IS NULL OR value2 <> 'NaN'::numeric)),
  CHECK (measured_until IS NULL OR measured_until >= measured_at),
  -- Provenance is derived from the trusted channel, never from the client.
  CHECK (source <> 'manual' OR (device_id IS NULL AND verification = 'unverified' AND created_by IS NOT NULL)),
  CHECK (source NOT IN ('watch', 'cuff') OR (device_id IS NOT NULL AND verification = 'device_reported')),
  CHECK ((verification = 'provider_verified') = (source = 'verified_record')),
  -- Blood pressure is one coherent reading: systolic and diastolic together, systolic > diastolic.
  CHECK ((metric = 'blood_pressure') = (value2 IS NOT NULL)),
  CHECK (metric <> 'blood_pressure' OR value > value2),
  -- Incompatible definitions are kept apart (HRV method, glucose context) and never mixed.
  CHECK (metric <> 'hrv' OR variant IN ('rmssd', 'sdnn')),
  CHECK (metric <> 'glucose' OR variant IN ('fasting', 'post_meal', 'random', 'unspecified')),
  CHECK (metric IN ('hrv', 'glucose') OR variant = '')
) PARTITION BY RANGE (measured_at);

CREATE INDEX health_measurements_latest_idx ON health_measurements (subject_user_id, metric, variant, measured_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX health_measurements_list_idx   ON health_measurements (subject_user_id, measured_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX health_measurements_group_idx  ON health_measurements (reading_group_id) WHERE reading_group_id IS NOT NULL;
-- Rows outside the pre-created months land here instead of failing (or being dropped); ops check the row count.
CREATE TABLE health_measurements_default PARTITION OF health_measurements DEFAULT;
COMMENT ON TABLE health_measurements IS 'Self-reported (manual) and device-reported measurements. No retention policy is defined; nothing is deleted automatically.';

-- ---------------------------------------------------------------------------
-- Idempotency registry. Uniqueness inside a partitioned table must include the partition key, which
-- would let the same source key be stored twice with different measured_at. This table is global.
-- ---------------------------------------------------------------------------
CREATE TABLE measurement_keys (
  subject_user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source                text NOT NULL,
  idempotency_key       text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  payload_sha256        text NOT NULL,
  measurement_public_id uuid NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (subject_user_id, source, idempotency_key)
);

-- Edit/delete history of manual measurements. No FK into the partitioned table (the row may move
-- partition when its measurement time is corrected); public_id is the stable reference.
CREATE TABLE measurement_revisions (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  measurement_public_id uuid NOT NULL,
  subject_user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision_no           integer NOT NULL CHECK (revision_no >= 1),
  change_type           text NOT NULL CHECK (change_type IN ('update', 'delete')),
  previous              jsonb NOT NULL,
  reason                text CHECK (char_length(reason) <= 200),
  changed_by            uuid NOT NULL REFERENCES users(id),
  changed_at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (measurement_public_id, revision_no)
);

CREATE TABLE ingestion_batches (
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id              uuid NOT NULL,
  device_id       uuid,
  received_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_count    integer NOT NULL CHECK (record_count >= 0),
  accepted_count  integer NOT NULL CHECK (accepted_count >= 0),
  duplicate_count integer NOT NULL CHECK (duplicate_count >= 0),
  rejected_count  integer NOT NULL CHECK (rejected_count >= 0),
  first_measured_at timestamptz,
  last_measured_at  timestamptz,
  payload_sha256  text NOT NULL,
  result          jsonb NOT NULL,                          -- {accepted, duplicates, rejected:[{clientRecordId, code}]}: no values
  PRIMARY KEY (subject_user_id, id)
);

-- ---------------------------------------------------------------------------
-- Rollups: derived data, always recomputable from health_measurements.
-- Statistics use samples whose quality is not 'poor' ("used"); poor samples are counted, never averaged.
-- ---------------------------------------------------------------------------
CREATE TABLE measurement_rollups_hourly (
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric          text NOT NULL REFERENCES metric_definitions(code),
  variant         text NOT NULL DEFAULT '',
  bucket_start    timestamptz NOT NULL,
  sample_count    integer NOT NULL,
  used_count      integer NOT NULL,
  min_value       numeric(12,3), max_value numeric(12,3), avg_value numeric(12,3), sum_value numeric(14,3), last_value numeric(12,3),
  min_value2      numeric(12,3), max_value2 numeric(12,3), avg_value2 numeric(12,3), last_value2 numeric(12,3),
  manual_count    integer NOT NULL DEFAULT 0,
  poor_count      integer NOT NULL DEFAULT 0,
  computed_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (subject_user_id, metric, variant, bucket_start),
  CHECK (used_count <= sample_count AND poor_count <= sample_count AND manual_count <= sample_count)
);
CREATE TABLE measurement_rollups_daily (
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric          text NOT NULL REFERENCES metric_definitions(code),
  variant         text NOT NULL DEFAULT '',
  bucket_start    timestamptz NOT NULL,                    -- local midnight of local_date in time_zone, as an instant
  local_date      date NOT NULL,
  time_zone       text NOT NULL,                           -- the zone used, so the bucket is reproducible after a zone change
  sample_count    integer NOT NULL,
  used_count      integer NOT NULL,
  min_value       numeric(12,3), max_value numeric(12,3), avg_value numeric(12,3), sum_value numeric(14,3), last_value numeric(12,3),
  min_value2      numeric(12,3), max_value2 numeric(12,3), avg_value2 numeric(12,3), last_value2 numeric(12,3),
  manual_count    integer NOT NULL DEFAULT 0,
  poor_count      integer NOT NULL DEFAULT 0,
  computed_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (subject_user_id, metric, variant, local_date),
  CHECK (used_count <= sample_count AND poor_count <= sample_count AND manual_count <= sample_count)
);
CREATE INDEX measurement_rollups_daily_bucket_idx ON measurement_rollups_daily (subject_user_id, metric, variant, bucket_start);

-- ---------------------------------------------------------------------------
-- Partition maintenance. Creates the missing monthly partitions between two months (inclusive).
-- Rows that already sit in the default partition for a month are MOVED into its new partition first,
-- so late/historical data is never lost and never blocks partition creation.
-- Runs with the owner's rights (puso_migrator) so the worker (puso_app, no DDL) can call it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ensure_health_partitions(from_month date, to_month date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  m          date := date_trunc('month', from_month)::date;
  last_m     date := date_trunc('month', to_month)::date;
  part_name  text;
  lo         timestamptz;
  hi         timestamptz;
  created    integer := 0;
BEGIN
  IF from_month < DATE '2000-01-01' OR last_m > (date_trunc('month', now()) + interval '24 months')::date OR last_m < m
     OR (last_m - m) > 3700 THEN
    RAISE EXCEPTION 'partition range out of bounds: % .. %', from_month, to_month;
  END IF;
  WHILE m <= last_m LOOP
    part_name := format('health_measurements_p%s', to_char(m, 'YYYYMM'));
    IF to_regclass(format('public.%I', part_name)) IS NULL THEN
      lo := m::timestamp AT TIME ZONE 'UTC';
      hi := (m + interval '1 month')::timestamp AT TIME ZONE 'UTC';
      EXECUTE format('CREATE TABLE public.%I (LIKE public.health_measurements INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES INCLUDING COMMENTS)', part_name);
      EXECUTE format('WITH moved AS (DELETE FROM public.health_measurements_default WHERE measured_at >= %L AND measured_at < %L RETURNING *) INSERT INTO public.%I SELECT * FROM moved', lo, hi, part_name);
      EXECUTE format('ALTER TABLE public.health_measurements ATTACH PARTITION public.%I FOR VALUES FROM (%L) TO (%L)', part_name, lo, hi);
      created := created + 1;
    END IF;
    m := (m + interval '1 month')::date;
  END LOOP;
  RETURN created;
END;
$$;

-- Operational check: rows in the default partition mean a partition was missing when they arrived.
CREATE OR REPLACE FUNCTION health_default_partition_rows() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT count(*) FROM public.health_measurements_default $$;

SELECT ensure_health_partitions((date_trunc('month', now()) - interval '3 months')::date, (date_trunc('month', now()) + interval '3 months')::date);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    -- Measurements are soft-deleted (UPDATE); the application can never DELETE or TRUNCATE them.
    GRANT SELECT, INSERT, UPDATE ON health_measurements TO puso_app;
    GRANT SELECT, INSERT ON measurement_keys, measurement_revisions, ingestion_batches TO puso_app;
    GRANT USAGE, SELECT ON SEQUENCE measurement_revisions_id_seq TO puso_app;
    -- Derived data: recomputed by delete + insert.
    GRANT SELECT, INSERT, UPDATE, DELETE ON measurement_rollups_hourly, measurement_rollups_daily TO puso_app;
    REVOKE ALL ON FUNCTION ensure_health_partitions(date, date) FROM PUBLIC;
    REVOKE ALL ON FUNCTION health_default_partition_rows() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ensure_health_partitions(date, date) TO puso_app;
    GRANT EXECUTE ON FUNCTION health_default_partition_rows() TO puso_app;
  END IF;
END
$$;
