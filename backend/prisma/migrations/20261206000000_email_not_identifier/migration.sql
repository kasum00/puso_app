-- Phase 21 (security decision, BD-37): an unverified email is never proof of identity.
-- It is stored only as an unverified contact attribute, so it must not be unique: a unique index
-- lets one person "reserve" another person's address and lets an authenticated user probe which
-- addresses exist (409). Login and recovery use the verified phone number only.
-- Forward-only and backward compatible: dropping a constraint does not break the previous release.
ALTER TABLE users DROP CONSTRAINT users_email_key;
