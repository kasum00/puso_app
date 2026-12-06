-- Phase 21: family relationships, invitations, access grants, access requests, provider data requests.
-- Forward-only. Backward compatible: the Phase 20 application does not touch these tables.
-- Deviations from DATABASE_DESIGN §3.2/3.3 are listed in BD-38 and PHASE_21_REPORT §Deviations.

-- ---------------------------------------------------------------------------
-- Relationships and invitations (family)
-- ---------------------------------------------------------------------------
CREATE TABLE care_relationships (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- the person who may be granted access
  subject_user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- the data subject
  relation_label            text NOT NULL CHECK (char_length(relation_label) BETWEEN 1 AND 40),
  role                      text NOT NULL DEFAULT 'family' CHECK (role IN ('family', 'caregiver', 'emergency_contact')),
  status                    text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  created_via_invitation_id uuid,
  created_at                timestamptz NOT NULL DEFAULT now(),
  removed_at                timestamptz,
  removed_by                uuid REFERENCES users(id),
  CHECK (viewer_user_id <> subject_user_id),
  CHECK ((status = 'removed') = (removed_at IS NOT NULL))
);
CREATE UNIQUE INDEX care_relationships_active_idx ON care_relationships (viewer_user_id, subject_user_id) WHERE status = 'active';
CREATE INDEX care_relationships_subject_idx ON care_relationships (subject_user_id) WHERE status = 'active';

-- No token column: the invitation is accepted by the signed-in user whose verified phone number equals
-- the invited one (BD-38). A token would need an SMS channel that does not exist yet.
CREATE TABLE family_invitations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_phone_e164 text NOT NULL CHECK (invitee_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  relation_label     text NOT NULL CHECK (char_length(relation_label) BETWEEN 1 AND 30),
  direction          text NOT NULL CHECK (direction IN ('i_care_for_them', 'they_care_for_me')),
  message            text CHECK (char_length(message) <= 200),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at         timestamptz NOT NULL,
  accepted_by        uuid REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  decided_at         timestamptz,
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX family_invitations_pending_idx ON family_invitations (inviter_user_id, invitee_phone_e164) WHERE status = 'pending';
CREATE INDEX family_invitations_invitee_idx ON family_invitations (invitee_phone_e164, created_at DESC);
CREATE INDEX family_invitations_inviter_idx ON family_invitations (inviter_user_id, created_at DESC);
ALTER TABLE care_relationships ADD FOREIGN KEY (created_via_invitation_id) REFERENCES family_invitations(id);

-- ---------------------------------------------------------------------------
-- Grants. One row per (subject, grantee, scope). `grant_set_id` groups the rows written by one
-- operation: it is the id exposed by the API. Rows are never deleted or edited; revocation is
-- recorded (revoked_at), so the history of who could see what is evidence.
-- ---------------------------------------------------------------------------
CREATE TABLE access_grants (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_set_id        uuid NOT NULL,
  subject_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grantee_type        text NOT NULL CHECK (grantee_type IN ('user', 'provider')),
  grantee_user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  grantee_provider_id uuid,                        -- no FK until healthcare_providers exists (Phase 26)
  scope               text NOT NULL CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact')),
  access_level        text NOT NULL DEFAULT 'read' CHECK (access_level IN ('read', 'read_write')),
  metric_filter       text[],
  source              text NOT NULL CHECK (source IN ('preset', 'manual', 'access_request', 'provider_data_request')),
  preset_id           text CHECK (preset_id IN ('full', 'summary', 'alerts', 'emergency', 'appointments')),
  granted_by          uuid NOT NULL REFERENCES users(id),
  granted_at          timestamptz NOT NULL DEFAULT now(),   -- effective from; a future value = not yet effective
  expires_at          timestamptz,
  revoked_at          timestamptz,
  revoked_by          uuid REFERENCES users(id),
  revoke_reason       text CHECK (revoke_reason IN ('subject', 'replaced', 'relationship_removed', 'consent_withdrawn')),
  CHECK ((grantee_type = 'user' AND grantee_user_id IS NOT NULL AND grantee_provider_id IS NULL)
      OR (grantee_type = 'provider' AND grantee_provider_id IS NOT NULL AND grantee_user_id IS NULL)),
  CHECK (grantee_user_id IS DISTINCT FROM subject_user_id),
  CHECK (granted_by = subject_user_id),             -- only the subject grants access to their own data
  CHECK (expires_at IS NULL OR expires_at > granted_at),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE UNIQUE INDEX access_grants_active_user_idx ON access_grants (subject_user_id, grantee_user_id, scope) WHERE revoked_at IS NULL AND grantee_type = 'user';
CREATE UNIQUE INDEX access_grants_active_provider_idx ON access_grants (subject_user_id, grantee_provider_id, scope) WHERE revoked_at IS NULL AND grantee_type = 'provider';
CREATE INDEX access_grants_by_grantee_idx ON access_grants (grantee_user_id, subject_user_id) WHERE revoked_at IS NULL;
CREATE INDEX access_grants_by_subject_idx ON access_grants (subject_user_id, grant_set_id);

-- Grants are append-and-revoke: the only permitted UPDATE sets the revocation columns once.
CREATE OR REPLACE FUNCTION access_grants_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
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
CREATE TRIGGER access_grants_guard BEFORE UPDATE OR DELETE ON access_grants FOR EACH ROW EXECUTE FUNCTION access_grants_guard();

-- ---------------------------------------------------------------------------
-- Access requests: one request may name several scopes (the API object does). One pending request
-- per (requester, subject).
-- ---------------------------------------------------------------------------
CREATE TABLE access_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scopes            text[] NOT NULL CHECK (cardinality(scopes) BETWEEN 1 AND 10
                      AND scopes <@ ARRAY['summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact']::text[]),
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled', 'expired')),
  message           text CHECK (char_length(message) <= 200),
  created_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  decided_at        timestamptz,
  approved_scopes   text[],
  CHECK (requester_user_id <> subject_user_id),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX access_requests_pending_idx ON access_requests (requester_user_id, subject_user_id) WHERE status = 'pending';
CREATE INDEX access_requests_subject_idx ON access_requests (subject_user_id, created_at DESC);
CREATE INDEX access_requests_requester_idx ON access_requests (requester_user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Provider data requests (DATABASE_DESIGN §3.2 "Loại B"). Created only by seed/admin tooling: the
-- Hospital CRM that would create them is out of scope. provider_id has no FK until Phase 26.
-- ---------------------------------------------------------------------------
CREATE TABLE provider_data_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id     uuid NOT NULL,
  provider_name   text NOT NULL CHECK (char_length(provider_name) BETWEEN 1 AND 200),
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose_text    text NOT NULL CHECK (char_length(purpose_text) BETWEEN 1 AND 500),
  window_days     smallint NOT NULL CHECK (window_days BETWEEN 1 AND 365),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'partially_approved', 'declined', 'expired')),
  received_at     timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz,
  responded_at    timestamptz,
  responded_by    uuid REFERENCES users(id),
  CHECK ((status = 'pending') = (responded_at IS NULL) OR status = 'expired'),
  CHECK (responded_by IS NULL OR responded_by = subject_user_id)
);
CREATE INDEX provider_data_requests_subject_idx ON provider_data_requests (subject_user_id, received_at DESC);

