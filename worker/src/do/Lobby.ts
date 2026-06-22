// Lobby Durable Object — serializes matchmaking. A single global instance holds
// the waiting seek per (time-control, rated) bucket; because DOs are
// single-threaded there are no pairing races. Poll-based so it's easy to drive
// from any client (and to test with plain fetch).
import type { Env } from "../index";
import { startFenForVariant } from "../../../src/engine/chess.js";

interface Seek { name: string; userId: number | null; seekId: string }
interface Match { gameId: string; color: "white" | "black"; opp: string; tc: string; rated: boolean }

export class Lobby {
  private waiting: Record<string, Seek> = {}; // key = tc|rated
  private pending: Record<string, Match> = {}; // seekId -> match (for the player who waited)

  private hydrated = false;

  constructor(private state: DurableObjectState, private env: Env) {}

  private gid(): string {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  }

  // matchmaking handshake (seek -> poll) must survive DO eviction, otherwise a
  // pairing minted in one request is lost before the waiting player polls for it.
  private async hydrate() {
    if (this.hydrated) return;
    this.waiting = (await this.state.storage.get<Record<string, Seek>>("waiting")) || {};
    this.pending = (await this.state.storage.get<Record<string, Match>>("pending")) || {};
    this.hydrated = true;
  }
  private persist() { return this.state.storage.put({ waiting: this.waiting, pending: this.pending }); }

  async fetch(req: Request): Promise<Response> {
    await this.hydrate();
    const body = await req.json().catch(() => ({} as any));
    const action = body.action;
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });

    if (action === "seek") {
      const tc: string = body.tc || "5+3";
      const rated = !!body.rated;
      const name: string = body.name || "Guest";
      const userId: number | null = body.userId ?? null;
      const variant: string = body.variant || "standard";
      // separate matchmaking bucket per variant — only pair like with like
      const key = `${tc}|${rated}|${variant}`;
      const w = this.waiting[key];
      // don't pair a player with themselves — match on account id when known,
      // falling back to display name for the anonymous case
      const samePlayer = w && (w.userId != null && userId != null ? w.userId === userId : w.name === name);
      // re-seeking the same bucket (two tabs / stale poll): return the existing seek
      // instead of minting a new one and orphaning the first tab on "searching"
      if (w && samePlayer) return json({ matched: false, seekId: w.seekId });
      if (w) {
        // pair them
        delete this.waiting[key];
        const gameId = this.gid();
        // fair colour assignment (no always-White-to-the-waiter edge)
        const seekerWhite = (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 1;
        const whiteId = seekerWhite ? userId : w.userId, whiteName = seekerWhite ? name : w.name;
        const blackId = seekerWhite ? w.userId : userId, blackName = seekerWhite ? w.name : name;
        // the waiting player picks up its match by polling its seekId
        this.pending[w.seekId] = { gameId, color: seekerWhite ? "black" : "white", opp: name, tc, rated };
        await this.persist();
        // authorise the room DO->DO so it never trusts client params. The variant +
        // its agreed start position (random for chess960) are fixed here, server-side.
        await this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromName(gameId)).fetch("https://room/init", {
          method: "POST",
          body: JSON.stringify({ action: "init", gameId, whiteId, whiteName, blackId, blackName, tc, rated, tid: null, variant, startFen: startFenForVariant(variant) }),
        });
        return json({ matched: true, gameId, color: seekerWhite ? "white" : "black", opp: w.name, tc, rated });
      }
      const seekId = this.gid();
      this.waiting[key] = { name, userId, seekId };
      await this.persist();
      return json({ matched: false, seekId });
    }

    if (action === "poll") {
      const seekId: string = body.seekId;
      const m = this.pending[seekId];
      if (m) { delete this.pending[seekId]; await this.persist(); return json({ matched: true, ...m }); }
      return json({ matched: false });
    }

    if (action === "cancel") {
      const seekId: string = body.seekId;
      for (const k of Object.keys(this.waiting)) if (this.waiting[k].seekId === seekId) delete this.waiting[k];
      delete this.pending[seekId];
      await this.persist();
      return json({ ok: true });
    }

    if (action === "stats") {
      return json({ waiting: Object.keys(this.waiting).length });
    }

    return json({ error: "unknown action" });
  }
}
