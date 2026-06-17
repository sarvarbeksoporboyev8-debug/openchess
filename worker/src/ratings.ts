// Shared Glicko-2 application — used ONLY server-side (the authoritative GameRoom),
// never from a client-posted result. Keeps rating updates trustworthy.
import { updateGlicko, type Glicko } from "./glicko";

export const CATEGORIES = ["bullet", "blitz", "rapid", "classical", "puzzle"];

/** time-control string ("5+3") -> rating category by estimated game length */
export function tcCategory(tc: string): string {
  const m = /^(\d+)\+(\d+)$/.exec(tc || "5+3");
  const min = m ? +m[1] : 5;
  const inc = m ? +m[2] : 0;
  const est = min * 60 + inc * 40; // Lichess-style estimate (seconds)
  if (est < 180) return "bullet";
  if (est < 480) return "blitz";
  if (est < 1500) return "rapid";
  return "classical";
}

export async function getRating(db: D1Database, userId: number, category: string): Promise<Glicko> {
  const r = await readRating(db, userId, category);
  return r.g;
}

async function readRating(db: D1Database, userId: number, category: string): Promise<{ g: Glicko; updatedAt: number | null }> {
  const r = await db.prepare("SELECT rating, rd, vol, updated_at FROM ratings WHERE user_id = ? AND category = ?").bind(userId, category).first<{ rating: number; rd: number; vol: number; updated_at: number }>();
  return r ? { g: { rating: r.rating, rd: r.rd, vol: r.vol }, updatedAt: r.updated_at } : { g: { rating: 1500, rd: 350, vol: 0.06 }, updatedAt: null };
}

/**
 * Apply a single rated game result to both players. Returns rounded deltas.
 *
 * A player can be in two rated games at once (live + correspondence, or two live
 * DOs). Each player's update is therefore applied INDEPENDENTLY against the
 * opponent's game-time rating snapshot, guarded by optimistic concurrency on
 * `updated_at`: if a concurrent game moved a player's row since we read it, we
 * re-read and recompute that player's delta from the new base (never clobbering
 * the other game's change, never double-applying this one).
 */
export async function applyRatings(db: D1Database, whiteId: number, blackId: number, category: string, result: string) {
  const sw = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
  // opponent ratings are snapshotted at game-end time; each player's change is
  // relative to the other's strength then, independent of later concurrent games.
  const wSnap = (await readRating(db, whiteId, category)).g;
  const bSnap = (await readRating(db, blackId, category)).g;
  const white = await applyOne(db, whiteId, category, bSnap, sw);
  const black = await applyOne(db, blackId, category, wSnap, 1 - sw);
  return { white, black };
}

/** Update one player vs a fixed opponent snapshot, with optimistic-concurrency retry. */
async function applyOne(db: D1Database, userId: number, category: string, opp: Glicko, score: number): Promise<number> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const cur = await readRating(db, userId, category);
    if (cur.updatedAt == null) {
      // ratings rows are seeded at registration, so a missing row is an anomaly —
      // surface it instead of silently dropping the result
      await logRatingIssue(db, "rating-row-missing", userId, category);
      return 0;
    }
    const n = updateGlicko(cur.g, opp, score);
    const res = await db.prepare("UPDATE ratings SET rating=?, rd=?, vol=?, games=games+1, updated_at=? WHERE user_id=? AND category=? AND updated_at=?")
      .bind(n.rating, n.rd, n.vol, Date.now(), userId, category, cur.updatedAt).run();
    if (res.meta.changes) return Math.round(n.rating - cur.g.rating);
    // a concurrent game moved this row — re-read and recompute from the new base
  }
  await logRatingIssue(db, "rating-cas-exhausted", userId, category); // never silently drop a rated result
  return 0;
}

async function logRatingIssue(db: D1Database, kind: string, userId: number, category: string) {
  try { await db.prepare("INSERT INTO error_log (ts, kind, message) VALUES (?,?,?)").bind(Date.now(), "rating", `${kind} user=${userId} cat=${category}`).run(); } catch {}
}
