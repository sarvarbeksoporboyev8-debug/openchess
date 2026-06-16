// Lobby Durable Object — serializes matchmaking. A single global instance holds
// the waiting seek per (time-control, rated) bucket; because DOs are
// single-threaded there are no pairing races. Poll-based so it's easy to drive
// from any client (and to test with plain fetch).
import type { Env } from "../index";

interface Seek { name: string; userId: number | null; seekId: string }
interface Match { gameId: string; color: "white" | "black"; opp: string; tc: string; rated: boolean }

export class Lobby {
  private waiting: Record<string, Seek> = {}; // key = tc|rated
  private pending: Record<string, Match> = {}; // seekId -> match (for the player who waited)

  constructor(private state: DurableObjectState, private env: Env) {}

  private gid(): string {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  }

  async fetch(req: Request): Promise<Response> {
    const body = await req.json().catch(() => ({} as any));
    const action = body.action;
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });

    if (action === "seek") {
      const tc: string = body.tc || "5+3";
      const rated = !!body.rated;
      const name: string = body.name || "Guest";
      const userId: number | null = body.userId ?? null;
      const key = `${tc}|${rated}`;
      const w = this.waiting[key];
      if (w && w.name !== name) {
        // pair them
        delete this.waiting[key];
        const gameId = this.gid();
        // the waiting player (white) picks up its match by polling its seekId
        this.pending[w.seekId] = { gameId, color: "white", opp: name, tc, rated };
        return json({ matched: true, gameId, color: "black", opp: w.name, tc, rated });
      }
      const seekId = this.gid();
      this.waiting[key] = { name, userId, seekId };
      return json({ matched: false, seekId });
    }

    if (action === "poll") {
      const seekId: string = body.seekId;
      const m = this.pending[seekId];
      if (m) { delete this.pending[seekId]; return json({ matched: true, ...m }); }
      return json({ matched: false });
    }

    if (action === "cancel") {
      const seekId: string = body.seekId;
      for (const k of Object.keys(this.waiting)) if (this.waiting[k].seekId === seekId) delete this.waiting[k];
      delete this.pending[seekId];
      return json({ ok: true });
    }

    if (action === "stats") {
      return json({ waiting: Object.keys(this.waiting).length });
    }

    return json({ error: "unknown action" });
  }
}
