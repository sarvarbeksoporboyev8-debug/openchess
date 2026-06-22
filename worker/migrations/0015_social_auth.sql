-- Social sign-in (Google + Apple): link a user row to a provider identity.
-- Social users have no password (pw_hash/pw_salt written as '' — NOT NULL cols).
ALTER TABLE users ADD COLUMN oauth_provider TEXT;
ALTER TABLE users ADD COLUMN oauth_subject TEXT;
-- one account per (provider, subject); partial index so password users (NULL) don't collide
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_oauth ON users(oauth_provider, oauth_subject) WHERE oauth_provider IS NOT NULL;
