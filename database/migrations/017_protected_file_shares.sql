-- Optional scrypt-protected document share links (migration 017).
ALTER TABLE user_file_shares
  ADD COLUMN IF NOT EXISTS password_hash TEXT;
