-- Indexes for the new scheduled-maintenance + per-account queries.
-- Per-account open-challenge cap (COUNT WHERE creator_id=? AND status='open').
CREATE INDEX IF NOT EXISTS idx_corr_creator_status ON corr_games(creator_id, status);
-- Cron correspondence-timeout sweep (WHERE status='active' ... last_move_at).
CREATE INDEX IF NOT EXISTS idx_corr_status_lastmove ON corr_games(status, last_move_at);
-- Cron RD-inflation sweep (WHERE games>0 AND rd<350 AND updated_at < ? ORDER BY updated_at).
CREATE INDEX IF NOT EXISTS idx_ratings_inflate ON ratings(updated_at);
