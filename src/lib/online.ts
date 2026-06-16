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

export const seek = (tc: string, rated = false) => post("/api/lobby/seek", { tc, rated }) as Promise<SeekResult>;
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

  constructor(gameId: string, role: string, name: string, tc: string, h: GameSocketHandlers, rated = false, tid?: string | null) {
    this.h = h;
    const tok = getToken();
    let q = `role=${encodeURIComponent(role)}&name=${encodeURIComponent(name)}&tc=${encodeURIComponent(tc)}&rated=${rated ? 1 : 0}`;
    if (tid) q += `&tid=${encodeURIComponent(tid)}`; // tournament game → result reports to the Arena
    if (tok) q += `&token=${encodeURIComponent(tok)}`; // worker validates → trusted uid for rated games
    this.url = `${wsBase}/api/game/${gameId}/ws?${q}`;
    this.connect();
  }

  private connect() {
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("message", (e) => this.onMessage(e));
    // auto-reconnect: the room is durable, so reconnecting replays the current state
    this.ws.addEventListener("close", () => { if (!this.closed) setTimeout(() => this.connect(), 1000); });
    this.ws.addEventListener("error", () => { try { this.ws.close(); } catch {} });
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
  resign() { this.send({ t: "resign" }); }
  offerDraw() { this.send({ t: "draw" }); }
  chat(text: string) { this.send({ t: "chat", text }); }
  close() { this.closed = true; try { this.ws.close(); } catch {} }

  private send(o: unknown) { try { this.ws.send(JSON.stringify(o)); } catch {} }
}
