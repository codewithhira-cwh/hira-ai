-- HIRA AI private user file metadata (migration 006).
CREATE TABLE IF NOT EXISTS user_files (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name VARCHAR(180) NOT NULL,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain')),
  file_size BIGINT NOT NULL CHECK (file_size BETWEEN 1 AND 10485760),
  sha256 CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_files_owner_created_idx ON user_files(user_id, created_at DESC);
