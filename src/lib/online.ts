// Client for online play: matchmaking (seek/poll) + a GameRoom WebSocket wrapper.
import { getToken } from "./api";
const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";
const wsBase = (BASE || (typeof location !== "undefined" ? location.origin : "")).replace(/^http/, "ws");

export interface SeekResult { matched: boolean; gameId?: string; color?: "white" | "black"; opp?: string; tc?: string; rated?: boolean; seekId?: string }

function authHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h["content-type"] = "application/json";
  const t = getToken();
  if (t) h["Authorization"] = `Bearer ${t}`;
  return h;
}
const post = (p: string, b: unknown) => fetch(BASE + p, { method: "POST", credentials: "include", headers: authHeaders(true), body: JSON.stringify(b) }).then((r) => r.json());

export const seek = (tc: string, rated = false, variant = "standard") => post("/api/lobby/seek", { tc, rated, variant }) as Promise<SeekResult>;
export const pollSeek = (seekId: string) => fetch(BASE + `/api/lobby/poll/${seekId}`, { credentials: "include", headers: authHeaders() }).then((r) => r.json()) as Promise<SeekResult>;
export const cancelSeek = (seekId: string) => post("/api/lobby/cancel", { seekId });

export interface LiveState {
  fen: string;
  sans: string[];
  clock: { w: number; b: number };
  status: "waiting" | "active" | "over";
  result: { winner: "w" | "b" | null; reason: string } | null;
  white: string | null;
  black: string | null;
  active: "w" | "b";
  lastMove: { from: number; to: number } | null;
  drawOffer: "w" | "b" | null;
  tc: string;
  spectators?: number;
  // variant play
  variant?: string;
  startFen?: string;
  moveLog?: { from: number; to: number; promo: string | null; drop?: string }[];
}

export interface GameSocketHandlers {
  onState: (s: LiveState, role: "white" | "black" | "spectator") => void;
  onChat?: (name: string, text: string) => void;
  onReject?: (reason: string) => void;
  onRating?: (delta: { white: number; black: number }, category: string) => void;
}

export class GameSocket {
  private ws!: WebSocket;
  private url: string;
  private closed = false;
  role: "white" | "black" | "spectator" = "spectator";
  private h: GameSocketHandlers;

  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(gameId: string, role: string, name: string, tc: string, h: GameSocketHandlers, rated = false, tid?: string | null) {
    this.h = h;
    const tok = getToken();
    // identity + seat come from the verified token / matchmaker pairing record; the
    // server ignores client-supplied role/name/rated/tid, so only role (a display
    // hint) and the token are sent.
    let q = `role=${encodeURIComponent(role)}`;
    if (tok) q += `&token=${encodeURIComponent(tok)}`;
    this.url = `${wsBase}/api/game/${gameId}/ws?${q}`;
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      // synchronous throw (bad URL / CSP-blocked origin) → retry with backoff
      this.scheduleReconnect();
      return;
    }
    this.ws.addEventListener("open", () => { this.attempt = 0; });
    this.ws.addEventListener("message", (e) => this.onMessage(e));
    // auto-reconnect with exponential backoff + jitter, so N tabs don't synchronise
    // a 1/s reconnect storm against a momentarily-down backend
    this.ws.addEventListener("close", () => this.scheduleReconnect());
    this.ws.addEventListener("error", () => { try { this.ws.close(); } catch {} });
  }

  private scheduleReconnect() {
    if (this.closed || this.retryTimer) return;
    const delay = Math.min(30000, 1000 * 2 ** this.attempt) + Math.random() * 1000;
    this.attempt++;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.connect(); }, delay);
  }

  private onMessage(e: MessageEvent) {
    let m: any;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "init" && m.role) this.role = m.role;
    if (m.type === "chat") { this.h.onChat?.(m.name, m.text); return; }
    if (m.type === "reject") { this.h.onReject?.(m.reason); return; }
    if (m.type === "rating") { this.h.onRating?.(m.delta, m.category); return; }
    if (m.type === "presence") return; // seat updates folded into next state
    // init/start/move/end/state all carry the snapshot fields
    if (m.fen) this.h.onState(m as LiveState, this.role);
  }

  move(from: number, to: number, promo?: string | null) { this.send({ t: "move", from, to, promo: promo || null }); }
  drop(piece: string, to: number) { this.send({ t: "drop", drop: piece, to }); }
  resign() { this.send({ t: "resign" }); }
  offerDraw() { this.send({ t: "draw" }); }
  chat(text: string) { this.send({ t: "chat", text }); }
  close() { this.closed = true; if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; } try { this.ws.close(); } catch {} }

  private send(o: unknown) { try { this.ws.send(JSON.stringify(o)); } catch {} }
}