CREATE TABLE provider_data_request_items (
  request_id    uuid NOT NULL REFERENCES provider_data_requests(id) ON DELETE CASCADE,
  item_code     text NOT NULL,
  label         text NOT NULL,
  scope         text NOT NULL CHECK (scope IN ('summary','vitals','insights','alerts','meds','appointments','records','sos','device','contact')),
  metric_filter text[],
  granted       boolean,
  PRIMARY KEY (request_id, item_code)
);

-- ---------------------------------------------------------------------------
-- State machines: a decided row never changes again; a removed relationship never returns.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION terminal_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' AND OLD.status <> 'active' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION '%: status % is final', TG_TABLE_NAME, OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'removed' THEN
    RAISE EXCEPTION '%: a removed row cannot change', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER care_relationships_state BEFORE UPDATE ON care_relationships FOR EACH ROW EXECUTE FUNCTION terminal_status_guard();
CREATE TRIGGER family_invitations_state BEFORE UPDATE ON family_invitations FOR EACH ROW EXECUTE FUNCTION terminal_status_guard();
CREATE TRIGGER access_requests_state BEFORE UPDATE ON access_requests FOR EACH ROW EXECUTE FUNCTION terminal_status_guard();
CREATE TRIGGER provider_data_requests_state BEFORE UPDATE ON provider_data_requests FOR EACH ROW EXECUTE FUNCTION terminal_status_guard();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, UPDATE ON care_relationships, family_invitations, access_grants, access_requests, provider_data_requests, provider_data_request_items TO puso_app;
  END IF;
END
$$;
