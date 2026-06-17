-- Performance + integrity indexes.
-- Leaderboard: serve `WHERE category=? ORDER BY rating DESC LIMIT n` as an index
-- range scan instead of a full-category scan + in-memory sort.
CREATE INDEX IF NOT EXISTS idx_ratings_lb ON ratings(category, rating DESC);

-- Admin error view filters by kind; keep that read O(log n) as the table grows.
CREATE INDEX IF NOT EXISTS idx_errlog_kind_ts ON error_log(kind, ts);

-- Case-insensitive uniqueness for usernames/emails: blocks impersonation by case
-- variant (e.g. registering "Magnus" when "magnus" exists) and makes login/lookup
-- case-insensitive. (Verified no existing case-duplicates before adding.)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON users(username COLLATE NOCASE);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(email COLLATE NOCASE);
