-- Community: forum threads/posts + follows.
CREATE TABLE IF NOT EXISTS forum_threads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  category    TEXT NOT NULL,            -- general | openings | endgames | offtopic | ...
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  replies     INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_threads_cat ON forum_threads(category, last_at);

CREATE TABLE IF NOT EXISTS forum_posts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id   INTEGER NOT NULL REFERENCES forum_threads(id) ON DELETE CASCADE,
  author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_thread ON forum_posts(thread_id, created_at);

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id);
