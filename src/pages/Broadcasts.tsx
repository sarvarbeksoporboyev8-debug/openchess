// Broadcasts / Simuls — ported from Broadcasts.dc.html.
// Relay viewer: tournaments relayed live (board grid + games list) plus
// simultaneous exhibitions. MiniBoards step through SAN lines on a timer.
// DCLogic class -> function component; renderVals data kept verbatim.
import { CSSProperties, useEffect, useReducer, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

// replay a PGN/SAN string to its final position FEN (for relayed boards)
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

interface Frame { fen: string; from: string; to: string }

const LINES: string[][] = [
  ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3", "Be6", "f3", "Be7", "Qd2", "O-O", "O-O-O", "Nbd7", "g4", "b5", "g5", "b4"],
  ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4", "e3", "O-O", "Bd3", "d5", "Nf3", "c5", "O-O", "dxc4", "Bxc4", "cxd4", "exd4", "b6"],
  ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7", "Re1", "b5", "Bb3", "d6", "c3", "O-O", "h3", "Na5", "Bc2", "c5", "d4"],
  ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "Nc3", "dxc4", "a4", "Bf5", "e3", "e6", "Bxc4", "Bb4", "O-O", "O-O"],
  ["c4", "e5", "Nc3", "Nf6", "Nf3", "Nc6", "g3", "d5", "cxd5", "Nxd5", "Bg2", "Nb6", "O-O", "Be7", "d3", "O-O"],
  ["e4", "e6", "d4", "d5", "Nd2", "Nf6", "e5", "Nfd7", "Bd3", "c5", "c3", "Nc6", "Ne2", "cxd4", "cxd4", "f6"],
  ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be2", "e5", "O-O", "Nc6", "d5", "Ne7"],
  ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5", "Ng3", "Bg6", "h4", "h6", "Nf3", "Nd7", "h5", "Bh7"],
];

const GAME_META: [string, number, string, number][] = [
  ["Carlsen, M.", 2839, "Nepomniachtchi, I.", 2792],
  ["Nakamura, H.", 2802, "Caruana, F.", 2805],
  ["Firouzja, A.", 2777, "Ding, L.", 2780],
  ["Gukesh, D.", 2763, "Praggnanandhaa, R.", 2747],
  ["Abdusattorov, N.", 2766, "Erigaisi, A.", 2755],
  ["Vachier-Lagrave, M.", 2732, "Giri, A.", 2749],
];

// [name, subtitle, status, dates, roundInfo, cta, round]
const BC_DATA: [string, string, string, string, string, string, number][] = [
  ["Tata Steel Masters", "Wijk aan Zee · Round 9 of 13", "live", "Jan 13–28", "Round 9 live now", "Watch", 9],
  ["FIDE Grand Prix", "Berlin · Quarterfinals", "live", "Mar 2–10", "QF · 4 games live", "Watch", 3],
  ["Norway Chess", "Stavanger · Round 5", "soon", "May 26–Jun 6", "Starts in 2 days", "Preview", 5],
  ["Candidates Tournament", "Toronto · Round 14", "done", "Apr 3–22", "Final standings", "Replay", 14],
  ["Grand Chess Tour Final", "Sao Paulo · Day 3", "live", "Nov 8–14", "Rapid & blitz live", "Watch", 0],
];

// [host, hostInitial, hostBg, hostRating, title, desc, status, filled, total, tc, cta]
const SIM_DATA: [string, string, string, number, string, string, string, number, number, string, string][] = [
  ["GM_Polgar", "JP", "#bda1f7", 2675, "Grandmaster", "Taking on 20 club players. Come test your skills against a legend!", "live", 14, 20, "5+5", "Watch"],
  ["IM_Sasha", "IS", "#86a25e", 2480, "Intl. Master", "Beginner-friendly simul. All ratings welcome — a great way to learn.", "open", 6, 15, "10+0", "Join"],
  ["coach_diaz", "CD", "#6fa0c8", 2310, "FIDE Master", "Themed simul: everyone plays the Sicilian. Bring your theory!", "open", 9, 12, "8+3", "Join"],
  ["the_professor", "TP", "#d8a35e", 2698, "Grandmaster", "Clock simul, GM gives knight odds on the bottom four boards.", "soon", 0, 16, "15+10", "Preview"],
];

