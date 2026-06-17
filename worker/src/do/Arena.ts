// Arena Durable Object — one per tournament. Pairs waiting players (like the
// Lobby) and records game RESULTS reported server-side by the GameRoom (never by
// a client), updating D1 standings with arena scoring (win=2, on-fire win=4,
// draw=1). One global instance per tournament id keeps pairing race-free.
import type { Env } from "../index";

interface Waiting { uid: number; name: string; seekId: string; ts: number }
interface Match { gameId: string; color: "white" | "black"; opp: string; ts: number }

const SWEEP_MS = 900000; // 15min: reclaim queue/pending entries abandoned without a cancel

export class Arena {
  private queue: Waiting[] = [];                      // players waiting to be paired
  private pending: Record<string, Match> = {};
  private lastOpp: Record<number, number> = {};       // uid -> their immediately-previous opponent
  private hydrated = false;

  constructor(private state: DurableObjectState, private env: Env) {}

  private gid() { return crypto.randomUUID().replace(/-/g, "").slice(0, 10); }

  // the pair -> poll handshake must survive DO eviction, else a minted pairing is
  // lost before the waiting player polls and they hang on "searching" forever
  private async hydrate() {
    if (this.hydrated) return;
    this.queue = (await this.state.storage.get<Waiting[]>("queue")) || [];
    this.pending = (await this.state.storage.get<Record<string, Match>>("pending")) || {};
    this.lastOpp = (await this.state.storage.get<Record<number, number>>("lastOpp")) || {};
    this.hydrated = true;
  }
  private async persist() {
    await this.state.storage.put({ queue: this.queue, pending: this.pending, lastOpp: this.lastOpp });
    // arm a sweep so entries abandoned without a cancel (page crash, lost network) are reclaimed
    if (this.queue.length || Object.keys(this.pending).length) this.state.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  async alarm() {
    await this.hydrate();
    const cutoff = Date.now() - SWEEP_MS;
    this.queue = this.queue.filter((w) => (w.ts ?? 0) > cutoff);
    for (const k of Object.keys(this.pending)) if ((this.pending[k].ts ?? 0) <= cutoff) delete this.pending[k];
    if (!this.queue.length && !Object.keys(this.pending).length) this.lastOpp = {}; // tournament gone quiet → reset history
    await this.state.storage.put({ queue: this.queue, pending: this.pending, lastOpp: this.lastOpp });
    if (this.queue.length || Object.keys(this.pending).length) this.state.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  async fetch(req: Request): Promise<Response> {
    await this.hydrate();
    const b = (await req.json().catch(() => ({}))) as any;
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    const tid: number = b.tid;

    if (b.action === "pair") {
      const { uid, name } = b;
      // drop any stale entry for this uid, then prefer an opponent who ISN'T this
      // player's immediate last opponent (anti-rematch / anti-collusion); only fall
      // back to a rematch when no other player is waiting (so 2-player events work).
      this.queue = this.queue.filter((w) => w.uid !== uid);
      let idx = this.queue.findIndex((w) => this.lastOpp[uid] !== w.uid);
      if (idx < 0 && this.queue.length > 0) idx = 0;
      if (idx < 0) {
        const seekId = this.gid();
        this.queue.push({ uid, name, seekId, ts: Date.now() });
        await this.persist();
        return json({ matched: false, seekId });
      }
      const w = this.queue[idx];
      this.queue.splice(idx, 1);
      this.lastOpp[uid] = w.uid; this.lastOpp[w.uid] = uid;
      const gameId = this.gid();
      // fair, unpredictable colour assignment (no always-White-to-the-waiter edge)
      const seekerWhite = (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 1;
      const whiteId = seekerWhite ? uid : w.uid, whiteName = seekerWhite ? name : w.name;
      const blackId = seekerWhite ? w.uid : uid, blackName = seekerWhite ? w.name : name;
      this.pending[w.seekId] = { gameId, color: seekerWhite ? "black" : "white", opp: name, ts: Date.now() };
      await this.persist();
      // authorise the room DO->DO with the tournament's authoritative tc/rated/tid
      await this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromName(gameId)).fetch("https://room/init", {
        method: "POST",
        body: JSON.stringify({ action: "init", gameId, whiteId, whiteName, blackId, blackName, tc: b.tc || "3+2", rated: b.rated !== false, tid }),
      });
      return json({ matched: true, gameId, color: seekerWhite ? "white" : "black", opp: w.name });
    }

    if (b.action === "poll") {
      const m = this.pending[b.seekId];
      if (m) { delete this.pending[b.seekId]; await this.persist(); return json({ matched: true, ...m }); }
      return json({ matched: false });
    }

    if (b.action === "cancel") {
      this.queue = this.queue.filter((w) => w.seekId !== b.seekId);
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
