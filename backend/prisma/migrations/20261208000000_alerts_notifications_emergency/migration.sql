-- Phase 24 — alerts, notifications, emergency (DATABASE_DESIGN §3.7–§3.9).
-- Forward-only. Nothing here seeds a clinical rule or a threshold: the approved-rule registry starts EMPTY and that is
-- a valid operating state (project decision, Phase 24). No external channel (SMS/push) and no emergency dispatch exist.

-- =========================================================================================== alert_rules
-- Versioned registry. Only a rule that is approved AND enabled can execute; rows are managed out of band by the
-- migrator/operator role (the application role can only read them). An approved rule can never be edited.
CREATE TABLE alert_rules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL,
  version          integer NOT NULL CHECK (version >= 1),
  kind             text NOT NULL CHECK (kind IN ('clinical', 'technical')),
  definition       jsonb NOT NULL,
  severity         text NOT NULL CHECK (severity IN ('monitor', 'attention', 'recommended_checkup', 'urgent', 'emergency')),
  approval_status  text NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'retired')),
  clinical_owner   text,
  evidence_ref     text,
  approved_wording jsonb,
  approved_at      timestamptz,
  retired_at       timestamptz,
  enabled          boolean NOT NULL DEFAULT false,
  cooldown         interval NOT NULL DEFAULT '24 hours' CHECK (cooldown >= interval '0'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version),
  CONSTRAINT alert_rules_clinical_owner_ck CHECK (kind <> 'clinical' OR approval_status <> 'approved' OR (clinical_owner IS NOT NULL AND evidence_ref IS NOT NULL)),
  CONSTRAINT alert_rules_wording_ck CHECK (approval_status <> 'approved' OR (approved_wording IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT alert_rules_retired_ck CHECK ((approval_status = 'retired') = (retired_at IS NOT NULL)),
  -- A rule that is not approved can never be enabled (draft, retired, unapproved = never runs).
  CONSTRAINT alert_rules_enabled_ck CHECK (NOT enabled OR approval_status = 'approved')
);

CREATE FUNCTION alert_rules_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.approval_status <> 'draft' THEN RAISE EXCEPTION 'alert rule % v% is % and cannot be deleted', OLD.code, OLD.version, OLD.approval_status USING ERRCODE = 'integrity_constraint_violation'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.approval_status = 'retired' THEN RAISE EXCEPTION 'a retired alert rule is final' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF OLD.approval_status = 'approved' THEN
    -- Content is frozen once approved: history must keep meaning what it meant. Only `enabled` may flip, and the rule may be retired.
    IF NEW.id <> OLD.id OR NEW.code <> OLD.code OR NEW.version <> OLD.version OR NEW.kind <> OLD.kind OR NEW.definition <> OLD.definition
       OR NEW.severity <> OLD.severity OR NEW.cooldown <> OLD.cooldown OR NEW.clinical_owner IS DISTINCT FROM OLD.clinical_owner
       OR NEW.evidence_ref IS DISTINCT FROM OLD.evidence_ref OR NEW.approved_wording IS DISTINCT FROM OLD.approved_wording OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'an approved alert rule is immutable; create a new version' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.approval_status NOT IN ('approved', 'retired') THEN RAISE EXCEPTION 'an approved rule can only be retired' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER alert_rules_guard_trg BEFORE UPDATE OR DELETE ON alert_rules FOR EACH ROW EXECUTE FUNCTION alert_rules_guard();

-- ========================================================================================== health_alerts
CREATE TABLE health_alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rule_id         uuid NOT NULL REFERENCES alert_rules (id),
  severity        text NOT NULL CHECK (severity IN ('monitor', 'attention', 'recommended_checkup', 'urgent', 'emergency')),
  state           text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'acknowledged', 'follow_up', 'resolved')),
  dedup_key       text NOT NULL,
  triggered_at    timestamptz NOT NULL DEFAULT now(),
  data_window     tstzrange NOT NULL,
  evidence        jsonb NOT NULL,
  resolved_at     timestamptz,
  CONSTRAINT health_alerts_resolved_ck CHECK ((state = 'resolved') = (resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX health_alerts_open_dedup_idx ON health_alerts (subject_user_id, rule_id, dedup_key) WHERE state <> 'resolved';
CREATE INDEX health_alerts_subject_idx ON health_alerts (subject_user_id, triggered_at DESC);

-- The facts of an alert never change after creation; only its state does (and only forward, see the service).
CREATE FUNCTION health_alerts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.subject_user_id <> OLD.subject_user_id OR NEW.rule_id <> OLD.rule_id OR NEW.severity <> OLD.severity
     OR NEW.dedup_key <> OLD.dedup_key OR NEW.triggered_at <> OLD.triggered_at OR NEW.data_window <> OLD.data_window OR NEW.evidence <> OLD.evidence THEN
    RAISE EXCEPTION 'alert facts are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.state = 'resolved' THEN RAISE EXCEPTION 'a resolved alert is final' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER health_alerts_guard_trg BEFORE UPDATE ON health_alerts FOR EACH ROW EXECUTE FUNCTION health_alerts_guard();

CREATE TABLE alert_recipients (
  alert_id    uuid NOT NULL REFERENCES health_alerts (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  read_at     timestamptz,
  notified_at timestamptz,
  PRIMARY KEY (alert_id, user_id)
);
CREATE INDEX alert_recipients_user_idx ON alert_recipients (user_id, alert_id);

CREATE TABLE alert_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id      uuid NOT NULL REFERENCES health_alerts (id) ON DELETE CASCADE,
  from_state    text,
  to_state      text NOT NULL,
  actor_user_id uuid REFERENCES users (id),
  note          text CHECK (char_length(note) <= 500),
  at            timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX alert_events_alert_idx ON alert_events (alert_id, id);

-- ========================================================================================= notifications
CREATE TABLE notifications (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  category          text NOT NULL CHECK (category IN ('alert', 'appointment', 'device', 'medication', 'family', 'program', 'system', 'emergency')),
  priority          text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'emergency')),
  template_code     text NOT NULL,
  params            jsonb NOT NULL DEFAULT '{}'::jsonb,
  about_subject_id  uuid REFERENCES users (id) ON DELETE CASCADE,
  about_scope       text,
  link_path         text CHECK (link_path ~ '^/[a-z0-9/_\-?=&]*$'),
  dedup_key         text,
  -- Idempotency of creation (worker retries, at-least-once outbox): one notification per (recipient, source event).
  source_key        text,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at           timestamptz,
  expires_at        timestamptz,
  CONSTRAINT notifications_source_uq UNIQUE (recipient_user_id, source_key)
);
CREATE INDEX notifications_inbox_idx ON notifications (recipient_user_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX notifications_dedup_idx ON notifications (recipient_user_id, dedup_key) WHERE dedup_key IS NOT NULL AND read_at IS NULL;
CREATE INDEX notifications_unread_idx ON notifications (recipient_user_id) WHERE read_at IS NULL;

CREATE TABLE notification_deliveries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  channel         text NOT NULL CHECK (channel IN ('in_app', 'push', 'sms', 'email')),
  -- queued: waiting for an attempt · sent: handed to the channel (in_app: persisted in the inbox) · failed ·
  -- suppressed: not attempted by the recipient's own preference · not_supported: the channel has no adapter (truthful, final).
  status          text NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'suppressed', 'not_supported')),
  attempts        smallint NOT NULL DEFAULT 0,
  provider_ref    text,
  last_error_code text,
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (notification_id, channel)
);
CREATE INDEX notification_deliveries_status_idx ON notification_deliveries (status, updated_at) WHERE status IN ('queued', 'failed');

