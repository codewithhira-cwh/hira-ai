-- HIRA AI searchable private file index (migration 011).
-- Search covers display filenames and extracted document text without exposing cross-account rows.
ALTER TABLE user_files
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(original_name, '') || ' ' || coalesce(extracted_text, ''))
  ) STORED;
CREATE INDEX IF NOT EXISTS user_files_search_vector_idx
  ON user_files USING GIN(search_vector);
CREATE INDEX IF NOT EXISTS user_files_owner_created_id_idx
  ON user_files(user_id, created_at DESC, id DESC);
