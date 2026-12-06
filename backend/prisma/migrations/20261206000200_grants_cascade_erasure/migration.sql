-- Phase 21: let account erasure remove a user's grants.
-- access_grants rows are never deleted by anyone directly (revoke instead). But deleting a USER must
-- still be able to remove the grants that reference them (right to erasure; the erasure job itself is
-- not implemented yet, BD-33). A cascade runs the row trigger one level deeper than a direct
-- statement, which is what tells the two apart: pg_trigger_depth() > 1 means "caused by another
-- table's foreign-key action". The audit trail (append-only, no foreign key) is untouched.
CREATE OR REPLACE FUNCTION access_grants_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'access_grants rows are never deleted (revoke instead)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'access_grants: a revoked grant cannot change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW.id, NEW.grant_set_id, NEW.subject_user_id, NEW.grantee_type, NEW.grantee_user_id, NEW.grantee_provider_id, NEW.scope, NEW.access_level, NEW.source, NEW.preset_id, NEW.granted_by, NEW.granted_at, NEW.expires_at, NEW.metric_filter)
     IS DISTINCT FROM
     (OLD.id, OLD.grant_set_id, OLD.subject_user_id, OLD.grantee_type, OLD.grantee_user_id, OLD.grantee_provider_id, OLD.scope, OLD.access_level, OLD.source, OLD.preset_id, OLD.granted_by, OLD.granted_at, OLD.expires_at, OLD.metric_filter) THEN
    RAISE EXCEPTION 'access_grants: only revocation may update a grant' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
