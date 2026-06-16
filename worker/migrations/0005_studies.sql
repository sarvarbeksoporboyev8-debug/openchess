-- Studies: shareable analysis (a study = ordered chapters, each a start FEN + PGN line).
CREATE TABLE IF NOT EXISTS studies (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  owner_name  TEXT NOT NULL,
  title       TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'general',  -- opening | endgame | tactics | general
  visibility  TEXT NOT NULL DEFAULT 'public',   -- public | unlisted | private
  likes       INTEGER NOT NULL DEFAULT 0,
  chapters    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studies_pub ON studies(visibility, updated_at);
CREATE INDEX IF NOT EXISTS idx_studies_owner ON studies(owner_id);

CREATE TABLE IF NOT EXISTS study_chapters (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  study_id    INTEGER NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  start_fen   TEXT NOT NULL,
  pgn         TEXT NOT NULL DEFAULT '',
  idx         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_chapters_study ON study_chapters(study_id, idx);

CREATE TABLE IF NOT EXISTS study_likes (
  study_id    INTEGER NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (study_id, user_id)
);
