-- Tournaments (arena format) + per-player standings.
CREATE TABLE IF NOT EXISTS tournaments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  creator_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  creator_name TEXT NOT NULL,
  tc           TEXT NOT NULL DEFAULT '3+2',
  variant      TEXT NOT NULL DEFAULT 'standard',
  rated        INTEGER NOT NULL DEFAULT 1,
  starts_at    INTEGER NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 60,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tourn_start ON tournaments(starts_at);

CREATE TABLE IF NOT EXISTS tournament_players (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  score         INTEGER NOT NULL DEFAULT 0,
  games         INTEGER NOT NULL DEFAULT 0,
  streak        INTEGER NOT NULL DEFAULT 0,
  joined_at     INTEGER NOT NULL,
  PRIMARY KEY (tournament_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tp_score ON tournament_players(tournament_id, score);
