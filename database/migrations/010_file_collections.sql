-- HIRA AI user-owned knowledge-base collections (migration 010).
CREATE TABLE IF NOT EXISTS user_file_collections (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_file_collections_name_unique UNIQUE (user_id, name),
  CONSTRAINT user_file_collections_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT user_file_collections_name_check CHECK (char_length(trim(name)) BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS user_file_collections_owner_idx
  ON user_file_collections(user_id, created_at DESC);
DROP TRIGGER IF EXISTS user_file_collections_touch_updated_at ON user_file_collections;
CREATE TRIGGER user_file_collections_touch_updated_at
  BEFORE UPDATE ON user_file_collections
  FOR EACH ROW EXECUTE FUNCTION hira_ai_touch_updated_at();
ALTER TABLE user_files ADD COLUMN IF NOT EXISTS collection_id UUID;
ALTER TABLE user_files
  ADD CONSTRAINT user_files_collection_owner_fk
  FOREIGN KEY (collection_id, user_id)
  REFERENCES user_file_collections(id, user_id) ON DELETE SET NULL (collection_id);
CREATE INDEX IF NOT EXISTS user_files_owner_collection_idx
  ON user_files(user_id, collection_id, created_at DESC);
