-- Phase 28: risk model registry + append-only risk assessments. NO model, NO seed, NO threshold exists in this migration:
-- with no `approved` model version the system answers `not_available`. (AI_INTEGRATION_ARCHITECTURE §4, DATABASE_DESIGN §3.14)

CREATE TABLE risk_model_versions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  version               text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  kind                  text NOT NULL CHECK (kind IN ('rules', 'ml')),
  validation_status     text NOT NULL DEFAULT 'development' CHECK (validation_status IN ('development', 'clinical_validation', 'approved', 'suspended', 'retired')),
  clinical_owner        text,
  model_card_ref        text,
  -- Completeness required before the model may be asked. Set by the clinical owner at approval; never a default in code.
  min_data_completeness numeric(3,2) CHECK (min_data_completeness > 0 AND min_data_completeness <= 1),
  -- {windowDays, features:[metric codes]}: which structured features (and over how many days) the model needs. Never free text.
  input_spec            jsonb CHECK (input_spec IS NULL OR jsonb_typeof(input_spec) = 'object'),
  approved_at           timestamptz,
  source                text NOT NULL CHECK (source IN ('puso_entered', 'synthetic_fixture')),
  created_at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT risk_model_versions_uq UNIQUE (code, version),
  CONSTRAINT risk_model_versions_approved_ck CHECK (
    validation_status NOT IN ('approved', 'suspended', 'retired')
    OR (clinical_owner IS NOT NULL AND model_card_ref IS NOT NULL AND min_data_completeness IS NOT NULL AND input_spec IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE OR REPLACE FUNCTION risk_model_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.validation_status <> 'development' THEN RAISE EXCEPTION 'a risk model version past development is never deleted' USING ERRCODE = '23514'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.validation_status IS DISTINCT FROM OLD.validation_status AND NOT (
       (OLD.validation_status = 'development' AND NEW.validation_status IN ('clinical_validation', 'retired'))
    OR (OLD.validation_status = 'clinical_validation' AND NEW.validation_status IN ('approved', 'development', 'retired'))
    OR (OLD.validation_status = 'approved' AND NEW.validation_status IN ('suspended', 'retired'))
    OR (OLD.validation_status = 'suspended' AND NEW.validation_status IN ('approved', 'retired'))) THEN
    RAISE EXCEPTION 'illegal risk model transition % -> %', OLD.validation_status, NEW.validation_status USING ERRCODE = '23514';
  END IF;
  -- Once approved, the identity and every approved parameter are frozen (also while suspended/retired): changing them means a NEW version.
  IF OLD.validation_status IN ('approved', 'suspended', 'retired') AND OLD.approved_at IS NOT NULL THEN
    IF NEW.code IS DISTINCT FROM OLD.code OR NEW.version IS DISTINCT FROM OLD.version OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.clinical_owner IS DISTINCT FROM OLD.clinical_owner
       OR NEW.model_card_ref IS DISTINCT FROM OLD.model_card_ref OR NEW.min_data_completeness IS DISTINCT FROM OLD.min_data_completeness
       OR NEW.input_spec IS DISTINCT FROM OLD.input_spec OR NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.source IS DISTINCT FROM OLD.source THEN
      RAISE EXCEPTION 'an approved risk model version is immutable; create a new version' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER risk_model_versions_guard BEFORE UPDATE OR DELETE ON risk_model_versions FOR EACH ROW EXECUTE FUNCTION risk_model_version_guard();

CREATE TABLE risk_assessments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id   uuid NOT NULL,
  model_version_id  uuid NOT NULL,
  status            text NOT NULL CHECK (status IN ('computed', 'insufficient_data', 'withheld_low_confidence', 'not_available')),
  category          text CHECK (category IN ('low', 'moderate', 'elevated')),   -- no numeric probability exists anywhere
  data_completeness numeric(3,2) NOT NULL CHECK (data_completeness >= 0 AND data_completeness <= 1),
  confidence        text CHECK (confidence IN ('low', 'medium', 'high')),
  factors           jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(factors) = 'array'),
  input_window      tstzrange NOT NULL,
  input_refs        jsonb NOT NULL,
  computed_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT risk_assessments_subject_fk FOREIGN KEY (subject_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT risk_assessments_model_fk FOREIGN KEY (model_version_id) REFERENCES risk_model_versions(id),
  CONSTRAINT risk_assessments_category_ck CHECK (status = 'computed' OR category IS NULL),
  CONSTRAINT risk_assessments_computed_ck CHECK (status <> 'computed' OR (category IS NOT NULL AND confidence IS NOT NULL))
);
CREATE INDEX risk_assessments_subject_idx ON risk_assessments (subject_user_id, computed_at DESC);

-- A result may only come from an APPROVED model, and a computed one only with the completeness that model's owner required.
CREATE OR REPLACE FUNCTION risk_assessment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m risk_model_versions%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'risk assessments are append-only' USING ERRCODE = '23514'; END IF;
  SELECT * INTO m FROM risk_model_versions WHERE id = NEW.model_version_id;
  IF NOT FOUND OR m.validation_status <> 'approved' THEN
    RAISE EXCEPTION 'a risk assessment needs an approved model version' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IN ('computed', 'withheld_low_confidence') AND NEW.data_completeness < m.min_data_completeness THEN
    RAISE EXCEPTION 'data completeness below the approved model minimum' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER risk_assessments_model BEFORE INSERT OR UPDATE OR DELETE ON risk_assessments FOR EACH ROW EXECUTE FUNCTION risk_assessment_guard();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'puso_app') THEN
    GRANT SELECT ON risk_model_versions TO puso_app;     -- registered and approved out of band (clinical process), never by the API
    GRANT SELECT, INSERT ON risk_assessments TO puso_app; -- append-only
  END IF;
END
$$;
