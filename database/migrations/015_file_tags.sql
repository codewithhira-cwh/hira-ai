-- Account-owned tags for knowledge-base documents (migration 015).
ALTER TABLE user_files
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE user_files
  DROP CONSTRAINT IF EXISTS user_files_tags_check,
  ADD CONSTRAINT user_files_tags_check CHECK (
    cardinality(tags)<=30 AND
    array_position(tags,NULL) IS NULL AND
    NOT EXISTS (SELECT 1 FROM unnest(tags) tag WHERE char_length(btrim(tag)) NOT BETWEEN 1 AND 32)
  );
CREATE INDEX IF NOT EXISTS user_files_tags_gin_idx ON user_files USING GIN(tags);
