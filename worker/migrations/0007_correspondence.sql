-- Correspondence: async turn-based games (days per move). One seat may be open
-- until an opponent accepts. Moves validated server-side and stored as JSON.
CREATE TABLE IF NOT EXISTS corr_games (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  white_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  white_name    TEXT,
  black_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  black_name    TEXT,
  creator_id    INTEGER NOT NULL,
  fen           TEXT NOT NULL,
  moves         TEXT NOT NULL DEFAULT '[]',   -- JSON [{from,to,promo}]
  turn          TEXT NOT NULL DEFAULT 'w',
  status        TEXT NOT NULL DEFAULT 'open',  -- open | active | finished
  result        TEXT,
  termination   TEXT,
  days_per_move INTEGER NOT NULL DEFAULT 3,
  rated         INTEGER NOT NULL DEFAULT 0,
  last_move_at  INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_corr_white ON corr_games(white_id);
CREATE INDEX IF NOT EXISTS idx_corr_black ON corr_games(black_id);
CREATE INDEX IF NOT EXISTS idx_corr_status ON corr_games(status, created_at);