CREATE TABLE notification_preferences (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  quiet_from time,
  quiet_to   time,
  channels   jsonb NOT NULL DEFAULT '{"inApp": true, "push": false, "sms": false}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================================= emergency
CREATE TABLE emergency_events (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  trigger_source       text NOT NULL CHECK (trigger_source IN ('app_hold', 'app_confirm', 'watch', 'phone')),
  state                text NOT NULL CHECK (state IN ('countdown', 'active', 'cancelled', 'resolved')),
  dispatch_status      text NOT NULL DEFAULT 'not_supported' CHECK (dispatch_status IN ('not_supported', 'requested', 'accepted', 'dispatched', 'failed')),
  started_at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  countdown_ends_at    timestamptz,
  activated_at         timestamptz,
  cancelled_at         timestamptz,
  resolved_at          timestamptz,
  resolution_outcome   text CHECK (resolution_outcome IN ('safe', 'helped', 'hospital', 'other')),
  resolution_note      text CHECK (char_length(resolution_note) <= 300),
  location_lat         numeric(9, 6) CHECK (location_lat BETWEEN -90 AND 90),
  location_lng         numeric(9, 6) CHECK (location_lng BETWEEN -180 AND 180),
  location_accuracy_m  integer CHECK (location_accuracy_m IS NULL OR location_accuracy_m >= 0),
  location_captured_at timestamptz,
  CONSTRAINT emergency_events_location_ck CHECK ((location_lat IS NULL) = (location_lng IS NULL) AND (location_lat IS NULL) = (location_captured_at IS NULL)),
  CONSTRAINT emergency_events_state_ck CHECK (
    (state = 'countdown' AND activated_at IS NULL AND cancelled_at IS NULL AND resolved_at IS NULL)
    OR (state = 'active' AND activated_at IS NOT NULL AND cancelled_at IS NULL AND resolved_at IS NULL)
    OR (state = 'cancelled' AND cancelled_at IS NOT NULL AND resolved_at IS NULL)
    OR (state = 'resolved' AND resolved_at IS NOT NULL AND activated_at IS NOT NULL AND cancelled_at IS NULL))
);
-- At most ONE open event per person: the database is what makes concurrent activation safe.
CREATE UNIQUE INDEX emergency_events_open_idx ON emergency_events (subject_user_id) WHERE state IN ('countdown', 'active');
CREATE INDEX emergency_events_subject_idx ON emergency_events (subject_user_id, started_at DESC);

CREATE TABLE emergency_timeline_entries (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id       uuid NOT NULL REFERENCES emergency_events (id) ON DELETE CASCADE,
  at             timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind           text NOT NULL CHECK (kind IN ('created', 'activated', 'cancelled', 'location_captured', 'contact_notified', 'contact_notify_failed', 'contact_acknowledged', 'dispatch_not_supported', 'resolved')),
  actor_user_id  uuid REFERENCES users (id),
  target_user_id uuid REFERENCES users (id),
  detail         text CHECK (char_length(detail) <= 100)
);
CREATE INDEX emergency_timeline_event_idx ON emergency_timeline_entries (event_id, id);

-- Who was told, frozen when the event is activated. A recipient is either a holder of an active `sos` grant or a
-- registered emergency contact; being one never opens any other data (the PEP re-checks the grant on every read).
CREATE TABLE emergency_recipients (
  event_id        uuid NOT NULL REFERENCES emergency_events (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  source          text NOT NULL CHECK (source IN ('grant', 'contact')),
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  acknowledged_at timestamptz,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX emergency_recipients_user_idx ON emergency_recipients (user_id);

CREATE TABLE emergency_contacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  contact_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  phone_e164      text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  relation_label  text NOT NULL DEFAULT '' CHECK (char_length(relation_label) <= 30),
  priority        smallint NOT NULL CHECK (priority BETWEEN 1 AND 5),
  CONSTRAINT emergency_contacts_priority_uq UNIQUE (user_id, priority),
  CONSTRAINT emergency_contacts_not_self_ck CHECK (contact_user_id IS NULL OR contact_user_id <> user_id)
);
CREATE INDEX emergency_contacts_linked_idx ON emergency_contacts (contact_user_id) WHERE contact_user_id IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    -- Rules are read-only for the application: nothing in the API can create, approve or edit a rule.
    GRANT SELECT ON alert_rules TO puso_app;
    GRANT SELECT, INSERT, UPDATE ON health_alerts, alert_recipients TO puso_app;
    GRANT SELECT, INSERT ON alert_events TO puso_app;                       -- append-only history
    GRANT SELECT, INSERT, UPDATE, DELETE ON notifications TO puso_app;      -- DELETE = the 180-day purge
    GRANT SELECT, INSERT, UPDATE, DELETE ON notification_deliveries TO puso_app;
    GRANT SELECT, INSERT, UPDATE ON notification_preferences TO puso_app;
    GRANT SELECT, INSERT, UPDATE ON emergency_events TO puso_app;
    GRANT SELECT, INSERT ON emergency_timeline_entries TO puso_app;        -- append-only timeline
    GRANT SELECT, INSERT, UPDATE ON emergency_recipients TO puso_app;
    GRANT SELECT, INSERT, DELETE ON emergency_contacts TO puso_app;
    GRANT USAGE, SELECT ON SEQUENCE alert_events_id_seq, notification_deliveries_id_seq, emergency_timeline_entries_id_seq TO puso_app;
  END IF;
END
$$;
