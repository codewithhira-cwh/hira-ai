-- User-editable labels and notes for private document versions (migration 013).
ALTER TABLE user_file_versions
  ADD COLUMN IF NOT EXISTS label VARCHAR(80),
  ADD COLUMN IF NOT EXISTS notes VARCHAR(1000);
ALTER TABLE user_file_versions
  DROP CONSTRAINT IF EXISTS user_file_versions_label_check,
  ADD CONSTRAINT user_file_versions_label_check
    CHECK (label IS NULL OR char_length(btrim(label)) BETWEEN 1 AND 80),
  DROP CONSTRAINT IF EXISTS user_file_versions_notes_check,
  ADD CONSTRAINT user_file_versions_notes_check
    CHECK (notes IS NULL OR char_length(notes) <= 1000);
