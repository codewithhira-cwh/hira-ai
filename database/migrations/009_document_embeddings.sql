-- HIRA AI optional local semantic embeddings (migration 009).
ALTER TABLE user_file_chunks
  ADD COLUMN embedding JSONB,
  ADD COLUMN embedding_model VARCHAR(120),
  ADD CONSTRAINT user_file_chunks_embedding_array_check
    CHECK (embedding IS NULL OR jsonb_typeof(embedding) = 'array');
