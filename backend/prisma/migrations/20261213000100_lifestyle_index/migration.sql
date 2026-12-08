-- Phase 32: the entry list index is a plain index (matches the Prisma model); soft-deleted rows are filtered in the query.
DROP INDEX IF EXISTS lifestyle_entries_subject_idx;
CREATE INDEX lifestyle_entries_subject_idx ON lifestyle_entries (subject_user_id, pillar, local_date DESC, created_at DESC, id DESC);
