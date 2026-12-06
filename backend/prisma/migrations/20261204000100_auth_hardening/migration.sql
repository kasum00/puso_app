-- Phase 19.1 — authentication hardening (forward-only; see docs/backend/MIGRATION_POLICY.md).
-- 1. Account state: administrative suspension is `suspended` (durable, in PostgreSQL). Temporary
--    login throttling is NEVER an account status — it lives only in Redis rate-limit keys.
--    `locked` is retired because it was ambiguous with login throttling (ACCOUNT_LOCKED).
--    Order matters: the old CHECK rejects 'suspended', so it is dropped before rows are converted
--    (caught by test/integration/migrations.spec.ts, upgrade with existing `locked` rows).
ALTER TABLE users DROP CONSTRAINT users_status_check;
UPDATE users SET status = 'suspended' WHERE status = 'locked';
ALTER TABLE users ADD CONSTRAINT users_status_check
  CHECK (status IN ('pending_verification', 'active', 'suspended', 'deletion_pending', 'deleted'));

-- 2. Why a session was revoked: account suspension and account deletion are distinct reasons.
ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_revoke_reason_check;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_revoke_reason_check
  CHECK (revoke_reason IN ('logout', 'logout_all', 'reuse_detected', 'password_changed', 'password_reset',
                           'account_suspended', 'account_deletion', 'admin', 'expired'));

-- 3. Asynchronous SMS delivery: `cancelled` = never sent because the challenge expired, was
--    consumed or was superseded before the worker picked it up.
ALTER TABLE otp_challenges DROP CONSTRAINT otp_challenges_delivery_status_check;
ALTER TABLE otp_challenges ADD CONSTRAINT otp_challenges_delivery_status_check
  CHECK (delivery_status IN ('queued', 'sent', 'delivery_failed', 'suppressed', 'dev_logged', 'cancelled'));
COMMENT ON COLUMN otp_challenges.delivery_status IS
  'queued = waiting for the worker; sent = accepted by a real provider; delivery_failed = provider failed after retries; '
  'suppressed = no SMS on purpose (anti-enumeration decoy); dev_logged = development log adapter, NOT delivered; '
  'cancelled = not sent because the challenge expired/was consumed/superseded first.';

-- 4. Indexes for foreign keys (cascading deletes) and maintenance queries (audit finding A17-05).
--    Plain CREATE INDEX is acceptable while these tables are small; on large tables use
--    CREATE INDEX CONCURRENTLY in a migration of its own (cannot run inside a transaction).
DROP INDEX auth_sessions_user_active_idx;
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_expires_idx ON auth_sessions (expires_at);
CREATE INDEX auth_sessions_revoked_idx ON auth_sessions (revoked_at) WHERE revoked_at IS NOT NULL;
CREATE INDEX otp_challenges_user_idx ON otp_challenges (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX otp_challenges_created_idx ON otp_challenges (created_at);
CREATE INDEX refresh_tokens_replaced_by_idx ON refresh_tokens (replaced_by) WHERE replaced_by IS NOT NULL;
