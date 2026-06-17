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
  private hydrated = false;

  constructor(private state: DurableObjectState, private env: Env) {}

  private gid() { return crypto.randomUUID().replace(/-/g, "").slice(0, 10); }

  // the pair -> poll handshake must survive DO eviction, else a minted pairing is
  // lost before the waiting player polls and they hang on "searching" forever
  private async hydrate() {
    if (this.hydrated) return;
    this.waiting = (await this.state.storage.get<Waiting | null>("waiting")) ?? null;
    this.pending = (await this.state.storage.get<Record<string, Match>>("pending")) || {};
    this.hydrated = true;
  }
  private persist() { return this.state.storage.put({ waiting: this.waiting, pending: this.pending }); }

  async fetch(req: Request): Promise<Response> {
    await this.hydrate();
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
        await this.persist();
        // authorise the room DO->DO: white = waiting player, black = seeker, with
        // the tournament's authoritative tc/rated/tid (client cannot influence them)
        await this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromName(gameId)).fetch("https://room/init", {
          method: "POST",
          body: JSON.stringify({ action: "init", gameId, whiteId: w.uid, whiteName: w.name, blackId: uid, blackName: name, tc: b.tc || "3+2", rated: b.rated !== false, tid }),
        });
        return json({ matched: true, gameId, color: "black", opp: w.name });
      }
      const seekId = this.gid();
      this.waiting = { uid, name, seekId };
      await this.persist();
      return json({ matched: false, seekId });
    }

    if (b.action === "poll") {
      const m = this.pending[b.seekId];
      if (m) { delete this.pending[b.seekId]; await this.persist(); return json({ matched: true, ...m }); }
      return json({ matched: false });
    }

    if (b.action === "cancel") {
      if (this.waiting && this.waiting.seekId === b.seekId) this.waiting = null;
      delete this.pending[b.seekId];
      await this.persist();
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
    // freeze standings at the buzzer: a game that flag-falls/abandons after the
    // tournament window closed must not move scores (Lichess-style arena semantics)
    const t = await this.env.DB.prepare("SELECT starts_at, duration_min FROM tournaments WHERE id = ?").bind(tid).first<{ starts_at: number; duration_min: number }>();
    if (!t || Date.now() >= t.starts_at + t.duration_min * 60000) return;
    // only credit accounts that actually joined this tournament (Arena is the
    // authoritative writer and must not trust the report's player ids blindly)
    const row = async (uid: number) => await this.env.DB.prepare("SELECT streak FROM tournament_players WHERE tournament_id = ? AND user_id = ?").bind(tid, uid).first<{ streak: number }>();
    const rw = await row(whiteId), rb = await row(blackId);
    if (!rw || !rb) return;
    const sw = rw.streak ?? 0;
    const sb = rb.streak ?? 0;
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
