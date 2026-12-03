-- Phase 18 — Backend Foundation
-- Hand-written (BD-05). Mirrors docs/backend/DATABASE_DESIGN.md. Runs as puso_migrator.
-- Grants to puso_app come from default privileges set in docker/postgres/init (or ops for managed DBs);
-- the explicit GRANTs at the end make the intent visible and are idempotent.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
CREATE TABLE metric_definitions (
  code            text PRIMARY KEY,
  display_name    text NOT NULL,
  unit            text NOT NULL,
  value_kind      text NOT NULL CHECK (value_kind IN ('instant', 'interval_sum', 'session')),
  has_value2      boolean NOT NULL DEFAULT false,
  manual_allowed  boolean NOT NULL,
  allowed_sources text[] NOT NULL CHECK (allowed_sources <@ ARRAY['watch', 'cuff', 'manual', 'verified_record', 'import']::text[]),
  tech_min        numeric NOT NULL,
  tech_max        numeric NOT NULL,
  tech2_min       numeric,
  tech2_max       numeric,
  decimals        smallint NOT NULL CHECK (decimals BETWEEN 0 AND 3),
  rollup          text NOT NULL CHECK (rollup IN ('avg', 'sum', 'last')),
  CHECK (tech_min < tech_max),
  CHECK (has_value2 = (tech2_min IS NOT NULL AND tech2_max IS NOT NULL))
);
COMMENT ON TABLE metric_definitions IS 'Technical (physical) limits only. Not clinical thresholds.';

CREATE TABLE consent_purposes (
  code                text PRIMARY KEY CHECK (code IN ('device_data', 'ai_analysis', 'family_sharing', 'provider_sharing', 'emergency_location', 'notifications')),
  version             integer NOT NULL CHECK (version >= 0),
  title               text NOT NULL,
  body_markdown       text NOT NULL,
  required_for_device boolean NOT NULL DEFAULT false,
  default_expiry_days integer CHECK (default_expiry_days > 0),
  published_at        timestamptz,
  CHECK (version = 0 OR published_at IS NOT NULL)
);
COMMENT ON COLUMN consent_purposes.version IS '0 = draft text, not legally approved; consent must not be recorded against version 0 in production.';

-- ---------------------------------------------------------------------------
-- Idempotency-Key store (API_DESIGN §1)
-- response_status IS NULL  => request in progress
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  user_id         uuid NOT NULL,
  route           text NOT NULL,
  key             text NOT NULL CHECK (char_length(key) BETWEEN 8 AND 128),
  request_hash    text NOT NULL,
  response_status smallint,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route, key)
);
CREATE INDEX idempotency_keys_created_at_idx ON idempotency_keys (created_at);

-- ---------------------------------------------------------------------------
-- Transactional outbox (BD-06)
-- ---------------------------------------------------------------------------
CREATE TABLE outbox_events (
  id           bigserial PRIMARY KEY,
  type         text NOT NULL CHECK (type ~ '^[a-z_-]+(\.[a-z_]+){2}$'),
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts     smallint NOT NULL DEFAULT 0,
  last_error   text
);
-- Partial index: Prisma cannot model it (BD-05); relay scans only unpublished rows.
CREATE INDEX outbox_events_unpublished_idx ON outbox_events (id) WHERE published_at IS NULL;

-- ---------------------------------------------------------------------------
-- Monthly range partition helper (spike for BD-04/BD-05).
-- Used later by health_measurements and audit_logs. Creates partitions for the
-- current month and `months_ahead` following months; safe to run repeatedly.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ensure_monthly_partitions(parent regclass, months_ahead integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql
-- Runs with the owner's (puso_migrator) rights so the worker (puso_app, no DDL) can pre-create
-- partitions. Locked search_path; only accepts real partitioned tables.
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  base_name text := (SELECT relname FROM pg_class WHERE oid = parent);
  nsp       text := (SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = parent);
  start_m   date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  m         date;
  part_name text;
  created   integer := 0;
BEGIN
  IF (SELECT relkind FROM pg_class WHERE oid = parent) <> 'p' THEN
    RAISE EXCEPTION '% is not a partitioned table', parent;
  END IF;
  IF months_ahead < 0 OR months_ahead > 24 THEN
    RAISE EXCEPTION 'months_ahead out of range: %', months_ahead;
  END IF;
  FOR i IN 0..months_ahead LOOP
    m := (start_m + make_interval(months => i))::date;
    part_name := format('%s_p%s', base_name, to_char(m, 'YYYYMM'));
    IF to_regclass(format('%I.%I', nsp, part_name)) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE %I.%I PARTITION OF %s FOR VALUES FROM (%L) TO (%L)',
        nsp, part_name, parent, (m::timestamp AT TIME ZONE 'UTC'), ((m + interval '1 month')::timestamp AT TIME ZONE 'UTC')
      );
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END;
$$;

-- ---------------------------------------------------------------------------
-- Privileges (roles are created outside migrations; skip silently if absent, e.g. on a
-- throw-away shadow database).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT ON metric_definitions, consent_purposes TO puso_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON idempotency_keys, outbox_events TO puso_app;
    GRANT USAGE, SELECT ON SEQUENCE outbox_events_id_seq TO puso_app;
    REVOKE ALL ON FUNCTION ensure_monthly_partitions(regclass, integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ensure_monthly_partitions(regclass, integer) TO puso_app;
  END IF;
END
$$;
