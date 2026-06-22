// Broadcasts — real PGN relays only (list, create, live multi-board detail).
// (Previously a demo with canned Tata Steel/Carlsen boards + a mock Simuls tab.)
import { CSSProperties, useEffect, useState } from "react";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { color } from "../theme/tokens";

function pgnToFen(pgn: string): { fen: string; last: { from: string; to: string } } {
  const g = new ChessGame();
  const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));
  let last = { from: "", to: "" };
  const toks = (pgn || "").replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\d+\.(\.\.)?/g, " ").replace(/[+#!?]/g, "").replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, " ").split(/\s+/).filter(Boolean);
  for (const t of toks) {
    const L = g.legalMoves();
    const m = L.find((x) => g.sanFor(x, L).replace(/[+#]/g, "") === t);
    if (!m) break;
    g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
    last = { from: alg(m.from), to: alg(m.to) };
  }
  return { fen: g.fen(), last };
}

const cardBg: CSSProperties = { background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14 };
const inp: CSSProperties = { flex: 1, minWidth: 0, height: 40, background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 9, padding: "0 12px", fontSize: 13, color: "#ececee", outline: "none" };

export default function Broadcasts() {
  const { user } = useSession();
  const [realBcs, setRealBcs] = useState<any[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [openBc, setOpenBc] = useState<{ broadcast: any; games: any[] } | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [relay, setRelay] = useState({ round: 1, boardNo: 1, white: "", black: "", result: "*", pgn: "" });

  const loadList = () => api.broadcasts().then((r) => setRealBcs(r.broadcasts)).catch(() => {});
  useEffect(() => { loadList(); }, []);
  // live-refresh the open broadcast's boards
  useEffect(() => {
    if (openId == null) { setOpenBc(null); return; }
    let alive = true;
    const load = () => api.broadcast(openId).then((d) => { if (alive) setOpenBc(d); }).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [openId]);

  const createRealBc = async () => {
    if (!user || !newName.trim()) return;
    try { const { id } = await api.createBroadcast(newName.trim(), newDesc.trim()); setCreating(false); setNewName(""); setNewDesc(""); await loadList(); setOpenId(id); } catch {}
  };
  const pushRelay = async () => {
    if (openId == null) return;
    try { await api.pushBroadcastGame(openId, relay); api.broadcast(openId).then(setOpenBc).catch(() => {}); } catch {}
  };

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "20px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1100 }}>
        {openId == null ? (
          <>
            <div style={{ marginBottom: 16 }}>
              <h1 style={{ margin: 0, fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>Broadcasts</h1>
              <p style={{ margin: "4px 0 0", fontSize: 13.5, color: color.textMute }}>Relay games live, move by move.</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} /> Live broadcasts</div>
              {user && <button onClick={() => setCreating((v) => !v)} style={{ padding: "7px 14px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 12.5 }}>{creating ? "Cancel" : "＋ New broadcast"}</button>}
            </div>
            {creating && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14, ...cardBg, padding: 14, maxWidth: 520 }}>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Broadcast name" style={inp} />
                <input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Description (optional)" style={inp} />
                <button onClick={createRealBc} style={{ height: 42, borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800 }}>Create broadcast</button>
              </div>
            )}
            {realBcs.length === 0 ? (
              <div style={{ ...cardBg, padding: "18px 16px", color: color.textMute, fontSize: 13.5 }}>No live broadcasts yet{user ? " — create one to relay games." : " — sign in to create one."}</div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 10 }}>
                {realBcs.map((b) => (
                  <button key={b.id} onClick={() => setOpenId(b.id)} className="occard" style={{ textAlign: "left", ...cardBg, padding: "14px 16px" }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700 }}>{b.name}</div>
                    <div style={{ fontSize: 12, color: color.textMute, marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.description || "—"}</div>
                    <div style={{ fontSize: 11.5, color: "#6a6a74", fontFamily: '"Geist Mono",monospace', marginTop: 6 }}>{b.games} boards · by {b.owner_name}</div>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div>
            <button onClick={() => setOpenId(null)} style={{ fontSize: 13, color: color.textMute, marginBottom: 12 }}>← All broadcasts</button>
            {!openBc ? <div style={{ color: color.textMute }}>Loading…</div> : (
              <>
                <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-.02em" }}>{openBc.broadcast.name}</div>
                <div style={{ fontSize: 13, color: color.textMute, marginBottom: 14 }}>{openBc.broadcast.description}</div>
                {openBc.games.length === 0 ? (
                  <div style={{ color: color.textMute, fontSize: 13.5 }}>No boards relayed yet.</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 14 }}>
                    {openBc.games.map((g) => { const p = pgnToFen(g.pgn); return (
                      <div key={g.round + "-" + g.board_no} style={{ ...cardBg, overflow: "hidden" }}>
                        <div style={{ padding: "8px 11px", fontSize: 12, display: "flex", justifyContent: "space-between" }}><span style={{ fontWeight: 600 }}>{g.black}</span><span style={{ color: color.textMute, fontFamily: '"Geist Mono",monospace' }}>{g.result}</span></div>
                        <Board fen={p.fen} lastFrom={p.last.from || null} lastTo={p.last.to || null} />
                        <div style={{ padding: "8px 11px", fontSize: 12, fontWeight: 600 }}>{g.white}</div>
                      </div> ); })}
                  </div>
                )}
                {user && openBc.broadcast.owner_id === user.id && (
                  <div style={{ marginTop: 16, ...cardBg, padding: 14, maxWidth: 580 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Relay a board (you own this broadcast)</div>
                    <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                      <input type="number" value={relay.round} onChange={(e) => setRelay({ ...relay, round: +e.target.value })} placeholder="Round" style={{ ...inp, flex: "0 0 70px" }} />
                      <input type="number" value={relay.boardNo} onChange={(e) => setRelay({ ...relay, boardNo: +e.target.value })} placeholder="Board" style={{ ...inp, flex: "0 0 70px" }} />
                      <input value={relay.white} onChange={(e) => setRelay({ ...relay, white: e.target.value })} placeholder="White" style={inp} />
                      <input value={relay.black} onChange={(e) => setRelay({ ...relay, black: e.target.value })} placeholder="Black" style={inp} />
                    </div>
                    <textarea value={relay.pgn} onChange={(e) => setRelay({ ...relay, pgn: e.target.value })} placeholder="PGN moves — 1. e4 e5 2. Nf3 ..." style={{ width: "100%", minHeight: 60, background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 9, padding: "8px 12px", fontSize: 12.5, color: "#cfcfd6", outline: "none", fontFamily: '"Geist Mono",monospace', resize: "vertical" }} />
                    <button onClick={pushRelay} style={{ marginTop: 8, height: 40, padding: "0 18px", borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 13 }}>Push update</button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
