// GameRoom Durable Object — one authoritative live game.
//
// Durability (C1): uses the Hibernatable WebSocket API so sockets survive DO
// hibernation/eviction, and persists all game state to DO storage (rebuilding
// the ChessGame from the move log on wake). Clocks are timestamp-based, so they
// stay correct across hibernation; flag-fall and abandonment are enforced by a
// DO alarm. Reused ChessGame engine = single source of truth for rules.
import { ChessGame } from "../../../src/engine/chess.js";
import type { Env } from "../index";
import { applyRatings, tcCategory } from "../ratings";

type Color = "w" | "b";
const GRACE_MS = 30000; // disconnect grace before abandonment

interface State {
  gameId: string;
  white: string | null;
  black: string | null;
  whiteId: number | null;
  blackId: number | null;
  tc: string;
  rated: boolean;
  variant: string;        // standard | chess960 | threecheck | ...
  startFen: string;       // agreed starting position (random for chess960); "" = standard
  base: number;
  inc: number;
  moveLog: { from: number; to: number; promo: string | null; drop?: string }[];
  clock: { w: number; b: number };
  active: Color;
  lastTs: number;
  status: "waiting" | "active" | "over";
  result: { winner: Color | null; reason: string } | null;
  lastMove: { from: number; to: number } | null;
  drawOffer: Color | null;
  abandon: { color: Color; deadline: number } | null;
  waitDeadline: number | null; // both-seats-connected deadline while status==='waiting'
  cleanupAt: number | null;    // when to free DO storage after the game is over
  tid: number | null; // tournament id (arena game) — results report to the Arena DO
}

const MAX_SOCKETS = 500;       // cap concurrent sockets per room (spectator-flood / cost guard)
const WAIT_MS = 60000;         // a paired game must have both players connect within this window
const CLEANUP_MS = 3600000;    // free DO storage 1h after a game ends / a waiting room aborts

function freshState(): State {
  return { gameId: "", white: null, black: null, whiteId: null, blackId: null, tc: "5+3", rated: false, variant: "standard", startFen: "", base: 300000, inc: 3000, moveLog: [], clock: { w: 300000, b: 300000 }, active: "w", lastTs: 0, status: "waiting", result: null, lastMove: null, drawOffer: null, abandon: null, waitDeadline: null, cleanupAt: null, tid: null };
}
function parseTc(tc: string): { base: number; inc: number } {
  const m = /^(\d+)\+(\d+)$/.exec(tc || "5+3");
  return { base: (m ? +m[1] : 5) * 60000, inc: (m ? +m[2] : 3) * 1000 };
}

export class GameRoom {
  private st: State = freshState();
  private game: any = new ChessGame();

  constructor(private state: DurableObjectState, private env: Env) {
    this.state.blockConcurrencyWhile(async () => {
      const saved = await this.state.storage.get<State>("st");
      if (saved) { this.st = saved; this.rebuild(); }
    });
  }

  private newGame() { return new ChessGame(this.st.startFen || undefined, this.st.variant); }
  private rebuild() {
    this.game = this.newGame();
    for (const mv of this.st.moveLog) {
      if (mv.drop) this.game.drop(mv.drop, mv.to);
      else this.game.move(mv.from, mv.to, mv.promo ? mv.promo.toUpperCase() : null);
    }
  }
  private save() { return this.state.storage.put("st", this.st); }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/");
    const gi = parts.indexOf("game");
    if (gi >= 0 && parts[gi + 1] && !this.st.gameId) this.st.gameId = parts[gi + 1];

    // Authoritative pairing. The Lobby/Arena (never a client — DOs have no public
    // endpoint) calls this DO->DO at pairing time to bind the two players, time
    // control, rated flag and tournament id. The client can no longer influence
    // any of these via the WS query string.
    if (url.pathname.endsWith("/init")) {
      const b = (await req.json().catch(() => ({}))) as any;
      if (this.st.status === "waiting" && this.st.whiteId == null && this.st.blackId == null) {
        if (b.gameId) this.st.gameId = b.gameId;
        this.st.whiteId = b.whiteId ?? null;
        this.st.blackId = b.blackId ?? null;
        this.st.white = b.whiteName ?? null;
        this.st.black = b.blackName ?? null;
        if (b.tc) this.st.tc = String(b.tc).replace(/ /g, "+");
        // derive base/inc/clock from the bound tc now so the pre-start /state and
        // the first player's `init` snapshot show the real clock (e.g. 3:00 for a
        // 3+2 game) instead of the freshState 5:00 default during the waiting
        // window. startGame() re-derives and resets these when play begins.
        const { base, inc } = parseTc(this.st.tc);
        this.st.base = base; this.st.inc = inc; this.st.clock = { w: base, b: base };
        this.st.rated = !!b.rated;
        this.st.tid = b.tid != null ? Number(b.tid) || null : null;
        // variant + agreed start position are fixed by the matchmaker (server-side)
        this.st.variant = typeof b.variant === "string" ? b.variant : "standard";
        this.st.startFen = typeof b.startFen === "string" ? b.startFen : "";
        await this.save();
      }
      return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
    }

