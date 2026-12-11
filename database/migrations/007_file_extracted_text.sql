-- HIRA AI extracted document text (migration 007).
ALTER TABLE user_files
  ADD COLUMN IF NOT EXISTS extraction_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (extraction_status IN ('pending','completed','failed')),
  ADD COLUMN IF NOT EXISTS extracted_text TEXT,
  ADD COLUMN IF NOT EXISTS extracted_chars INTEGER NOT NULL DEFAULT 0
    CHECK (extracted_chars BETWEEN 0 AND 200000),
  ADD COLUMN IF NOT EXISTS extracted_at TIMESTAMPTZ;
ALTER TABLE user_files
  DROP CONSTRAINT IF EXISTS user_files_extraction_state_check;
ALTER TABLE user_files
  ADD CONSTRAINT user_files_extraction_state_check
  CHECK (
    (extraction_status = 'completed' AND extracted_text IS NOT NULL
      AND extracted_chars = char_length(extracted_text) AND extracted_at IS NOT NULL)
    OR (extraction_status IN ('pending','failed') AND extracted_text IS NULL
      AND extracted_chars = 0 AND extracted_at IS NULL)
  );
