-- Registry of in-progress live games, written by the GameRoom DO on start and
-- removed on finish. Powers the Watch page's "live now" list.
CREATE TABLE IF NOT EXISTS games_live (
  id          TEXT PRIMARY KEY,
  white       TEXT NOT NULL,
  black       TEXT NOT NULL,
  tc          TEXT NOT NULL,
  started_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_live_started ON games_live(started_at);