    if (url.pathname.endsWith("/state")) return new Response(JSON.stringify(this.snapshot()), { headers: { "content-type": "application/json" } });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });

    const uidStr = url.searchParams.get("uid");
    const uid = uidStr ? Number(uidStr) || null : null; // trusted: worker set it from the session

    // A room with no bound seats was never paired by the matchmaker — refuse to
    // instantiate persistent state for a stray/guessed gameId (storage-DoS guard).
    if (this.st.whiteId == null && this.st.blackId == null) return new Response("not found", { status: 404 });

    // Seats are pre-bound to specific uids by the matchmaker (see /init); a socket
    // is seated only if its verified uid matches that colour, else it spectates.
    const assigned: "white" | "black" | "spectator" =
      uid != null && this.st.whiteId === uid ? "white" : uid != null && this.st.blackId === uid ? "black" : "spectator";

    // cap concurrent sockets (spectator-flood / DO-duration cost guard); the two
    // seated players are always admitted.
    if (assigned === "spectator" && this.state.getWebSockets().length >= MAX_SOCKETS) return new Response("room full", { status: 503 });

    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server);
    const myName = assigned === "white" ? this.st.white : assigned === "black" ? this.st.black : "Spectator";
    server.serializeAttachment({ role: assigned, name: myName });

    // Only persist state when something actually changed — a spectator connecting
    // must NOT trigger a storage write.
    let dirty = false;
    const myColor: Color | null = assigned === "white" ? "w" : assigned === "black" ? "b" : null;
    if (myColor && this.st.abandon && this.st.abandon.color === myColor) { this.st.abandon = null; dirty = true; }

    if (this.st.status === "waiting") {
      if (this.connected("w") && this.connected("b")) this.startGame(); // saves + arms inside
      else if (this.st.waitDeadline == null) { this.st.waitDeadline = Date.now() + WAIT_MS; dirty = true; }
    }
    if (dirty) { await this.save(); this.armAlarm(); }

    server.send(JSON.stringify({ type: "init", role: assigned, ...this.snapshot() }));
    this.broadcastPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  private startGame() {
    const { base, inc } = parseTc(this.st.tc);
    this.st.base = base; this.st.inc = inc;
    this.game = this.newGame();
    this.st.moveLog = [];
    this.st.clock = { w: base, b: base };
    this.st.active = "w";
    this.st.lastTs = Date.now();
    this.st.status = "active";
    this.st.result = null;
    this.st.waitDeadline = null;
    this.save();
    this.armAlarm();
    this.broadcast({ type: "start", ...this.snapshot() });
    if (this.st.gameId) this.env.DB.prepare("INSERT OR REPLACE INTO games_live (id, white, black, tc, started_at) VALUES (?,?,?,?,?)").bind(this.st.gameId, this.st.white, this.st.black, this.st.tc, Date.now()).run().catch(() => {});
  }

  private effectiveClock() {
    if (this.st.status !== "active") return { ...this.st.clock };
    const e = Date.now() - this.st.lastTs;
    return { w: this.st.active === "w" ? Math.max(0, this.st.clock.w - e) : this.st.clock.w, b: this.st.active === "b" ? Math.max(0, this.st.clock.b - e) : this.st.clock.b };
  }

  private armAlarm() {
    const deadlines: number[] = [];
    if (this.st.status === "active") deadlines.push(this.st.lastTs + this.st.clock[this.st.active]);
    if (this.st.abandon) deadlines.push(this.st.abandon.deadline);
    if (this.st.status === "waiting" && this.st.waitDeadline != null) deadlines.push(this.st.waitDeadline);
    if (this.st.cleanupAt != null) deadlines.push(this.st.cleanupAt);
    if (deadlines.length) this.state.storage.setAlarm(Math.min(...deadlines));
    else this.state.storage.deleteAlarm();
  }

  async alarm() {
    // free storage once a finished/aborted room passes its cleanup deadline
    if (this.st.status === "over" && this.st.cleanupAt != null && Date.now() >= this.st.cleanupAt) {
      await this.state.storage.deleteAll();
      return;
    }
    // a paired game where someone never showed up: abort (no rating/standings change)
    if (this.st.status === "waiting" && this.st.waitDeadline != null && Date.now() >= this.st.waitDeadline) {
      if (!(this.connected("w") && this.connected("b"))) { await this.end(null, "aborted"); return; }
      this.st.waitDeadline = null; await this.save();
    }
    // abandonment
    if (this.st.abandon && Date.now() >= this.st.abandon.deadline) {
      const color = this.st.abandon.color;
      if (!this.connected(color)) { await this.end(color === "w" ? "b" : "w", "abandon"); return; }
      this.st.abandon = null; await this.save();
    }
    if (this.st.status === "active") {
      const eff = this.effectiveClock();
      if (eff[this.st.active] <= 0) { await this.end(this.st.active === "w" ? "b" : "w", "time"); return; }
    }
    this.armAlarm();
  }

  private roleOf(ws: WebSocket): string {
    try { return (ws.deserializeAttachment() || {}).role || "spectator"; } catch { return "spectator"; }
  }
  private connected(color: Color, except?: WebSocket): boolean {
    const want = color === "w" ? "white" : "black";
    return this.state.getWebSockets().some((s) => s !== except && this.roleOf(s) === want);
  }

  // best-effort per-socket flood guard (resets on hibernation, which only happens
  // when idle) — moves/chat are tiny, so this never bites legitimate play.
  private msgTimes = new WeakMap<WebSocket, number[]>();

  async webSocketMessage(ws: WebSocket, raw: any) {
    // drop oversized frames before parsing — bounds memory and kills JSON-bomb DoS
    const size = typeof raw === "string" ? raw.length : raw?.byteLength ?? 0;
    if (size > 2048) return;
    const tnow = Date.now();
    const times = (this.msgTimes.get(ws) || []).filter((t) => tnow - t < 5000);
    if (times.length >= 40) return; // >40 msgs / 5s from one socket = flood
    times.push(tnow); this.msgTimes.set(ws, times);
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return; }
    const role = this.roleOf(ws);
    const myColor: Color | null = role === "white" ? "w" : role === "black" ? "b" : null;

    if (msg.t === "chat") { this.broadcast({ type: "chat", name: (ws.deserializeAttachment() || {}).name || "?", text: String(msg.text || "").slice(0, 200) }); return; }
    if (this.st.status !== "active" || !myColor) return;

    if (msg.t === "move" || msg.t === "drop") {
      if (this.st.active !== myColor) { ws.send(JSON.stringify({ type: "reject", reason: "not your turn" })); return; }
      const elapsed = Date.now() - this.st.lastTs;
      if (this.st.clock[myColor] - elapsed <= 0) { await this.end(myColor === "w" ? "b" : "w", "time"); return; }
      // crazyhouse: a drop places a pocketed piece; otherwise a normal move
      const isDrop = msg.t === "drop";
      const rec = isDrop ? this.game.drop(msg.drop, msg.to) : this.game.move(msg.from, msg.to, msg.promo || null);
      if (!rec) { ws.send(JSON.stringify({ type: "reject", reason: "illegal move" })); return; }
      this.st.clock[myColor] = this.st.clock[myColor] - elapsed + this.st.inc;
      this.st.active = myColor === "w" ? "b" : "w";
      this.st.lastTs = Date.now();
      if (isDrop) { this.st.moveLog.push({ from: -1, to: msg.to, promo: null, drop: msg.drop }); this.st.lastMove = { from: msg.to, to: msg.to }; }
      else { this.st.moveLog.push({ from: msg.from, to: msg.to, promo: msg.promo || null }); this.st.lastMove = { from: msg.from, to: msg.to }; }
      this.st.drawOffer = null;
      await this.save();
      this.broadcast({ type: "move", san: rec.san, ...this.snapshot() });
      if (!(await this.checkEnd())) this.armAlarm();
      return;
    }
    if (msg.t === "resign") { await this.end(myColor === "w" ? "b" : "w", "resign"); return; }
    if (msg.t === "draw") {
      if (this.st.drawOffer && this.st.drawOffer !== myColor) { await this.end(null, "agreement"); return; }
      this.st.drawOffer = myColor; await this.save();
      this.broadcast({ type: "draw-offer", by: myColor });
    }
  }

  async webSocketClose(ws: WebSocket) {
    const role = this.roleOf(ws);
    const myColor: Color | null = role === "white" ? "w" : role === "black" ? "b" : null;
    if (myColor && this.st.status === "active" && !this.connected(myColor, ws)) {
      const other: Color = myColor === "w" ? "b" : "w";
      // both seats gone → settle as a draw, rather than overwriting the single
      // abandon slot (which would wrongly hand a win to whoever left last)
      if (!this.connected(other, ws)) { await this.end(null, "abandon"); return; }
      this.st.abandon = { color: myColor, deadline: Date.now() + GRACE_MS };
      await this.save();
      this.armAlarm();
      this.broadcast({ type: "presence", white: this.st.white, black: this.st.black, spectators: this.spectators(), disconnected: myColor });
    } else {
      this.broadcastPresence();
    }
  }
  async webSocketError() {}

  private async checkEnd(): Promise<boolean> {
    const g = this.game;
    // variant win/draw conditions take precedence over standard mate/stalemate
    const vs = g.variantStatus();
    if (vs) { await this.end(vs.winner, vs.reason); return true; }
    if (g.isCheckmate()) { await this.end(g.turn === "w" ? "b" : "w", "checkmate"); return true; }
    if (g.isStalemate()) { await this.end(null, "stalemate"); return true; }
    if (g.isInsufficient()) { await this.end(null, "material"); return true; }
    if (g.isThreefold()) { await this.end(null, "threefold"); return true; }
    if (g.isFiftyMove()) { await this.end(null, "fifty"); return true; }
    return false;
  }

  private async end(winner: Color | null, reason: string) {
    if (this.st.status === "over") return;
    // a decisive result with essentially no play (instant resign / no-show) is
    // recorded as an unrated ABORT — no rating, no tournament score. This is the
    // friction that stops seconds-per-point collusion farming.
    // any near-zero-play result (decisive OR draw) is an unrated abort — no
    // legitimate game ends in <2 plies, and this denies instant-draw arena farming
    const aborted = reason === "aborted" || this.st.moveLog.length < 2;
    if (this.st.status === "active") this.st.clock = this.effectiveClock();
    this.st.status = "over";
    this.st.result = aborted ? { winner: null, reason: "aborted" } : { winner, reason };
    this.st.abandon = null;
    this.st.waitDeadline = null;
    this.st.cleanupAt = Date.now() + CLEANUP_MS; // free DO storage after a grace window
    await this.save();
    this.armAlarm(); // (re)schedules the cleanup alarm
    this.broadcast({ type: "end", ...this.snapshot() });
    if (this.st.gameId) this.env.DB.prepare("DELETE FROM games_live WHERE id = ?").bind(this.st.gameId).run().catch(() => {});
    // awaited so the DO stays alive until games/ratings/arena writes settle (eviction-safe)
    if (!aborted) await this.persist();
  }

  private async persist() {
    if (!this.st.white || !this.st.black) return;
    const result = this.st.result!.winner === null ? "1/2-1/2" : this.st.result!.winner === "w" ? "1-0" : "0-1";
    const pgn = this.game.history.map((h: any, i: number) => (i % 2 === 0 ? `${i / 2 + 1}. ${h.san}` : h.san)).join(" ");
    const category = tcCategory(this.st.tc);
    const rated = this.st.rated && this.st.whiteId != null && this.st.blackId != null;
    try {
      await this.env.DB.prepare(
        "INSERT INTO games (white_id, black_id, white_name, black_name, result, termination, category, time_control, rated, pgn, fen_final, ply, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(this.st.whiteId, this.st.blackId, this.st.white, this.st.black, result, this.st.result!.reason, category, this.st.tc, rated ? 1 : 0, pgn, this.game.fen(), this.game.history.length, Date.now()).run();
    } catch {}
    if (rated) {
      try { const delta = await applyRatings(this.env.DB, this.st.whiteId!, this.st.blackId!, category, result); this.broadcast({ type: "rating", category, delta }); } catch {}
    }
    // tournament arena: report the result server-side (DO -> DO, authoritative)
    if (this.st.tid && this.st.whiteId != null && this.st.blackId != null) {
      try {
        await this.env.ARENA.get(this.env.ARENA.idFromName("t:" + this.st.tid)).fetch("https://arena/", {
          method: "POST",
          body: JSON.stringify({ action: "report", tid: this.st.tid, whiteId: this.st.whiteId, blackId: this.st.blackId, winner: this.st.result!.winner }),
        });
      } catch {}
    }
  }

  private spectators() { return this.state.getWebSockets().filter((s) => this.roleOf(s) === "spectator").length; }
  private snapshot() {
    return {
      fen: this.game.fen(),
      sans: this.game.history.map((h: any) => h.san),
      clock: this.effectiveClock(),
      status: this.st.status,
      result: this.st.result,
      white: this.st.white,
      black: this.st.black,
      tc: this.st.tc,
      rated: this.st.rated,
      variant: this.st.variant,
      startFen: this.st.startFen,
      // full move log (incl. drops) so the client can rebuild exact variant state
      // — pockets/check-counts that the FEN doesn't carry (crazyhouse, three-check)
      moveLog: this.st.moveLog,
      active: this.st.active,
      lastMove: this.st.lastMove,
      drawOffer: this.st.drawOffer,
      spectators: this.spectators(),
    };
  }
  private broadcast(obj: unknown) { const s = JSON.stringify(obj); for (const ws of this.state.getWebSockets()) { try { ws.send(s); } catch {} } }
  private broadcastPresence() { this.broadcast({ type: "presence", white: this.st.white, black: this.st.black, spectators: this.spectators() }); }
}
