-- Explicitly opt-in, user-authored memory. No automatic or hidden memory capture.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS memory_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS user_memories (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'preference', 'project')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_memories_owner_active_idx
  ON user_memories(user_id, active, updated_at DESC);

DROP TRIGGER IF EXISTS user_memories_touch_updated_at ON user_memories;
CREATE TRIGGER user_memories_touch_updated_at
  BEFORE UPDATE ON user_memories
  FOR EACH ROW EXECUTE FUNCTION hira_ai_touch_updated_at();
