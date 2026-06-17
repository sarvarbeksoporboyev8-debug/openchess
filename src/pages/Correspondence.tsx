// Correspondence — async, turn-based daily games. Backend-driven: your games
// (your move / waiting), open challenges to accept, a new-game creator, and a
// play view (InteractiveBoard) that posts server-validated moves.
import { CSSProperties, useEffect, useRef, useState } from "react";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { color, font, gradient } from "../theme/tokens";

const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14 };
const ago = (ts: number) => {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
};

export default function Correspondence() {
  const { user } = useSession();
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);

  const [mine, setMine] = useState<any[]>([]);
  const [open, setOpen] = useState<any[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(3);
  const [cColor, setCColor] = useState("random");

  const game = useRef<InstanceType<typeof ChessGame> | null>(null);
  const view = useRef<any>(null); // current game view from server
  const note = useRef<string>(""); // transient error/status message
  const flash = (m: string) => { note.current = m; refresh(); setTimeout(() => { note.current = ""; refresh(); }, 2500); };

  const loadLists = () => {
    api.corrOpen().then((r) => setOpen(r.games)).catch(() => {});
    if (user) api.corrGames().then((r) => setMine(r.games)).catch(() => {});
  };
  useEffect(() => { loadLists(); /* eslint-disable-next-line */ }, [user]);

  const openGame = async (id: number) => {
    setOpenId(id);
    view.current = null;
    game.current = null;
    refresh();
    try {
      const { game: g, moves } = await api.corrGame(id);
      const cg = new ChessGame();
      for (const m of moves) cg.move(m.from, m.to, m.promo ? m.promo.toUpperCase() : null);
      game.current = cg;
      view.current = g;
      refresh();
    } catch {}
  };
  const backList = () => { setOpenId(null); view.current = null; game.current = null; loadLists(); };

  const newGame = async () => {
    if (!user) return;
    setBusy(true);
    try { await api.corrNew({ daysPerMove: days, color: cColor }); loadLists(); }
    finally { setBusy(false); }
  };
  const accept = async (id: number) => {
    if (!user) return;
    try { await api.corrAccept(id); await openGame(id); } catch (e: any) { flash(e?.message || "Couldn't accept"); }
  };
  const resign = async () => {
    if (openId == null) return;
    try { await api.corrResign(openId); backList(); } catch (e: any) { flash(e?.message || "Resign failed"); }
  };
  const cancelChallenge = async (id: number) => {
    try { await api.corrCancel(id); loadLists(); } catch (e: any) { flash(e?.message || "Cancel failed"); }
  };

  const getTargets = (sq: number) => game.current!.legalMovesFrom(sq).map((m) => m.to);
  const onMove = async (from: number, to: number) => {
    const g = game.current!;
    const piece = g.board[from];
    const rank = (to / 8) | 0;
    const promo = piece && piece.toUpperCase() === "P" && (rank === 0 || rank === 7) ? "Q" : undefined;
    // optimistic: apply locally, then confirm with the server (reload on response)
    try {
      const res = await api.corrMove(openId!, from, to, promo);
      if (res.ok) await openGame(openId!);
    } catch (e: any) { flash(e?.message || "Move rejected"); await openGame(openId!); }
  };

  // ---- game view ----
  if (openId != null) {
    const g = game.current;
    const v = view.current;
    return (
      <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 40px", width: "100%" }}>
        <div style={{ width: "100%", maxWidth: 1000 }}>
          <button onClick={backList} style={{ fontSize: 13, color: color.textDim, marginBottom: 14 }}>← All correspondence games</button>
          {!g || !v ? (
            <div style={{ color: color.textMute }}>Loading…</div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start", justifyContent: "center" }}>
              <section style={{ flex: "1 1 440px", minWidth: 300, maxWidth: "min(640px, calc(100vh - 180px))" }}>
                <InteractiveBoard
                  board={g.board}
                  orientation={v.myColor === "b" ? "black" : "white"}
                  interactive={v.yourTurn}
                  humanColor={v.myColor}
                  humanTurn={v.yourTurn}
                  getTargets={getTargets}
                  onMove={onMove}
                  checkSquare={g.inCheck() ? g.findKing(g.turn) : -1}
                />
              </section>
              <aside style={{ flex: "0 1 320px", minWidth: 280, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ ...card, padding: "14px 16px" }}>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{v.white || "—"} vs {v.black || "—"}</div>
                  <div style={{ fontSize: 12.5, color: color.textMute, fontFamily: font.mono, marginTop: 3 }}>{v.daysPerMove} days/move · {v.rated ? "Rated" : "Casual"}</div>
                  <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 10, background: color.inset, fontSize: 14, fontWeight: 600, color: v.status === "finished" ? color.textDim : v.yourTurn ? "#86a25e" : color.gold }}>
                    {v.status === "finished" ? `Game over — ${v.result === "1/2-1/2" ? "draw" : v.result === "1-0" ? "White wins" : "Black wins"}` : v.yourTurn ? "Your move" : "Waiting for opponent…"}
                  </div>
                  {v.status === "active" && v.myColor && (
                    <button onClick={resign} style={{ marginTop: 10, width: "100%", height: 38, borderRadius: 9, background: color.inset, border: `1px solid ${color.border}`, color: color.textDim, fontWeight: 700, fontSize: 13 }}>Resign</button>
                  )}
                  {note.current && <div style={{ marginTop: 10, fontSize: 12.5, color: color.gold }}>{note.current}</div>}
                </div>
              </aside>
            </div>
          )}
        </div>
      </main>
    );
  }

  // ---- list view ----
  const yourMove = mine.filter((g) => g.status === "active" && g.yourTurn);
  const waiting = mine.filter((g) => g.status === "active" && !g.yourTurn);
  const finished = mine.filter((g) => g.status === "finished");

  const GameRow = ({ g }: { g: any }) => (
    <button onClick={() => openGame(g.id)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: `1px solid rgba(255,255,255,.03)` }}>
      <span style={{ width: 8, height: 8, borderRadius: 2, background: g.status === "finished" ? "#8a8a94" : g.yourTurn ? "#86a25e" : color.gold, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>vs {g.myColor === "w" ? g.black : g.white}</div>
        <div style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono }}>{g.myColor === "w" ? "White" : "Black"} · {g.daysPerMove}d/move · {ago(g.lastMoveAt)}</div>
      </div>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: g.status === "finished" ? color.textMute : g.yourTurn ? "#86a25e" : color.gold }}>{g.status === "finished" ? (g.result === "1/2-1/2" ? "½–½" : (g.result === "1-0") === (g.myColor === "w") ? "Won" : "Lost") : g.yourTurn ? "Your move" : "Their move"}</span>
    </button>
  );

  const Section = ({ title, list }: { title: string; list: any[] }) =>
    list.length === 0 ? null : (
      <div style={card}>
        <div style={{ padding: "12px 16px", fontSize: 14, fontWeight: 700, borderBottom: `1px solid ${color.borderSoft}` }}>{title} <span style={{ color: color.textMute, fontWeight: 500 }}>{list.length}</span></div>
        {list.map((g) => <GameRow key={g.id} g={g} />)}
      </div>
    );

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 900, display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <section style={{ flex: "2 1 440px", minWidth: 300, display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 25, fontWeight: 800, letterSpacing: "-.02em" }}>Correspondence</h1>
            <p style={{ margin: "5px 0 0", fontSize: 14, color: color.textMute }}>Play at your own pace — days per move. Make a move whenever you like; we'll keep the game.</p>
          </div>
          {!user && <div style={{ ...card, padding: "16px", color: color.textMute, fontSize: 14 }}>Sign in to start correspondence games.</div>}
          {user && yourMove.length === 0 && waiting.length === 0 && finished.length === 0 && (
            <div style={{ ...card, padding: "16px", color: color.textFaint, fontSize: 14 }}>No correspondence games yet — create a challenge or accept an open one.</div>
          )}
          <Section title="Your move" list={yourMove} />
          <Section title="Waiting on opponent" list={waiting} />
          <Section title="Finished" list={finished} />
        </section>

        <aside style={{ flex: "1 1 280px", minWidth: 260, display: "flex", flexDirection: "column", gap: 16 }}>
          {user && (
            <div style={{ ...card, padding: "16px 17px" }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>New game</div>
              <div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 6 }}>Days per move</div>
              <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
                {[1, 2, 3, 5, 7].map((d) => <button key={d} onClick={() => setDays(d)} style={{ flex: 1, height: 38, borderRadius: 9, fontSize: 13, fontWeight: 600, background: days === d ? color.accent : color.inset, color: days === d ? color.accentInk : color.textDim, border: `1px solid ${color.border}` }}>{d}</button>)}
              </div>
              <div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 6 }}>Your color</div>
              <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
                {[["random", "Random"], ["white", "White"], ["black", "Black"]].map(([v, l]) => <button key={v} onClick={() => setCColor(v)} style={{ flex: 1, height: 38, borderRadius: 9, fontSize: 13, fontWeight: 600, background: cColor === v ? color.accent : color.inset, color: cColor === v ? color.accentInk : color.textDim, border: `1px solid ${color.border}` }}>{l}</button>)}
              </div>
              <button onClick={newGame} disabled={busy} style={{ width: "100%", height: 44, borderRadius: 11, background: gradient.accent, color: color.accentInk, fontWeight: 800, fontSize: 14.5, opacity: busy ? 0.6 : 1 }}>Create challenge</button>
            </div>
          )}
          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", fontSize: 14, fontWeight: 700, borderBottom: `1px solid ${color.borderSoft}` }}>Open challenges <span style={{ color: color.textMute, fontWeight: 500 }}>{open.length}</span></div>
            {open.length === 0 ? (
              <div style={{ padding: "16px", color: color.textFaint, fontSize: 13.5 }}>No open challenges.</div>
            ) : open.map((g) => (
              <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 16px", borderBottom: `1px solid rgba(255,255,255,.03)` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{g.white_name || g.black_name}</div>
                  <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono }}>{g.days_per_move}d/move · {g.rated ? "Rated" : "Casual"}</div>
                </div>
                {user && !g.mine && <button onClick={() => accept(g.id)} style={{ padding: "7px 14px", borderRadius: 9, background: gradient.accent, color: color.accentInk, fontWeight: 700, fontSize: 12.5 }}>Accept</button>}
                {user && g.mine && <button onClick={() => cancelChallenge(g.id)} style={{ padding: "7px 14px", borderRadius: 9, background: color.inset, border: `1px solid ${color.border}`, color: color.textDim, fontWeight: 700, fontSize: 12.5 }}>Cancel</button>}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
