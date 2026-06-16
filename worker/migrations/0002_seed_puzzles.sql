-- Seed a starter puzzle set (the same mate puzzles the client bundles), so the
-- /api/puzzles endpoint returns real rows before a bulk import is wired up.
INSERT OR IGNORE INTO puzzles (id, fen, moves, rating, themes, popularity) VALUES
  ('oc-0001', '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1', 'e1e8', 760, 'backRankMate mateIn1', 90),
  ('oc-0002', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1', 'h5f7', 540, 'mateIn1 scholarMate', 88),
  ('oc-0003', '7k/8/6K1/6Q1/8/8/8/8 w - - 0 1', 'g5g7', 690, 'queenMate mateIn1', 70),
  ('oc-0004', '6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1', 'h6f7', 1290, 'smotheredMate mateIn1', 95),
  ('oc-0005', '7k/6pp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', 710, 'backRankMate mateIn1', 72),
  ('oc-0006', '2r3k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1', 'c1c8', 880, 'backRankMate mateIn1', 68),
  ('oc-0007', '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8', 830, 'backRankMate mateIn1', 66);
