-- User-controlled pinned versions for the private document timeline (migration 014).
ALTER TABLE user_file_versions
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS user_file_versions_pinned_idx
  ON user_file_versions(user_id,file_id,version_number DESC)
  WHERE is_pinned=TRUE;
