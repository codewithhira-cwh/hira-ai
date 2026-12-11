-- HIRA AI private file version history and account-scoped duplicate detection (migration 012).
CREATE TABLE IF NOT EXISTS user_file_versions (
  id UUID PRIMARY KEY,
  file_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  original_name VARCHAR(180) NOT NULL,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain')),
  file_size BIGINT NOT NULL CHECK (file_size BETWEEN 1 AND 10485760),
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  extraction_status TEXT NOT NULL DEFAULT 'pending' CHECK (extraction_status IN ('pending','completed','failed')),
  extracted_text TEXT,
  extracted_chars INTEGER NOT NULL DEFAULT 0 CHECK (extracted_chars BETWEEN 0 AND 200000),
  extracted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_file_versions_file_owner_fk
    FOREIGN KEY (file_id,user_id) REFERENCES user_files(id,user_id) ON DELETE CASCADE,
  CONSTRAINT user_file_versions_number_unique UNIQUE (file_id,version_number),
  CONSTRAINT user_file_versions_extraction_check CHECK (
    (extraction_status='completed' AND extracted_text IS NOT NULL
      AND extracted_chars=char_length(extracted_text) AND extracted_at IS NOT NULL)
    OR (extraction_status IN ('pending','failed') AND extracted_text IS NULL
      AND extracted_chars=0 AND extracted_at IS NULL)
  )
);
INSERT INTO user_file_versions(
  id,file_id,user_id,version_number,original_name,storage_key,mime_type,file_size,sha256,
  extraction_status,extracted_text,extracted_chars,extracted_at,created_at
)
SELECT
  (substr(generated.hash,1,12)||'4'||substr(generated.hash,14,3)||'8'||substr(generated.hash,18,15))::uuid,
  f.id,f.user_id,1,f.original_name,f.storage_key,f.mime_type,f.file_size,f.sha256,
  f.extraction_status,f.extracted_text,f.extracted_chars,f.extracted_at,f.created_at
FROM user_files f
CROSS JOIN LATERAL (SELECT md5(random()::text || clock_timestamp()::text || f.id::text) AS hash) generated
ON CONFLICT(file_id,version_number) DO NOTHING;
CREATE INDEX IF NOT EXISTS user_file_versions_owner_hash_idx
  ON user_file_versions(user_id,sha256);
CREATE INDEX IF NOT EXISTS user_file_versions_file_version_idx
  ON user_file_versions(file_id,version_number DESC);
