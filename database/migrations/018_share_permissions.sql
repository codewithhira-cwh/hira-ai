-- Granular access scope for document share links (migration 018).
ALTER TABLE user_file_shares
  ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'text_view',
  ADD COLUMN IF NOT EXISTS show_filename BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE user_file_shares
  DROP CONSTRAINT IF EXISTS user_file_shares_access_level_check;
ALTER TABLE user_file_shares
  ADD CONSTRAINT user_file_shares_access_level_check
  CHECK (access_level IN ('text_view', 'metadata_only'));
