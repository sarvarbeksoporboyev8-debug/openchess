-- Broadcasts: relayed games. The owner pushes PGN updates per (round, board);
-- viewers poll. Upsert keyed by (broadcast_id, round, board_no).
CREATE TABLE IF NOT EXISTS broadcasts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  description TEXT,
  owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  owner_name  TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_broadcasts_created ON broadcasts(created_at);

CREATE TABLE IF NOT EXISTS broadcast_games (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  broadcast_id INTEGER NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
  round        INTEGER NOT NULL DEFAULT 1,
  board_no     INTEGER NOT NULL DEFAULT 1,
  white        TEXT NOT NULL DEFAULT '?',
  black        TEXT NOT NULL DEFAULT '?',
  result       TEXT NOT NULL DEFAULT '*',
  pgn          TEXT NOT NULL DEFAULT '',
  updated_at   INTEGER NOT NULL,
  UNIQUE (broadcast_id, round, board_no)
);
CREATE INDEX IF NOT EXISTS idx_bgames_b ON broadcast_games(broadcast_id, round, board_no);
