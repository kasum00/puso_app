-- Phase 20: distinguish "never answered" from "answered: nothing known" for medical history.
-- An empty list alone is ambiguous; this column records the explicit declaration (NULL = not provided).
-- Separate migration because 20261205000000_identity_consent was already applied to development databases.
ALTER TABLE health_profiles
  ADD COLUMN medical_history_status text CHECK (medical_history_status IN ('none_known', 'provided'));
