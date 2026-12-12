-- Count successful public document-share deliveries without collecting visitor identity.
ALTER TABLE user_file_shares
  ADD COLUMN IF NOT EXISTS view_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_accessed_at TIMESTAMPTZ;

ALTER TABLE user_file_shares
  ADD CONSTRAINT user_file_shares_view_count_check CHECK (view_count >= 0);

CREATE INDEX IF NOT EXISTS user_file_shares_last_accessed_idx
  ON user_file_shares(user_id, file_id, last_accessed_at DESC);