const OPP_NAMES = ["woodpusher_22", "caro_kann_kid", "gambit_grace", "the_fish_eater", "en_passant_ed", "rook_n_roll", "silent_bishop", "miss_scholar"];

function applySan(g: InstanceType<typeof ChessGame>, san: string) {
  const clean = san.replace(/[+#]/g, "");
  const legal = g.legalMoves();
  for (const m of legal) {
    if (g.sanFor(m, legal).replace(/[+#]/g, "") === clean) return g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  }
  return null;
}

function buildLineFrames(line: string[]): Frame[] {
  const g = new ChessGame();
  const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));
  const frames: Frame[] = [{ fen: g.fen(), from: "", to: "" }];
  for (const san of line) {
    const res = applySan(g, san);
    if (!res) break;
    frames.push({ fen: g.fen(), from: alg(res.from), to: alg(res.to) });
  }
  return frames;
}

const statusChip = (st: string): { label: string; style: CSSProperties } => {
  const map: Record<string, [string, string, string]> = {
    live: ["LIVE", "#e8746e", "rgba(232,116,110,.14)"],
    soon: ["SOON", "#d8c46a", "rgba(216,196,106,.14)"],
    done: ["FINISHED", "#8a8a94", "rgba(255,255,255,.06)"],
  };
  const [t, c, bg] = map[st];
  return { label: t, style: { fontSize: 10, fontWeight: 700, letterSpacing: ".04em", color: c, background: bg, borderRadius: 5, padding: "3px 7px" } };
};

const simChip = (st: string): { status: string; statusStyle: CSSProperties } => {
  const map: Record<string, [string, string, string]> = {
    live: ["LIVE", "#e8746e", "rgba(232,116,110,.14)"],
    open: ["OPEN", "#86a25e", "rgba(124,140,94,.16)"],
    soon: ["SOON", "#d8c46a", "rgba(216,196,106,.14)"],
  };
  const [t, c, bg] = map[st];
  return { status: t, statusStyle: { fontSize: 10, fontWeight: 700, letterSpacing: ".04em", color: c, background: bg, borderRadius: 5, padding: "3px 7px" } };
};

const clockStyle = (low: boolean): CSSProperties => ({ fontFamily: '"Geist Mono",monospace', fontSize: 12.5, fontWeight: 600, color: low ? "#e8746e" : "#cfcfd6" });

const evalFor = (i: number) => { const vals = ["+0.3", "−0.5", "+1.2", "=", "+0.7", "−0.2"]; return vals[i % vals.length]; };

const fmt = (s: number) => { const m = (Math.max(0, s) / 60) | 0, ss = Math.max(0, s) % 60; return m + ":" + String(ss).padStart(2, "0"); };

export default function Broadcasts() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;

  // real (backend) broadcasts
  const [realBcs, setRealBcs] = useState<any[]>([]);
  const [openBc, setOpenBc] = useState<{ broadcast: any; games: any[] } | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [relay, setRelay] = useState({ round: 1, boardNo: 1, white: "", black: "", result: "*", pgn: "" });
  const loadRealBcs = () => api.broadcasts().then((r) => setRealBcs(r.broadcasts)).catch(() => {});
  useEffect(() => { loadRealBcs(); }, []);
  const openRealBc = (id: number) => api.broadcast(id).then(setOpenBc).catch(() => {});
  const createRealBc = async () => {
    if (!user || !newName.trim()) return;
    try { const { id } = await api.createBroadcast(newName.trim(), newDesc.trim()); setCreating(false); setNewName(""); setNewDesc(""); await loadRealBcs(); openRealBc(id); } catch {}
  };
  const pushRelay = async () => {
    if (!openBc) return;
    try { await api.pushBroadcastGame(openBc.broadcast.id, relay); openRealBc(openBc.broadcast.id); } catch {}
  };
  const inp: CSSProperties = { flex: 1, minWidth: 0, height: 40, background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 9, padding: "0 12px", fontSize: 13, color: "#ececee", outline: "none", fontFamily: '"Hanken Grotesk",sans-serif' };

  const [tab, setTab] = useState<"broadcasts" | "simuls">("broadcasts");
  const [view, setView] = useState<"list" | "bdetail" | "sdetail">("list");
  const [broadcastId, setBroadcastId] = useState(0);
  const [simulId, setSimulId] = useState(0);
  const [roundIdx, setRoundIdx] = useState(2);
  const [joined, setJoined] = useState(false);

  // frequently-mutating relay state -> refs + force render
  const lineFrames = useRef<Frame[][]>([]);
  const idx = useRef<number[]>([]);
  const clocks = useRef<{ w: number; b: number }[]>([]);

  useEffect(() => {
    lineFrames.current = LINES.map(buildLineFrames);
    idx.current = LINES.map((_, i) => (i * 3) % 10);
    clocks.current = GAME_META.map(() => ({ w: 1800 + ((Math.random() * 600) | 0), b: 1800 + ((Math.random() * 600) | 0) }));
    refresh();
    const timer = setInterval(() => {
      if (!lineFrames.current.length) return;
      idx.current = idx.current.map((v, i) => (v + 1) % lineFrames.current[i % lineFrames.current.length].length);
      for (const c of clocks.current) { c.w = Math.max(0, c.w - 1); c.b = Math.max(0, c.b - 1); }
      refresh();
    }, 1400);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeTab = (t: "broadcasts" | "simuls") => { setTab(t); setView("list"); };
  const openBroadcast = (i: number) => { setView("bdetail"); setBroadcastId(i); };
  const openFeatured = () => openBroadcast(0);
  const openSimul = (i: number) => { setView("sdetail"); setSimulId(i); setJoined(false); };
  const backList = () => setView("list");
  const toggleJoin = () => setJoined((v) => !v);

  const ready = lineFrames.current.length > 0;
  const fr = (i: number): Frame => ready ? lineFrames.current[i % lineFrames.current.length][idx.current[i % idx.current.length]] : { fen: START_FEN, from: "", to: "" };
  const f0 = fr(0);

  const isBroadcastList = tab === "broadcasts" && view === "list";
  const isBroadcastDetail = tab === "broadcasts" && view === "bdetail";
  const isSimulList = tab === "simuls" && view === "list";
  const isSimulDetail = tab === "simuls" && view === "sdetail";

  const tabsData: ["broadcasts" | "simuls", string][] = [["broadcasts", "Broadcasts"], ["simuls", "Simuls"]];

  // featured
  const feat = { name: "Tata Steel Masters", subtitle: "Wijk aan Zee, Netherlands · the year's first super-tournament", round: 9, games: 7, viewers: "24.6k", fen: f0.fen, from: f0.from, to: f0.to };

  // broadcast detail
  const bdName = BC_DATA[broadcastId] ? BC_DATA[broadcastId][0] : "Tata Steel Masters";
  const detail = { name: bdName, subtitle: BC_DATA[broadcastId] ? BC_DATA[broadcastId][1] : "" };

  // simul detail
  const sd = SIM_DATA[simulId] || SIM_DATA[0];
  const simul = { host: sd[0], hostInitial: sd[1], hostBg: sd[2], hostRating: sd[3], title: sd[4], total: sd[8], tc: sd[9], wins: 3, draws: 2, losses: 1 };

  const joinStyle: CSSProperties = { height: 44, padding: "0 22px", borderRadius: 12, fontWeight: 800, fontSize: 14, background: joined ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: joined ? "#c3c3cb" : "#1a1024", border: joined ? "1px solid rgba(255,255,255,.08)" : "none", cursor: "pointer" };

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "20px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1180 }}>

        <div style={{ display: "flex", gap: 4, marginBottom: 20, borderBottom: "1px solid rgba(255,255,255,.06)" }}>
          {tabsData.map(([m, label]) => (
            <button key={m} className="octab" onClick={() => changeTab(m)} style={{ padding: "11px 16px", fontSize: 14.5, fontWeight: 600, color: tab === m ? "#ececee" : "#8a8a94", borderBottom: "2px solid " + (tab === m ? "#bda1f7" : "transparent"), marginBottom: -1 }}>{label}</button>
          ))}
        </div>

        {/* BROADCAST LIST */}
        {tab === "broadcasts" && (
          <div style={{ marginBottom: 22 }}>
            {!openBc ? (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: "-.01em", display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} /> Live broadcasts</div>
                  {user && <button onClick={() => setCreating((v) => !v)} style={{ padding: "7px 14px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 12.5 }}>{creating ? "Cancel" : "＋ New broadcast"}</button>}
                </div>
                {creating && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 12, padding: 14, maxWidth: 520 }}>
                    <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Broadcast name" style={inp} />
                    <input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Description (optional)" style={inp} />
                    <button onClick={createRealBc} style={{ height: 42, borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800 }}>Create broadcast</button>
                  </div>
                )}
                {realBcs.length === 0 ? (
                  <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 12, padding: "16px", color: "#8a8a94", fontSize: 13.5 }}>No live broadcasts yet{user ? " — create one to relay games." : " — sign in to create one."}</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 10 }}>
                    {realBcs.map((b) => (
                      <button key={b.id} onClick={() => openRealBc(b.id)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: "14px 16px" }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700 }}>{b.name}</div>
                        <div style={{ fontSize: 12, color: "#8a8a94", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.description || "—"}</div>
                        <div style={{ fontSize: 11.5, color: "#6a6a74", fontFamily: '"Geist Mono",monospace', marginTop: 6 }}>{b.games} boards · by {b.owner_name}</div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div>
                <button onClick={() => setOpenBc(null)} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 12 }}>← Live broadcasts</button>
                <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-.02em" }}>{openBc.broadcast.name}</div>
                <div style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 14 }}>{openBc.broadcast.description}</div>
                {openBc.games.length === 0 ? (
                  <div style={{ color: "#8a8a94", fontSize: 13.5 }}>No boards relayed yet.</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 14 }}>
                    {openBc.games.map((g) => { const p = pgnToFen(g.pgn); return (
                      <div key={g.round + "-" + g.board_no} style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 12, overflow: "hidden" }}>
                        <div style={{ padding: "8px 11px", fontSize: 12, display: "flex", justifyContent: "space-between" }}><span style={{ fontWeight: 600 }}>{g.black}</span><span style={{ color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{g.result}</span></div>
                        <Board fen={p.fen} lastFrom={p.last.from || null} lastTo={p.last.to || null} />
                        <div style={{ padding: "8px 11px", fontSize: 12, fontWeight: 600 }}>{g.white}</div>
                      </div> ); })}
                  </div>
                )}
                {user && openBc.broadcast.owner_id === user.id && (
                  <div style={{ marginTop: 16, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 12, padding: 14, maxWidth: 580 }}>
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
              </div>
            )}
          </div>
        )}

        {isBroadcastList && (
          <>
            <div style={{ marginBottom: 18 }}>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>Broadcasts</h1>
              <p style={{ margin: "4px 0 0", fontSize: 14, color: "#9a9aa6" }}>Follow the world's top tournaments, relayed live move by move.</p>
            </div>
            <div onClick={openFeatured} className="occard" style={{ cursor: "pointer", background: "linear-gradient(120deg,#241c33,#1a1a21)", border: "1px solid rgba(183,148,246,.24)", borderRadius: 18, padding: 20, display: "flex", flexWrap: "wrap", gap: 20, alignItems: "center", marginBottom: 18 }}>
              <div style={{ flex: "0 0 130px", width: 130 }}><Board fen={feat.fen} lastFrom={feat.from} lastTo={feat.to} /></div>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 7 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: "#e8746e", letterSpacing: ".04em" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} />LIVE</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#bda1f7", background: "rgba(183,148,246,.14)", borderRadius: 5, padding: "3px 8px" }}>FEATURED</span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>{feat.name}</div>
                <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 3 }}>{feat.subtitle}</div>
                <div style={{ fontSize: 13, color: "#c3c3cb", marginTop: 9 }}>Round {feat.round} · {feat.games} games live · <span style={{ color: "#86a25e", fontWeight: 600 }}>{feat.viewers} watching</span></div>
              </div>
              <button onClick={(e) => { e.stopPropagation(); openFeatured(); }} style={{ height: 46, padding: "0 24px", borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15, cursor: "pointer" }}>Watch live</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 14 }}>
              {BC_DATA.map(([name, subtitle, st, dates, roundInfo, cta], i) => {
                const chip = statusChip(st);
                return (
                  <button key={i} onClick={() => openBroadcast(i)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 15, padding: 16, display: "flex", flexDirection: "column", gap: 11, cursor: "pointer" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}><span style={chip.style}>{chip.label}</span><span style={{ fontSize: 11.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{dates}</span></div>
                    <div><div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.25 }}>{name}</div><div style={{ fontSize: 12.5, color: "#9a9aa6", marginTop: 3 }}>{subtitle}</div></div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,.05)", paddingTop: 9 }}><span style={{ fontSize: 11.5, color: "#8a8a94" }}>{roundInfo}</span><span style={{ fontSize: 12.5, fontWeight: 700, color: "#bda1f7" }}>{cta} →</span></div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* BROADCAST DETAIL */}
        {isBroadcastDetail && (
          <>
            <button onClick={backList} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 14, cursor: "pointer" }}>← All broadcasts</button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", marginBottom: 18 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: "#e8746e", letterSpacing: ".04em" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} />LIVE</span>
                  <h1 style={{ margin: 0, fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>{detail.name}</h1>
                </div>
                <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 3 }}>{detail.subtitle}</div>
              </div>
              <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[7, 8, 9].map((nn) => (
                  <button key={nn} onClick={() => setRoundIdx(nn)} style={{ fontSize: 12.5, fontWeight: 600, padding: "7px 13px", borderRadius: 9, color: roundIdx === nn ? "#1a1024" : "#9a9aa6", background: roundIdx === nn ? "#bda1f7" : "#1c1c23", border: "1px solid rgba(255,255,255,.06)", cursor: "pointer" }}>Round {nn}</button>
                ))}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))", gap: 16 }}>
              {GAME_META.map((m, i) => {
                const f = fr(i);
                const c = clocks.current[i] || { w: 1800, b: 1800 };
                const ev = evalFor(i);
                const evalStyle: CSSProperties = { fontSize: 12, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: ev.startsWith("+") ? "#86a25e" : ev.startsWith("−") ? "#e0726a" : "#8a8a94" };
                return (
                  <a key={i} href="/analysis" onClick={(e) => { e.preventDefault(); navigate("/analysis"); }} className="ocgame" style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: 11, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}><div style={{ width: 9, height: 9, borderRadius: 2, background: "#2b2b31", border: "1px solid #555", flexShrink: 0 }} /><span style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m[2]}</span></div>
                      <span style={clockStyle(c.b < 60)}>{fmt(c.b)}</span>
                    </div>
                    <div style={{ width: "100%" }}><Board fen={f.fen} lastFrom={f.from} lastTo={f.to} /></div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}><div style={{ width: 9, height: 9, borderRadius: 2, background: "#f1efe8", border: "1px solid #aaa", flexShrink: 0 }} /><span style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m[0]}</span></div>
                      <span style={clockStyle(c.w < 60)}>{fmt(c.w)}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,.05)", paddingTop: 7 }}><span style={{ fontSize: 11, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>Board {i + 1}</span><span style={evalStyle}>{ev}</span></div>
                  </a>
                );
              })}
            </div>
          </>
        )}

        {/* SIMUL LIST */}
        {isSimulList && (
          <>
            <div style={{ marginBottom: 18 }}>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>Simultaneous exhibitions</h1>
              <p style={{ margin: "4px 0 0", fontSize: 14, color: "#9a9aa6" }}>One strong player takes on many opponents at once. Join a board and test yourself.</p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 14 }}>
              {SIM_DATA.map(([host, hostInitial, hostBg, hostRating, title, desc, st, filled, total, tc, cta], i) => {
                const chip = simChip(st);
                return (
                  <button key={i} onClick={() => openSimul(i)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 15, padding: 16, display: "flex", flexDirection: "column", gap: 12, cursor: "pointer" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ width: 46, height: 46, borderRadius: 12, background: hostBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 800, color: "#1a1024", flexShrink: 0 }}>{hostInitial}</div>
                      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 16, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{host}</div><div style={{ fontSize: 12.5, color: "#9a9aa6" }}><span style={{ fontFamily: '"Geist Mono",monospace' }}>{hostRating}</span> · {title}</div></div>
                      <span style={chip.statusStyle}>{chip.status}</span>
                    </div>
                    <div style={{ fontSize: 13.5, color: "#cfcfd6", lineHeight: 1.4 }}>{desc}</div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,.05)", paddingTop: 9 }}>
                      <span style={{ fontSize: 12, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{filled}/{total} boards · {tc}</span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: "#bda1f7" }}>{cta} →</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* SIMUL DETAIL */}
        {isSimulDetail && (
          <>
            <button onClick={backList} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 14, cursor: "pointer" }}>← All simuls</button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", background: "linear-gradient(120deg,#241c33,#1a1a21)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 18, padding: 20, marginBottom: 18 }}>
              <div style={{ width: 60, height: 60, borderRadius: 15, background: simul.hostBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 800, color: "#1a1024", flexShrink: 0 }}>{simul.hostInitial}</div>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}><span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: "#e8746e", letterSpacing: ".04em" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} />LIVE</span><span style={{ fontSize: 21, fontWeight: 800 }}>{simul.host}'s simul</span></div>
                <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 3 }}>{simul.hostRating} · {simul.title} · playing {simul.total} boards · {simul.tc}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <div style={{ textAlign: "center" }}><div style={{ fontSize: 11, color: "#8a8a94" }}>Score</div><div style={{ fontSize: 18, fontWeight: 800, fontFamily: '"Geist Mono",monospace' }}><span style={{ color: "#86a25e" }}>{simul.wins}</span>/<span style={{ color: "#8a8a94" }}>{simul.draws}</span>/<span style={{ color: "#e0726a" }}>{simul.losses}</span></div></div>
                <button onClick={toggleJoin} style={joinStyle}>{joined ? "✓ Joined board" : "Join a board"}</button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(190px,1fr))", gap: 14 }}>
              {OPP_NAMES.map((opponent, i) => {
                const f = fr(i + 1);
                const done = i < 1 ? "1-0" : i === 1 ? "½-½" : "";
                const hostTurn = i % 2 === 0;
                const border = done === "1-0" ? "rgba(124,140,94,.25)" : done === "½-½" ? "rgba(150,150,160,.2)" : "rgba(255,255,255,.06)";
                const nameColor = done ? "#8a8a94" : "#ececee";
                const turnDot = done ? "" : (hostTurn ? "● host" : "● you");
                const turnStyle: CSSProperties = { fontSize: 9.5, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: done ? "transparent" : (hostTurn ? "#e0976a" : "#86a25e") };
                const result = done || "playing";
                const resultStyle: CSSProperties = { fontSize: 10.5, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: done === "1-0" ? "#86a25e" : done === "½-½" ? "#8a8a94" : "#bda1f7" };
                return (
                  <a key={i} href="/analysis" onClick={(e) => { e.preventDefault(); navigate("/analysis"); }} className="ocgame" style={{ background: "#1c1c23", border: "1px solid " + border, borderRadius: 13, padding: 10, display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><span style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: nameColor }}>{opponent}</span><span style={turnStyle}>{turnDot}</span></div>
                    <div style={{ width: "100%" }}><Board fen={f.fen} lastFrom={f.from} lastTo={f.to} flip /></div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><span style={{ fontSize: 10.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>Board {i + 1}</span><span style={resultStyle}>{result}</span></div>
                  </a>
                );
              })}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
