ALTER TABLE account_recovery ADD COLUMN reset_token_hash text;
ALTER TABLE account_recovery ADD COLUMN reset_expires_at timestamptz;
ALTER TABLE account_recovery ADD COLUMN reset_used_at timestamptz;
