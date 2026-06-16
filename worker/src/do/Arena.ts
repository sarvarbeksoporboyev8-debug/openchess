// Arena Durable Object — one per tournament. Pairs waiting players (like the
// Lobby) and records game RESULTS reported server-side by the GameRoom (never by
// a client), updating D1 standings with arena scoring (win=2, on-fire win=4,
// draw=1). One global instance per tournament id keeps pairing race-free.
import type { Env } from "../index";

interface Waiting { uid: number; name: string; seekId: string }
interface Match { gameId: string; color: "white" | "black"; opp: string }

export class Arena {
  private waiting: Waiting | null = null;
  private pending: Record<string, Match> = {};

  constructor(private state: DurableObjectState, private env: Env) {}

  private gid() { return crypto.randomUUID().replace(/-/g, "").slice(0, 10); }

  async fetch(req: Request): Promise<Response> {
    const b = (await req.json().catch(() => ({}))) as any;
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    const tid: number = b.tid;

    if (b.action === "pair") {
      const { uid, name } = b;
      if (this.waiting && this.waiting.uid !== uid) {
        const w = this.waiting;
        this.waiting = null;
        const gameId = this.gid();
        this.pending[w.seekId] = { gameId, color: "white", opp: name };
        return json({ matched: true, gameId, color: "black", opp: w.name });
      }
      const seekId = this.gid();
      this.waiting = { uid, name, seekId };
      return json({ matched: false, seekId });
    }

    if (b.action === "poll") {
      const m = this.pending[b.seekId];
      if (m) { delete this.pending[b.seekId]; return json({ matched: true, ...m }); }
      return json({ matched: false });
    }

    if (b.action === "cancel") {
      if (this.waiting && this.waiting.seekId === b.seekId) this.waiting = null;
      delete this.pending[b.seekId];
      return json({ ok: true });
    }

    if (b.action === "report") {
      // trusted: invoked DO->DO by the authoritative GameRoom
      const { whiteId, blackId, winner } = b as { whiteId: number; blackId: number; winner: "w" | "b" | null };
      if (whiteId == null || blackId == null) return json({ ok: false });
      await this.award(tid, whiteId, blackId, winner);
      return json({ ok: true });
    }

    return json({ error: "unknown action" });
  }

  private async award(tid: number, whiteId: number, blackId: number, winner: "w" | "b" | null) {
    const get = async (uid: number) => (await this.env.DB.prepare("SELECT streak FROM tournament_players WHERE tournament_id = ? AND user_id = ?").bind(tid, uid).first<{ streak: number }>())?.streak ?? 0;
    const sw = await get(whiteId);
    const sb = await get(blackId);
    let pW = 0, pB = 0, nsW = 0, nsB = 0;
    if (winner === null) { pW = 1; pB = 1; nsW = 0; nsB = 0; }
    else if (winner === "w") { nsW = sw + 1; pW = nsW >= 3 ? 4 : 2; pB = 0; nsB = 0; }
    else { nsB = sb + 1; pB = nsB >= 3 ? 4 : 2; pW = 0; nsW = 0; }
    await this.env.DB.batch([
      this.env.DB.prepare("UPDATE tournament_players SET score = score + ?, games = games + 1, streak = ? WHERE tournament_id = ? AND user_id = ?").bind(pW, nsW, tid, whiteId),
      this.env.DB.prepare("UPDATE tournament_players SET score = score + ?, games = games + 1, streak = ? WHERE tournament_id = ? AND user_id = ?").bind(pB, nsB, tid, blackId),
    ]);
  }
}
