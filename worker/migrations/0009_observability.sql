-- Self-hosted observability: an error log on your own D1 (no third-party SaaS).
-- Server errors + client JS errors land here; an admin can read them.
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS error_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ts        INTEGER NOT NULL,
  kind      TEXT NOT NULL,            -- 'server' | 'client'
  message   TEXT NOT NULL,
  stack     TEXT,
  path      TEXT,
  method    TEXT,
  ua        TEXT,
  user_id   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_errlog_ts ON error_log(ts);
