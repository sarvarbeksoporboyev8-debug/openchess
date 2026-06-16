-- OpenChess core schema (Phase 2): accounts, sessions, ratings, games, puzzles.
-- Live/social tables (tournaments, studies, broadcasts, follows, forum) land in later phases.

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL UNIQUE,
  pw_hash     TEXT NOT NULL,            -- pbkdf2 hash (hex)
  pw_salt     TEXT NOT NULL,            -- per-user salt (hex)
  country     TEXT,
  title       TEXT,                     -- GM/IM/... (optional)
  avatar_key  TEXT,                     -- R2 object key
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,         -- random hex
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- one row per (user, time-control category). Glicko-2 fields.
CREATE TABLE IF NOT EXISTS ratings (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category  TEXT NOT NULL,              -- bullet|blitz|rapid|classical|puzzle
  rating    REAL NOT NULL DEFAULT 1500,
  rd        REAL NOT NULL DEFAULT 350,  -- rating deviation
  vol       REAL NOT NULL DEFAULT 0.06, -- volatility
  games     INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, category)
);

CREATE TABLE IF NOT EXISTS games (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  white_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  black_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  white_name  TEXT NOT NULL,
  black_name  TEXT NOT NULL,
  result      TEXT NOT NULL,            -- '1-0' | '0-1' | '1/2-1/2'
  termination TEXT,                     -- checkmate|resign|time|draw|...
  category    TEXT,                     -- time-control category
  time_control TEXT,                    -- e.g. '5+3'
  rated       INTEGER NOT NULL DEFAULT 0,
  pgn         TEXT,
  fen_final   TEXT,
  ply         INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_white ON games(white_id);
CREATE INDEX IF NOT EXISTS idx_games_black ON games(black_id);
CREATE INDEX IF NOT EXISTS idx_games_created ON games(created_at);

CREATE TABLE IF NOT EXISTS puzzles (
  id          TEXT PRIMARY KEY,         -- external/import id or slug
  fen         TEXT NOT NULL,
  moves       TEXT NOT NULL,            -- solution, space-separated UCI (from+to[+promo])
  rating      INTEGER NOT NULL DEFAULT 1500,
  themes      TEXT,                     -- space-separated
  popularity  INTEGER NOT NULL DEFAULT 0,
  plays       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_puzzles_rating ON puzzles(rating);

CREATE TABLE IF NOT EXISTS puzzle_attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id   TEXT NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
  solved      INTEGER NOT NULL,
  ms          INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON puzzle_attempts(user_id);
