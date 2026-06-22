-- Real study discussion threads (replaces the hardcoded STUDY_COMMENTS demo).
CREATE TABLE IF NOT EXISTS study_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  study_id    INTEGER NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_comments ON study_comments(study_id, created_at);
