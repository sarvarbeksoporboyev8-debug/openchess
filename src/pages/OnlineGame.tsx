// Online (human vs human) game — authoritative client.
// All state comes from the GameRoom DO over WebSocket; the local ChessGame is
// rebuilt from the server FEN purely for rendering + legal-move generation on input.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import { useParams, useSearchParams, useNavigate, Link } from "react-router-dom";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";
import { GameSocket, LiveState } from "../lib/online";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
type Side = "w" | "b";

export default function OnlineGame() {
  const { gameId } = useParams();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const { user } = useSession();
  const [, force] = useReducer((n) => n + 1, 0);

  // the server (GameRoom) is authoritative about which seat we actually hold; the
  // ?color URL param is only a hint used until the first state arrives. An expired
  // token or a matchmaking edge case can leave us as a spectator, and we must not
  // render an interactive board that silently drops our moves.
  const roleRef = useRef<"white" | "black" | "spectator" | null>(null);
  const serverRole = roleRef.current;
  const spectator = serverRole ? serverRole === "spectator" : !sp.get("color");
  const myColor: Side = serverRole === "black" || (!serverRole && sp.get("color") === "black") ? "b" : "w";
  const tc = sp.get("tc") || "5+3";
  const rated = sp.get("rated") === "1";
  const tid = sp.get("tid");
  const ratingDelta = useRef<{ white: number; black: number } | null>(null);

  const sock = useRef<GameSocket | null>(null);
  const state = useRef<LiveState | null>(null);
  const game = useRef<InstanceType<typeof ChessGame> | null>(null);
  const promo = useRef<{ from: number; to: number } | null>(null);
  const dropSel = useRef<string | null>(null); // crazyhouse: armed pocket piece
  const chat = useRef<{ name: string; text: string }[]>([]);
  const toast = useRef<string>("");
  const chatField = useRef<HTMLInputElement | null>(null);

  // local clock smoothing
  const clockBase = useRef<{ w: number; b: number }>({ w: 0, b: 0 });
  const clockStamp = useRef<number>(0);
  const notFound = useRef(false);

  useEffect(() => {
    if (!gameId) return;
    const name = user?.username || "Guest";
    const role = spectator ? "spectator" : myColor === "w" ? "white" : "black";
    sock.current = new GameSocket(gameId, role, name, tc, {
      onState: (s, srvRole) => {
        notFound.current = false;
        // adopt the server's authoritative seat; warn if we expected to play but got spectator
        if (srvRole && roleRef.current !== srvRole) {
          if (srvRole === "spectator" && sp.get("color")) { toast.current = "Seat not confirmed — spectating"; setTimeout(() => { toast.current = ""; force(); }, 2500); }
          roleRef.current = srvRole;
        }
        state.current = s;
        // rebuild the exact variant state from the agreed start + move log (so
        // crazyhouse pockets / three-check counts the FEN omits are correct);
        // fall back to the plain FEN for a standard game with no log
        if (Array.isArray(s.moveLog)) {
          const ng = new ChessGame(s.startFen || undefined, s.variant || "standard");
          for (const mv of s.moveLog) { if (mv.drop) ng.drop(mv.drop, mv.to); else ng.move(mv.from, mv.to, mv.promo ? mv.promo.toUpperCase() : null); }
          game.current = ng;
        } else {
          game.current = new ChessGame(s.fen, s.variant || "standard");
        }
        clockBase.current = s.clock;
        clockStamp.current = Date.now();
        force();
      },
      onChat: (n, t) => { chat.current.push({ name: n, text: t }); force(); },
      onReject: (r) => { toast.current = r; force(); setTimeout(() => { toast.current = ""; force(); }, 1500); },
      onRating: (d) => { ratingDelta.current = d; force(); },
    }, rated, tid);
    // if no game state arrives, the game doesn't exist / is unreachable — stop the
    // reconnect loop and show a real "not found" state instead of hanging forever
    const fail = setTimeout(() => { if (!state.current) { notFound.current = true; sock.current?.close(); force(); } }, 8000);
    const tick = setInterval(force, 250);
    return () => { sock.current?.close(); clearInterval(tick); clearTimeout(fail); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  const liveClock = (c: Side): number => {
    const s = state.current;
    if (!s) return 0;
    if (s.status !== "active") return clockBase.current[c];
    const elapsed = Date.now() - clockStamp.current;
    return Math.max(0, s.active === c ? clockBase.current[c] - elapsed : clockBase.current[c]);
  };
  const fmtClock = (ms: number) => {
    const sec = ms / 1000;
    if (sec >= 20) { const m = Math.floor(sec / 60), ss = Math.floor(sec % 60); return m + ":" + String(ss).padStart(2, "0"); }
    return sec.toFixed(1);
  };

  const s = state.current;
  const g = game.current;
  if (!s || !g) {
    if (notFound.current) {
      return (
        <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Game not found</div>
          <div style={{ fontSize: 13.5, color: color.textMute, maxWidth: 360 }}>This game doesn't exist or is no longer available.</div>
          <button onClick={() => navigate("/")} style={{ padding: "10px 18px", borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 14 }}>Back to lobby</button>
        </main>
      );
    }
    return <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: color.textMute }}>Connecting to game…</main>;
  }

  const myTurn = !spectator && s.status === "active" && s.active === myColor;
  const interactive = myTurn && !promo.current;
  const checkSq = g.inCheck() ? g.findKing(g.turn) : -1;
  const isCz = (s.variant || "standard") === "crazyhouse";
  const getTargets = (sq: number) => {
    const ms = g!.legalMovesFrom(sq);
    const t = new Set(ms.map((m) => m.to));
    for (const m of ms) if (m.castle && m.rookFrom !== undefined) t.add(m.rookFrom); // king-takes-rook castle (960)
    return [...t];
  };
  const dropTargets = isCz && dropSel.current && myTurn ? g.legalMoves().filter((m) => m.drop === dropSel.current).map((m) => m.to) : [];

  function onMove(from: number, to: number) {
    const piece = g!.board[from];
    if (!piece) return;
    const rank = (to / 8) | 0;
    if (piece.toUpperCase() === "P" && (rank === 0 || rank === 7)) { promo.current = { from, to }; force(); return; }
    sock.current?.move(from, to);
  }
  function pickPromo(p: string) {
    if (!promo.current) return;
    const { from, to } = promo.current;
    promo.current = null;
    sock.current?.move(from, to, p);
    force();
  }

  const orientation = myColor === "w" ? "white" : "black";
  const bottomColor: Side = myColor;
  const topColor: Side = myColor === "w" ? "b" : "w";
  const nameOf = (c: Side) => (c === "w" ? s.white : s.black) || "—";

  const r = s.result;
  let resultTitle = "", resultReason = "";
  if (s.status === "over" && r) {
    const reasons: Record<string, string> = { checkmate: "by checkmate", time: "on time", resign: "by resignation", stalemate: "Stalemate", material: "Insufficient material", threefold: "Threefold repetition", fifty: "Fifty-move rule", agreement: "Draw by agreement", kingofthehill: "king reached the center", threecheck: "by three checks", racingkings: "king reached the 8th rank", antichess: "all pieces lost", horde: "the horde fell", atomic: "by explosion", draw: "Draw" };
    if (r.winner === null) resultTitle = "Draw";
    else resultTitle = r.winner === myColor ? "You won" : "You lost";
    resultReason = reasons[r.reason] || r.reason;
  }

  const cardStyle = (active: boolean): CSSProperties => ({ display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderRadius: 12, background: active ? "rgba(183,148,246,.07)" : color.surface, border: `1px solid ${active ? "rgba(183,148,246,.32)" : color.border}` });
  const clockStyle = (active: boolean, low: boolean): CSSProperties => ({ fontFamily: font.mono, fontSize: 26, fontWeight: 600, padding: "6px 14px", borderRadius: 10, minWidth: 92, textAlign: "center", background: active ? "#2b2b35" : color.surfaceAlt, color: low ? "#e87878" : active ? "#fff" : color.textMute, border: `1px solid ${active ? "rgba(183,148,246,.35)" : color.border}` });
  const PlayerCard = ({ c }: { c: Side }) => (
    <div style={cardStyle(s.status === "active" && s.active === c)}>
      <div style={{ width: 40, height: 40, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700, background: "linear-gradient(135deg,#2e2e38,#222229)", color: "#cdb8f5", border: `1px solid ${color.border}` }}>{(nameOf(c)[0] || "?").toUpperCase()}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(c)}{!spectator && c === myColor ? " (you)" : ""}</div>
      </div>
      <div style={clockStyle(s.status === "active" && s.active === c, liveClock(c) < 20000)}>{fmtClock(liveClock(c))}</div>
    </div>
  );

  // crazyhouse pocket bar (the human's is clickable to arm a drop)
  const PocketBar = ({ c }: { c: Side }) => {
    const pk: Record<string, number> = (g as any).pockets?.[c] || {};
    const clickable = !spectator && c === myColor && myTurn;
    const order = ["Q", "R", "B", "N", "P"];
    const empty = order.every((t) => !pk[t]);
    return (
      <div style={{ display: "flex", gap: 6, alignItems: "center", minHeight: 34, padding: "4px 10px", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 10 }}>
        {empty ? <span style={{ fontSize: 12, color: color.textMute }}>Pocket empty</span> : order.map((t) => pk[t] ? (
          <button key={t} disabled={!clickable} onClick={() => { dropSel.current = dropSel.current === t ? null : t; force(); }} style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 8, cursor: clickable ? "pointer" : "default", background: dropSel.current === t && clickable ? "rgba(183,148,246,.25)" : color.raised, border: `1px solid ${dropSel.current === t && clickable ? color.accent : color.border}` }}>
            <span style={{ fontSize: 19, lineHeight: 1, color: c === "w" ? "#f6f4ee" : "#2b2b31", WebkitTextStroke: c === "w" ? "1px #46474a" : "1px #08080a" }}>{GLYPH[t]}</span>
            <span style={{ fontSize: 12, fontFamily: font.mono, color: color.textDim }}>{pk[t]}</span>
          </button>
        ) : null)}
      </div>
    );
  };

  const rows = [];
  for (let i = 0; i < s.sans.length; i += 2) rows.push({ num: i / 2 + 1, w: s.sans[i], b: s.sans[i + 1] });

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 40px", width: "100%" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 22, width: "100%", maxWidth: 1100, alignItems: "flex-start", justifyContent: "center" }}>
        <section style={{ flex: "1 1 440px", minWidth: 300, maxWidth: "min(720px, calc(100vh - 222px))", display: "flex", flexDirection: "column", gap: 8 }}>
          <PlayerCard c={topColor} />
          {isCz && <PocketBar c={topColor} />}
          <InteractiveBoard
            board={g.board}
            orientation={orientation}
            interactive={interactive}
            humanColor={spectator ? null : myColor}
            humanTurn={myTurn}
            getTargets={getTargets}
            onMove={onMove}
            lastMove={s.lastMove}
            checkSquare={checkSq}
            dropSelected={isCz && myTurn ? dropSel.current : null}
            dropTargets={dropTargets}
            onDrop={(t, sq) => { dropSel.current = null; sock.current?.drop(t, sq); force(); }}
          >
            {promo.current && (
              <div onClick={() => { promo.current = null; force(); }} style={{ position: "absolute", inset: 0, background: "rgba(10,10,13,.6)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(3px)", zIndex: 25, borderRadius: 7 }}>
                <div style={{ background: "#23232c", border: `1px solid ${color.borderStrong}`, borderRadius: 16, padding: 18, display: "flex", gap: 8 }}>
                  {((s.variant === "antichess") ? ["Q", "R", "B", "N", "K"] : ["Q", "R", "B", "N"]).map((t) => (
                    <button key={t} onClick={(e) => { e.stopPropagation(); pickPromo(t); }} style={{ width: 54, height: 54, borderRadius: 12, background: "#2c2c36", border: `1px solid ${color.border}`, fontSize: 33, color: "#f3f1ec", WebkitTextStroke: "1.1px #4a4a4a" }}>{GLYPH[t]}</button>
                  ))}
                </div>
              </div>
            )}
            {s.status === "over" && r && (
              <div style={{ position: "absolute", inset: 0, background: "rgba(11,11,14,.72)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 25, borderRadius: 7, padding: 16 }}>
                <div style={{ background: "#1d1d25", border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: "26px", width: 280, textAlign: "center", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
                  <div style={{ fontSize: 24, fontWeight: 800 }}>{resultTitle}</div>
                  <div style={{ fontSize: 14, color: color.textDim, marginTop: 4 }}>{resultReason}</div>
                  {rated && ratingDelta.current && !spectator && (() => {
                    const d = myColor === "w" ? ratingDelta.current.white : ratingDelta.current.black;
                    return <div style={{ marginTop: 8, fontSize: 15, fontWeight: 700, fontFamily: font.mono, color: d > 0 ? "#a3c168" : d < 0 ? "#d98b80" : color.textDim }}>{d > 0 ? "+" : ""}{d} rating</div>;
                  })()}
                  <Link to="/" style={{ display: "block", marginTop: 18, height: 44, lineHeight: "44px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 15 }}>Back to lobby</Link>
                </div>
              </div>
            )}
          </InteractiveBoard>
          {isCz && <PocketBar c={bottomColor} />}
          <PlayerCard c={bottomColor} />
        </section>

        <aside style={{ flex: "0 1 320px", minWidth: 280, width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "12px 15px", borderBottom: `1px solid ${color.borderSoft}`, display: "flex", justifyContent: "space-between", fontSize: 13.5, fontWeight: 700 }}>
              <span>Live game · {s.tc}</span>
              <span style={{ color: color.textMute, fontWeight: 500, fontSize: 12.5 }}>{s.status === "active" ? "in progress" : s.status === "waiting" ? "waiting…" : "finished"}</span>
            </div>
            <div style={{ height: 220, overflowY: "auto", padding: "6px 10px" }}>
              {rows.length === 0 ? (
                <div style={{ padding: "22px 12px", textAlign: "center", color: "#5e5e68", fontSize: 13 }}>No moves yet.</div>
              ) : rows.map((row) => (
                <div key={row.num} style={{ display: "grid", gridTemplateColumns: "32px 1fr 1fr", fontSize: 13.5, fontFamily: font.mono, padding: "3px 0" }}>
                  <span style={{ color: "#5e5e68", textAlign: "right", paddingRight: 9 }}>{row.num}.</span>
                  <span>{row.w}</span>
                  <span>{row.b || ""}</span>
                </div>
              ))}
            </div>
          </div>

          {spectator ? (
            <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 11, padding: "11px 14px", fontSize: 13, color: color.textMute, textAlign: "center" }}>👁 Spectating · {s.spectators ?? 0} watching</div>
          ) : (
            <div style={{ display: "flex", gap: 8 }}>
              <button className="ocghost" onClick={() => sock.current?.offerDraw()} disabled={s.status !== "active"} style={{ flex: 1, height: 44, borderRadius: 11, background: s.drawOffer === topColor ? "rgba(183,148,246,.16)" : color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5 }}>{s.drawOffer === topColor ? "Draw offered" : "Offer draw"}</button>
              <button className="ocghost" onClick={() => sock.current?.resign()} disabled={s.status !== "active"} style={{ flex: 1, height: 44, borderRadius: 11, background: color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5 }}>Resign</button>
            </div>
          )}

          <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "11px 15px", borderBottom: `1px solid ${color.borderSoft}`, fontSize: 12.5, fontWeight: 600, color: color.textDim }}>Chat</div>
            <div style={{ height: 120, overflowY: "auto", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
              {chat.current.map((m, i) => (
                <div key={i} style={{ fontSize: 13 }}><span style={{ fontWeight: 600, color: color.accent }}>{m.name}</span><span style={{ color: "#c3c3cb" }}> {m.text}</span></div>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); const t = (chatField.current?.value || "").trim(); if (t) { sock.current?.chat(t); if (chatField.current) chatField.current.value = ""; } }} style={{ borderTop: `1px solid ${color.borderSoft}` }}>
              <input ref={chatField} placeholder="Say something…" maxLength={200} style={{ width: "100%", background: "transparent", border: "none", outline: "none", padding: "11px 14px", fontSize: 13, color: color.text }} />
            </form>
          </div>
        </aside>
      </div>

      {toast.current && (
        <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: "rgba(200,90,80,.92)", color: "#fff", padding: "10px 18px", borderRadius: 10, fontSize: 13.5, fontWeight: 600, zIndex: 70 }}>{toast.current}</div>
      )}
    </main>
  );
}
