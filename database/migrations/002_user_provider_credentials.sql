-- Encrypted per-user provider credentials. Never store plaintext API keys.
CREATE TABLE IF NOT EXISTS user_provider_credentials (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (provider_id ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  encrypted_secret TEXT NOT NULL,
  nonce TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  key_version SMALLINT NOT NULL DEFAULT 1 CHECK (key_version = 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_provider_credentials_user_provider_unique UNIQUE (user_id, provider_id)
);
CREATE INDEX IF NOT EXISTS user_provider_credentials_user_idx
  ON user_provider_credentials(user_id);
CREATE TRIGGER user_provider_credentials_touch_updated_at
  BEFORE UPDATE ON user_provider_credentials
  FOR EACH ROW EXECUTE FUNCTION hira_ai_touch_updated_at();
