-- Permit versioned encryption keys for safe provider credential rotation.
ALTER TABLE user_provider_credentials
  DROP CONSTRAINT IF EXISTS user_provider_credentials_key_version_check;

ALTER TABLE user_provider_credentials
  ADD CONSTRAINT user_provider_credentials_key_version_check
  CHECK (key_version > 0);
