-- Phase 27 — AI assistant conversations (90-day retention) and versioned insight templates. Forward-only.
-- Nothing here seeds a template, a threshold or a message: the REAL insight registry starts EMPTY (=> insights answer `not_available`).
-- No LLM provider exists in this schema: `generator_kind` records honestly what produced each assistant message.

CREATE TABLE ai_conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- whose data may be used as context (the owner themself, or somebody who shares `vitals` + `insights` with them)
  subject_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at       timestamptz NOT NULL,
  CONSTRAINT ai_conversations_expiry_ck CHECK (expires_at > created_at AND expires_at <= created_at + interval '90 days')
);
CREATE INDEX ai_conversations_owner_idx ON ai_conversations (owner_user_id, created_at DESC);
CREATE INDEX ai_conversations_expiry_idx ON ai_conversations (expires_at);

CREATE TABLE ai_messages (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id   uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role              text NOT NULL CHECK (role IN ('user', 'assistant')),
  body              text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  safety_flag       text CHECK (safety_flag IS NULL OR safety_flag IN ('none', 'refused', 'emergency_redirect', 'redacted')),
  -- Provenance of the data the answer was based on ("metric@measuredAt (source)"); never names, phones or addresses.
  sources           text[] NOT NULL DEFAULT '{}',
  -- What wrote an assistant message: a fixed safety text, a real LLM, or the deterministic TEST adapter (never in staging/production).
  generator_kind    text CHECK (generator_kind IS NULL OR generator_kind IN ('static_safety', 'llm', 'test_adapter')),
  generator_version text,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ai_messages_role_ck CHECK ((role = 'user' AND generator_kind IS NULL AND safety_flag IS NULL) OR (role = 'assistant' AND generator_kind IS NOT NULL AND safety_flag IS NOT NULL))
);
CREATE INDEX ai_messages_conversation_idx ON ai_messages (conversation_id, created_at, id);

-- Versioned insight templates. The threshold is a PARAMETER approved by a clinical owner; no threshold exists in code or in this migration.
CREATE TABLE insight_templates (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  version        integer NOT NULL CHECK (version >= 1),
  -- {metric, variant?, windowDays, minDays, deltaThreshold}: average over the window above the subject's OWN baseline by at least deltaThreshold
  rule           jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  -- Text with {{metric}} {{average}} {{baseline}} {{delta}} {{unit}} {{days}} placeholders; the only text an insight can show.
  text_template  text NOT NULL CHECK (char_length(text_template) BETWEEN 1 AND 600),
  content_status text NOT NULL DEFAULT 'draft' CHECK (content_status IN ('draft', 'medical_review', 'approved', 'retired')),
  clinical_owner text,
  approved_at    timestamptz,
  source         text NOT NULL CHECK (source IN ('puso_entered', 'synthetic_fixture')),
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT insight_templates_uq UNIQUE (code, version),
  CONSTRAINT insight_templates_approved_ck CHECK (content_status NOT IN ('approved', 'retired') OR (clinical_owner IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE OR REPLACE FUNCTION insight_template_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.content_status IN ('approved', 'retired') THEN
    IF NEW.rule IS DISTINCT FROM OLD.rule OR NEW.text_template IS DISTINCT FROM OLD.text_template OR NEW.code IS DISTINCT FROM OLD.code OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.clinical_owner IS DISTINCT FROM OLD.clinical_owner OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'approved insight template content is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW.content_status IS DISTINCT FROM OLD.content_status AND NOT (OLD.content_status = 'approved' AND NEW.content_status = 'retired') THEN
      RAISE EXCEPTION 'an approved insight template can only be retired' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER insight_templates_content BEFORE UPDATE ON insight_templates FOR EACH ROW EXECUTE FUNCTION insight_template_guard();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT, INSERT, DELETE ON ai_conversations, ai_messages TO puso_app;  -- the owner deletes a conversation; expired ones are purged
    GRANT SELECT ON insight_templates TO puso_app;                               -- approved out of band, never by the API
  END IF;
END
$$;
