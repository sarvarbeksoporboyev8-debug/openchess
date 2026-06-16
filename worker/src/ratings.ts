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
  const r = await db.prepare("SELECT rating, rd, vol FROM ratings WHERE user_id = ? AND category = ?").bind(userId, category).first<{ rating: number; rd: number; vol: number }>();
  return r ? { rating: r.rating, rd: r.rd, vol: r.vol } : { rating: 1500, rd: 350, vol: 0.06 };
}

/** Apply a single rated game result to both players. Returns rounded deltas. */
export async function applyRatings(db: D1Database, whiteId: number, blackId: number, category: string, result: string) {
  const w = await getRating(db, whiteId, category);
  const b = await getRating(db, blackId, category);
  const sw = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
  const nw = updateGlicko(w, b, sw);
  const nb = updateGlicko(b, w, 1 - sw);
  const ts = Date.now();
  await db.batch([
    db.prepare("UPDATE ratings SET rating=?, rd=?, vol=?, games=games+1, updated_at=? WHERE user_id=? AND category=?").bind(nw.rating, nw.rd, nw.vol, ts, whiteId, category),
    db.prepare("UPDATE ratings SET rating=?, rd=?, vol=?, games=games+1, updated_at=? WHERE user_id=? AND category=?").bind(nb.rating, nb.rd, nb.vol, ts, blackId, category),
  ]);
  return { white: Math.round(nw.rating - w.rating), black: Math.round(nb.rating - b.rating) };
}
