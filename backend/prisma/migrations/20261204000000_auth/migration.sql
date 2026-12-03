-- Phase 19 — Authentication (DATABASE_DESIGN §3.1, SECURITY_ARCHITECTURE §1).
-- users/user_profiles are owned by `identity`; password_hash is read/written only by `auth`.

CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164            text NOT NULL UNIQUE CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email                 text UNIQUE CHECK (email = lower(email)),
  password_hash         text,
  phone_verified_at     timestamptz,
  status                text NOT NULL DEFAULT 'pending_verification'
                        CHECK (status IN ('pending_verification', 'active', 'locked', 'deletion_pending', 'deleted')),
  platform_role         text NOT NULL DEFAULT 'user' CHECK (platform_role IN ('user', 'provider_staff', 'admin')),
  time_zone             text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  locale                text NOT NULL DEFAULT 'vi-VN',
  created_at            timestamptz NOT NULL DEFAULT now(),
  deletion_requested_at timestamptz,
  deleted_at            timestamptz,
  CHECK (status <> 'active' OR phone_verified_at IS NOT NULL)
);

CREATE TABLE user_profiles (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name      text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
  short_name     text,
  birth_date     date CHECK (birth_date > '1900-01-01'),
  sex            text CHECK (sex IN ('female', 'male', 'other', 'unspecified')),
  usage_role     text CHECK (usage_role IN ('self', 'caregiver', 'both', 'senior')),
  avatar_file_id uuid,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE otp_challenges (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164      text NOT NULL,
  user_id         uuid REFERENCES users(id) ON DELETE CASCADE,
  purpose         text NOT NULL CHECK (purpose IN ('register', 'login', 'recovery', 'phone_change')),
  code_hash       text NOT NULL,
  attempts        smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  delivery_status text NOT NULL DEFAULT 'queued' CHECK (delivery_status IN ('queued', 'sent', 'delivery_failed', 'suppressed', 'dev_logged')),
  expires_at      timestamptz NOT NULL,
  consumed_at     timestamptz,
  created_ip_hash text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_phone_created_idx ON otp_challenges (phone_e164, created_at DESC);
COMMENT ON COLUMN otp_challenges.delivery_status IS 'suppressed = no SMS sent on purpose (anti-enumeration decoy). dev_logged = development log adapter, NOT delivered.';

CREATE TABLE auth_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_label  text CHECK (char_length(client_label) <= 80),
  ip_hash       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('logout', 'logout_all', 'reuse_detected', 'password_changed', 'password_reset', 'admin', 'expired')),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX auth_sessions_user_active_idx ON auth_sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  replaced_by uuid REFERENCES refresh_tokens(id)
);
CREATE INDEX refresh_tokens_session_idx ON refresh_tokens (session_id);

-- ---------------------------------------------------------------------------
-- Audit log: append-only, partitioned monthly (AUTHORIZATION_MATRIX §8).
-- ---------------------------------------------------------------------------
CREATE TABLE audit_logs (
  id                bigint GENERATED ALWAYS AS IDENTITY,
  occurred_at       timestamptz NOT NULL DEFAULT now(),
  request_id        text,
  actor_type        text NOT NULL CHECK (actor_type IN ('user', 'provider', 'system', 'admin', 'anonymous')),
  actor_user_id     uuid,
  actor_provider_id uuid,
  action            text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  subject_user_id   uuid,
  resource_type     text,
  resource_id       text,
  scope             text,
  outcome           text NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
  purpose           text,
  ip_hash           text,
  client_label      text,
  details           jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);
CREATE INDEX audit_logs_subject_idx ON audit_logs (subject_user_id, occurred_at DESC);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, occurred_at DESC);
-- Catches rows outside pre-created months (clock skew, missed job) instead of failing writes.
CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT;
SELECT ensure_monthly_partitions('audit_logs'::regclass, 3);

CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
-- Row triggers on a partitioned parent cover existing and future partitions; TRUNCATE is
-- prevented by privileges (puso_app has INSERT/SELECT only).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON users, user_profiles TO puso_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON otp_challenges, auth_sessions, refresh_tokens TO puso_app;
    GRANT SELECT, INSERT ON audit_logs TO puso_app;
  END IF;
END
$$;
