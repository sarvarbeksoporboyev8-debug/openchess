// Watch / OpenChess TV — ported from Watch.dc.html.
// DCLogic class -> function component; renderVals data kept verbatim.
// Engine is an ES import; auto-cycling board frames via interval.
import { CSSProperties, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { color, font, gradient } from "../theme/tokens";

interface Frame { fen: string; from: string; to: string; label: string }

function applySan(g: InstanceType<typeof ChessGame>, san: string) {
  const clean = san.replace(/[+#]/g, "");
  const legal = g.legalMoves();
  for (const m of legal) {
    if (g.sanFor(m, legal).replace(/[+#]/g, "") === clean) return g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  }
  return null;
}

function buildFrames(fen: string, line: string[]): Frame[] {
  const g = new ChessGame(fen);
  const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));
  const out: Frame[] = [{ fen: g.fen(), from: "", to: "", label: "1." }];
  for (const san of line) {
    const r = applySan(g, san);
    if (!r) break;
    out.push({ fen: g.fen(), from: alg(r.from), to: alg(r.to), label: r.moveNumber + (r.color === "w" ? "." : "…") + r.san });
  }
  return out;
}

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const FEATURED = {
  white: "Nimzo_Defender", whiteR: 2603, black: "rook_to_e8", blackR: 2571, tc: "3+2",
  opening: "Sicilian, Najdorf", viewers: "4,182", wClock: 142000, bClock: 138000,
  line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3", "Be6", "f3", "Be7", "Qd2", "O-O", "O-O-O", "Nbd7", "g4", "b5", "g5", "b4"],
};

const GAMES_DATA: { white: string; whiteR: number; black: string; blackR: number; mode: string; tc: string; line: string[] }[] = [
  { white: "tal_tempo", whiteR: 2418, black: "petrosian_fan", blackR: 2440, mode: "Blitz", tc: "5+0", line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7", "Re1", "b5", "Bb3", "d6", "c3", "O-O"] },
  { white: "queens_gambit_q", whiteR: 2255, black: "slav_sister", blackR: 2231, mode: "Rapid", tc: "10+0", line: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3", "h6", "Bh4", "b6"] },
  { white: "frencher", whiteR: 1987, black: "winawer_win", blackR: 2012, mode: "Blitz", tc: "3+2", line: ["e4", "e6", "d4", "d5", "Nc3", "Bb4", "e5", "c5", "a3", "Bxc3+", "bxc3", "Ne7"] },
  { white: "kingside_kelly", whiteR: 2310, black: "fianchetto_phil", blackR: 2298, mode: "Bullet", tc: "1+0", line: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be2", "e5", "O-O", "Nc6"] },
  { white: "caro_carol", whiteR: 1842, black: "knight_owl", blackR: 1866, mode: "Rapid", tc: "15+10", line: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5", "Ng3", "Bg6", "h4", "h6"] },
  { white: "gambit_greg", whiteR: 2104, black: "solid_sue", blackR: 2087, mode: "Blitz", tc: "5+3", line: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "b4", "Bxb4", "c3", "Ba5", "d4", "exd4"] },
];

const STREAMERS_DATA: [string, string, string, string, string][] = [
  ["blitz_stream_io", "BU", "Bullet arena marathon", "4.2k", "#bda1f7"],
  ["the_chess_nerd", "TC", "Climbing to 2300 live", "1.8k", "#86a25e"],
  ["endgame_academy", "EA", "Rook endgames, explained", "920", "#6fa0c8"],
  ["coffee_and_chess", "CC", "Chill puzzles & chat", "640", "#d8a35e"],
];

const VIDEOS_DATA: [string, string, string, string, string][] = [
  ["The Italian Game in 10 minutes", "OpenChess Masters", "84k", "12:04", "Openings"],
  ["Master the Lucena Position", "endgame_academy", "41k", "8:31", "Endgames"],
  ["Top 10 opening traps", "trapmaster", "212k", "15:22", "Openings"],
  ["How grandmasters calculate", "deep_lines", "63k", "21:10", "Calculation"],
  ["K+P endgames you must know", "endgame_academy", "38k", "9:45", "Endgames"],
  ["Attacking the castled king", "tactics_today", "97k", "18:30", "Attack"],
];

const catCol: Record<string, string> = { Openings: "#86a25e", Endgames: "#6fa0c8", Calculation: "#d8a35e", Attack: "#e0726a" };
const modeCol = (m: string) => (m === "Bullet" ? "#d8a35e" : m === "Blitz" ? "#86a25e" : m === "Rapid" ? "#6fa0c8" : "#b290e0");

const fmt = (ms: number) => { const s = Math.max(0, ms / 1000) | 0, mm = (s / 60) | 0, ss = s % 60; return mm + ":" + String(ss).padStart(2, "0"); };

export default function Watch() {
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);
  const navigate = useNavigate();
  const [live, setLive] = useState<{ id: string; white: string; black: string; tc: string }[]>([]);

  useEffect(() => {
    const load = () => api.watchLive().then((r) => setLive(r.games)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const featFrames = useRef<Frame[]>([]);
  const gameFrames = useRef<Frame[][]>([]);
  const fIdx = useRef(0);
  const gIdx = useRef<number[]>([]);
  const clocks = useRef({ w: FEATURED.wClock, b: FEATURED.bClock });

  useEffect(() => {
    featFrames.current = buildFrames(START, FEATURED.line);
    gameFrames.current = GAMES_DATA.map((g) => buildFrames(START, g.line));
    gIdx.current = GAMES_DATA.map((_, i) => (i * 2) % 8);
    refresh();
    const timer = setInterval(() => {
      fIdx.current = (fIdx.current + 1) % (featFrames.current.length || 1);
      if (fIdx.current % 2 === 0) clocks.current.b = Math.max(0, clocks.current.b - 1000);
      gIdx.current = gIdx.current.map((idx, i) => (idx + 1) % (gameFrames.current[i]?.length || 1));
      refresh();
    }, 1200);
    return () => clearInterval(timer);
  }, []);

  const fr = featFrames.current[fIdx.current];
  const whiteToMove = fIdx.current % 2 === 0;
  const clockStyle = (active: boolean): CSSProperties => ({
    fontFamily: font.mono, fontSize: 19, fontWeight: 600, padding: "5px 11px", borderRadius: 9,
    background: active ? "#2b2b35" : "#191920", color: active ? "#fff" : color.textMute,
    border: "1px solid " + (active ? "rgba(183,148,246,.3)" : "rgba(255,255,255,.05)"),
  });

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1240, display: "flex", flexDirection: "column", gap: 24 }}>

        {/* LIVE NOW — real in-progress games from the server */}
        {live.length > 0 && (
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: color.live, boxShadow: `0 0 8px ${color.live}` }} />Live now · {live.length}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 10 }}>
              {live.map((gm) => (
                <button key={gm.id} onClick={() => navigate(`/play/${gm.id}`)} className="octile" style={{ textAlign: "left", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 12, padding: "12px 14px", cursor: "pointer" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{gm.white} vs {gm.black}</div>
                  <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono, marginTop: 3 }}>{gm.tc} · spectate →</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FEATURED */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "stretch" }}>
          <div style={{ flex: "1 1 360px", minWidth: 300, maxWidth: 520 }}>
            <div style={{ width: "100%" }}>
              <Board fen={fr ? fr.fen : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"} lastFrom={fr?.from} lastTo={fr?.to} coords />
            </div>
          </div>
          <div style={{ flex: "1 1 300px", minWidth: 280, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>OpenChess TV</span>
              <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: color.live, letterSpacing: ".04em" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: color.live, boxShadow: `0 0 8px ${color.live}` }} />LIVE
              </span>
              <span style={{ marginLeft: "auto", fontSize: 12.5, color: color.textMute, fontFamily: font.mono }}>{FEATURED.viewers} watching</span>
            </div>
            <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 15px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 11, height: 11, borderRadius: 3, background: "#2b2b31", border: "1px solid #555" }} />
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{FEATURED.black}</div>
                    <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono }}>{FEATURED.blackR}</div>
                  </div>
                </div>
                <div style={clockStyle(!whiteToMove)}>{fmt(clocks.current.b)}</div>
              </div>
              <div style={{ height: 1, background: "rgba(255,255,255,.05)" }} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 15px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 11, height: 11, borderRadius: 3, background: "#f1efe8", border: "1px solid #aaa" }} />
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{FEATURED.white}</div>
                    <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono }}>{FEATURED.whiteR}</div>
                  </div>
                </div>
                <div style={clockStyle(whiteToMove)}>{fmt(clocks.current.w)}</div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 15px", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 13 }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, color: "#bda1f7" }}>⚡</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{FEATURED.opening}</div>
                <div style={{ fontSize: 12, color: color.textMute }}>{FEATURED.tc} · Move {fIdx.current}</div>
              </div>
            </div>
            <Link to="/analysis" style={{ height: 46, borderRadius: 12, background: gradient.accent, color: color.accentInk, fontWeight: 700, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center" }}>Analyse this game</Link>
          </div>
        </div>

        {/* CURRENT GAMES + STREAMERS */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start" }}>
          <div style={{ flex: "2 1 460px", minWidth: 300 }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 13 }}>Current games</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 14 }}>
              {GAMES_DATA.map((g, i) => {
                const gf = gameFrames.current[i]?.[gIdx.current[i] ?? 0];
                return (
                  <Link key={g.white} to="/analysis" className="occard" style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 13, padding: 10, display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.black}</span>
                      <span style={{ fontSize: 11, color: color.textMute, fontFamily: font.mono }}>{g.blackR}</span>
                    </div>
                    <div style={{ width: "100%" }}>
                      <Board fen={gf ? gf.fen : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"} lastFrom={gf?.from} lastTo={gf?.to} />
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.white}</span>
                      <span style={{ fontSize: 11, color: color.textMute, fontFamily: font.mono }}>{g.whiteR}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,.05)", paddingTop: 6 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: modeCol(g.mode), background: "rgba(255,255,255,.04)", borderRadius: 5, padding: "2px 7px" }}>{g.mode}</span>
                      <span style={{ fontSize: 11, color: color.textMute, fontFamily: font.mono }}>{g.tc}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>

          <div style={{ flex: "1 1 280px", minWidth: 260, maxWidth: 360, display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ padding: "13px 15px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)", display: "flex", alignItems: "center", gap: 8 }}>
                Live streamers <span style={{ fontSize: 11, color: color.live, fontWeight: 700, marginLeft: "auto" }}>{STREAMERS_DATA.length} online</span>
              </div>
              <div style={{ padding: 6 }}>
                {STREAMERS_DATA.map(([name, initial, title, viewers, col]) => (
                  <a key={name} href="#" onClick={(e) => e.preventDefault()} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 10px", borderRadius: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 9, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#1a1024", background: col }}>{initial}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
                      <div style={{ fontSize: 12, color: color.textMute, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, color: color.live, fontWeight: 600, fontFamily: font.mono }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: color.live }} />{viewers}
                    </div>
                  </a>
                ))}
              </div>
            </div>
            <Link to="/broadcasts" className="ocrow" style={{ display: "flex", alignItems: "center", gap: 12, background: "linear-gradient(120deg,#241c33,#1c1c23)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 14, padding: "14px 16px" }}>
              <div style={{ width: 40, height: 40, borderRadius: 11, background: "rgba(183,148,246,.16)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, color: "#bda1f7", flexShrink: 0 }}>📡</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>Broadcasts & Simuls</div>
                <div style={{ fontSize: 12, color: color.textDim }}>Live tournament relays + simultaneous exhibitions</div>
              </div>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#bda1f7", flexShrink: 0 }}>→</span>
            </Link>
          </div>
        </div>

        {/* VIDEOS */}
        <div>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 13 }}>
            <span style={{ fontSize: 16, fontWeight: 700 }}>Video library</span>
            <a href="#" onClick={(e) => e.preventDefault()} style={{ marginLeft: "auto", fontSize: 13, fontWeight: 600, color: "#bda1f7" }}>Browse all →</a>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 16 }}>
            {VIDEOS_DATA.map(([title, author, views, dur, cat]) => (
              <a key={title} href="#" onClick={(e) => e.preventDefault()} className="occard" style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                <div style={{ position: "relative", aspectRatio: "16/9", background: "repeating-linear-gradient(135deg,#23232c,#23232c 9px,#1f1f27 9px,#1f1f27 18px)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <div style={{ width: 46, height: 46, borderRadius: "50%", background: "rgba(183,148,246,.92)", display: "flex", alignItems: "center", justifyContent: "center", color: "#1a1024", fontSize: 18, paddingLeft: 3 }}>▶</div>
                  <span style={{ position: "absolute", bottom: 7, right: 7, fontSize: 11, fontWeight: 600, fontFamily: font.mono, background: "rgba(10,10,12,.8)", padding: "2px 6px", borderRadius: 5 }}>{dur}</span>
                  <span style={{ position: "absolute", top: 7, left: 7, fontSize: 10.5, fontWeight: 700, color: catCol[cat] || "#bda1f7", background: "rgba(10,10,12,.78)", borderRadius: 5, padding: "2px 7px" }}>{cat}</span>
                </div>
                <div style={{ padding: "12px 13px" }}>
                  <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3 }}>{title}</div>
                  <div style={{ fontSize: 12, color: color.textMute, marginTop: 4 }}>{author} · {views} views</div>
                </div>
              </a>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
