-- Give project memories an explicit project boundary.
ALTER TABLE user_memories
  ADD COLUMN IF NOT EXISTS project_name VARCHAR(80);

UPDATE user_memories
SET project_name = 'General project'
WHERE category = 'project' AND project_name IS NULL;

ALTER TABLE user_memories
  DROP CONSTRAINT IF EXISTS user_memories_project_scope_check;

ALTER TABLE user_memories
  ADD CONSTRAINT user_memories_project_scope_check
  CHECK (
    (category = 'project' AND project_name IS NOT NULL
      AND char_length(trim(project_name)) BETWEEN 1 AND 80)
    OR
    (category <> 'project' AND project_name IS NULL)
  );

CREATE INDEX IF NOT EXISTS user_memories_project_scope_idx
  ON user_memories(user_id, project_name, active, updated_at DESC)
  WHERE category = 'project';
