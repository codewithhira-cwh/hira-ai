-- HIRA AI document chunks (migration 008).
-- Composite ownership FK prevents a chunk from being linked to another account's file.
ALTER TABLE user_files
  ADD CONSTRAINT user_files_id_user_unique UNIQUE (id, user_id);

CREATE TABLE IF NOT EXISTS user_file_chunks (
  id UUID PRIMARY KEY,
  file_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 199),
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  char_count INTEGER NOT NULL CHECK (char_count BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_file_chunks_file_owner_fk
    FOREIGN KEY (file_id, user_id)
    REFERENCES user_files(id, user_id) ON DELETE CASCADE,
  CONSTRAINT user_file_chunks_file_index_unique UNIQUE (file_id, chunk_index),
  CONSTRAINT user_file_chunks_char_count_check CHECK (char_count = char_length(content))
);
CREATE INDEX IF NOT EXISTS user_file_chunks_owner_file_idx
  ON user_file_chunks(user_id, file_id, chunk_index);
