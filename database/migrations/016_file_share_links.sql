-- Revocable, expiring, read-only share links for extracted document text (migration 016).
CREATE TABLE IF NOT EXISTS user_file_shares (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  file_id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_file_shares_owner_fk
    FOREIGN KEY (file_id,user_id) REFERENCES user_files(id,user_id) ON DELETE CASCADE,
  CONSTRAINT user_file_shares_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS user_file_shares_owner_file_idx
  ON user_file_shares(user_id,file_id,created_at DESC);
CREATE INDEX IF NOT EXISTS user_file_shares_expiry_idx
  ON user_file_shares(expires_at) WHERE revoked_at IS NULL;
