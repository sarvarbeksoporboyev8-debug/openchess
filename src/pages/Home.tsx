// Home / lobby — ported from Home.dc.html.
// DCLogic class -> function component; renderVals data kept verbatim.
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { seek, pollSeek, cancelSeek } from "../lib/online";
import { useSession } from "../lib/session";
import { color, font, gradient, tcColor } from "../theme/tokens";

type Overlay = null | "searching" | "custom" | "friend";

interface TvFrame { fen: string; from: string; to: string; label: string }

const TILES: [string, string][] = [
  ["1+0", "Bullet"], ["2+1", "Bullet"], ["3+0", "Blitz"], ["3+2", "Blitz"],
  ["5+0", "Blitz"], ["5+3", "Blitz"], ["10+0", "Rapid"], ["10+5", "Rapid"],
  ["15+10", "Rapid"], ["30+0", "Classical"], ["Custom", "Custom"],
];

const SEEKS: [string, number, string, string, string, string][] = [
  ["woodpusher_22", 1487, "1400–1600", "5+3", "Blitz", "GB"],
  ["caro_kann_kid", 1832, "± 100", "10+0", "Rapid", "DE"],
  ["gambit_grace", 2014, "1900–2150", "3+2", "Blitz", "US"],
  ["the_fish_eater", 1675, "Open", "15+10", "Rapid", "CA"],
  ["en_passant_ed", 1290, "1100–1400", "5+0", "Blitz", "FR"],
  ["rook_n_roll", 2188, "± 200", "1+0", "Bullet", "BR"],
  ["silent_bishop", 1934, "Open", "30+0", "Classical", "NL"],
  ["miss_scholar", 1556, "1450–1650", "3+0", "Blitz", "IN"],
  ["zwischenzug_z", 2076, "± 150", "2+1", "Bullet", "PL"],
];

const LB_TABS = ["Bullet", "Blitz", "Rapid"];
const LB_DATA: [string, number, string][][] = [
  [["shadowmate", 2978, "NO"], ["quick_knight", 2944, "US"], ["zugzwang_zoe", 2910, "DE"], ["pawnstormer", 2888, "IN"], ["flagfall_99", 2871, "RU"], ["bongcloud_fan", 2855, "BR"]],
  [["deep_pawn", 2840, "US"], ["endgame_emma", 2812, "FR"], ["pin_to_win", 2799, "AR"], ["rookie_no_more", 2785, "GB"], ["the_lucena", 2770, "ES"], ["prophylaxis", 2762, "NL"]],
  [["slow_n_steady", 2755, "SE"], ["positional_pat", 2740, "CA"], ["iqp_lover", 2728, "PL"], ["berlin_wall", 2715, "GB"], ["maroczy_bind", 2702, "HU"], ["fortress_b", 2695, "IT"]],
];

const TV_LINE = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d4", "exd4", "cxd4", "Bb4+", "Nc3", "Nxe4", "O-O", "Bxc3", "d5", "Bf6", "Re1", "Ne7", "Rxe4", "d6", "Bg5", "Bxg5", "Nxg5", "O-O", "Nxh7", "Kxh7", "Qh5+", "Kg8", "Rh4"];

function applySan(g: InstanceType<typeof ChessGame>, san: string) {
  const clean = san.replace(/[+#]/g, "");
  const legal = g.legalMoves();
  for (const m of legal) {
    if (g.sanFor(m, legal).replace(/[+#]/g, "") === clean) return g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  }
  return null;
}

function buildTvFrames(): TvFrame[] {
  const g = new ChessGame();
  const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));
  const frames: TvFrame[] = [{ fen: g.fen(), from: "", to: "", label: "Game start" }];
  for (const san of TV_LINE) {
    const res = applySan(g, san);
    if (!res) break;
    frames.push({ fen: g.fen(), from: alg(res.from), to: alg(res.to), label: res.moveNumber + (res.color === "w" ? "." : "...") + " " + res.san });
  }
  return frames;
}

const PUZZLE_FEN = "2r3k1/5ppp/p2q4/1p1Pn3/8/2Q2N2/PP3PPP/3R2K1 w - - 0 1";

const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" };

export default function Home() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);

  const [lbTab, setLbTab] = useState(1);
  const [lbReal, setLbReal] = useState<Record<number, { u: string; r: number; c: string }[]>>({});
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [searchTC, setSearchTC] = useState("");
  const [searchSecs, setSearchSecs] = useState(0);
  const [cMin, setCMin] = useState(5);
  const [cInc, setCInc] = useState(3);
  const [cColor, setCColor] = useState("random");
  const [cRated, setCRated] = useState(true);
  const [friendColor, setFriendColor] = useState("random");
  const [copied, setCopied] = useState(false);

  const framesRef = useRef<TvFrame[]>([]);
  const [tvIndex, setTvIndex] = useState(0);
  const searchTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const seekId = useRef<string | null>(null);

  useEffect(() => {
    framesRef.current = buildTvFrames();
    refresh();
    const tv = setInterval(() => setTvIndex((i) => (i + 1) % (framesRef.current.length || 1)), 1300);
    return () => {
      clearInterval(tv);
      if (searchTimer.current) clearInterval(searchTimer.current);
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, []);

  const clearSearch = () => {
    if (searchTimer.current) clearInterval(searchTimer.current);
    if (pollTimer.current) clearInterval(pollTimer.current);
    searchTimer.current = null;
    pollTimer.current = null;
  };
  const goPlay = (gameId: string, side: string | undefined, tc: string, rated: boolean) => {
    clearSearch();
    seekId.current = null;
    setOverlay(null);
    navigate(`/play/${gameId}?color=${side || "white"}&tc=${encodeURIComponent(tc)}&rated=${rated ? 1 : 0}`);
  };
  // logged-in quick-pairing is rated by default; guests play casual
  const startSearch = async (tc: string, rated = !!user) => {
    setOverlay("searching");
    setSearchTC(tc);
    setSearchSecs(0);
    clearSearch();
    let secs = 0;
    searchTimer.current = setInterval(() => { secs += 0.1; setSearchSecs(secs); }, 100); // display only
    try {
      const r = await seek(tc, rated);
      if (r.matched && r.gameId) return goPlay(r.gameId, r.color, tc, rated);
      seekId.current = r.seekId || null;
      pollTimer.current = setInterval(async () => {
        if (!seekId.current) return;
        try {
          const p = await pollSeek(seekId.current);
          if (p.matched && p.gameId) goPlay(p.gameId, p.color, tc, rated);
        } catch {}
      }, 1200);
    } catch {
      // backend unreachable → fall back to playing the computer
      clearSearch();
      setOverlay(null);
      navigate("/game");
    }
  };
  const cancelSearch = () => {
    clearSearch();
    if (seekId.current) { cancelSeek(seekId.current).catch(() => {}); seekId.current = null; }
    setOverlay(null);
  };
  const copyLink = () => {
    try { navigator.clipboard.writeText("https://openchess.org/challenge/aZ3kQ9"); } catch {}
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // real leaderboard per tab (Bullet/Blitz/Rapid); falls back to sample when empty
  useEffect(() => {
    if (lbReal[lbTab]) return;
    const cats = ["bullet", "blitz", "rapid"];
    api.leaderboard(cats[lbTab], 6)
      .then(({ players }) => { if (players.length) setLbReal((m) => ({ ...m, [lbTab]: players.map((p: any) => ({ u: p.username, r: Math.round(p.rating), c: p.country || "··" })) })); })
      .catch(() => {});
  }, [lbTab, lbReal]);
  const lbRows = lbReal[lbTab] ?? LB_DATA[lbTab].map(([u, r, c]) => ({ u, r, c }));

  const frame = framesRef.current[tvIndex];
  const segBtn = (active: boolean): CSSProperties => ({ flex: 1, padding: "9px 0", borderRadius: 9, fontSize: 13, fontWeight: 600, color: active ? color.accentInk : color.textDim, background: active ? color.accent : color.inset, border: `1px solid ${color.border}` });
  const colorOpts = (val: string, set: (v: string) => void) =>
    ([["random", "Random"], ["white", "White"], ["black", "Black"]] as const).map(([v, l]) => (
      <button key={v} onClick={() => set(v)} style={segBtn(val === v)}>{l}</button>
    ));

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1300, display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>

        {/* LEFT RAIL */}
        <aside style={{ flex: "1 1 230px", minWidth: 222, maxWidth: 300, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 24, fontWeight: 800, fontFamily: font.mono, letterSpacing: "-.02em" }}>53,418</span>
            <div style={{ fontSize: 13, color: color.textMute }}>players online · <span style={{ color: color.green, fontWeight: 600 }}>18,902</span> games in play</div>
          </div>

          <div style={card}>
            <div style={{ padding: "13px 15px 0" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#cfcfd6", letterSpacing: ".02em" }}>Leaderboard</div>
              <div style={{ display: "flex", gap: 2, marginTop: 10 }}>
                {LB_TABS.map((label, i) => (
                  <button key={label} onClick={() => setLbTab(i)} style={{ flex: 1, padding: "7px 0", fontSize: 12.5, fontWeight: 600, borderRadius: 8, color: lbTab === i ? color.accentInk : color.textDim, background: lbTab === i ? color.accent : "transparent", transition: "all .12s" }}>{label}</button>
                ))}
              </div>
            </div>
            <div style={{ padding: "6px 7px 9px" }}>
              {lbRows.map((p, i) => (
                <a key={p.u + i} href={`/user/${p.u}`} onClick={(e) => { e.preventDefault(); navigate(`/user/${p.u}`); }} className="oclb" style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 9px", borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: "#5e5e68", fontFamily: font.mono, width: 14 }}>{i + 1}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: color.textDim, background: "#262630", borderRadius: 4, padding: "2px 5px", fontFamily: font.mono }}>{p.c}</span>
                  <span style={{ fontSize: 13.5, fontWeight: 500, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.u}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#cdb8f5", fontFamily: font.mono }}>{p.r}</span>
                </a>
              ))}
            </div>
          </div>

          <a href="/tournaments" onClick={(e) => { e.preventDefault(); navigate("/tournaments"); }} className="octile" style={{ display: "block", background: "linear-gradient(135deg,#241c33,#1c1c23)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 14, padding: "15px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10.5, fontWeight: 700, color: color.live, letterSpacing: ".04em" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: color.live }} />LIVE</span>
              <span style={{ fontSize: 13, fontWeight: 700 }}>Tournaments</span>
            </div>
            <div style={{ fontSize: 12.5, color: color.textDim, lineHeight: 1.4 }}>Hourly Blitz Arena · 287 playing</div>
          </a>
        </aside>

        {/* CENTER */}
        <section style={{ flex: "3 1 380px", minWidth: 300, display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <h1 style={{ margin: "0 0 2px", fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>Quick pairing</h1>
            <p style={{ margin: 0, fontSize: 13.5, color: color.textMute }}>Pick a time control to be matched instantly.</p>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(104px,1fr))", gap: 9 }}>
            {TILES.map(([t, l]) => (
              <button key={t} onClick={() => (l === "Custom" ? setOverlay("custom") : startSearch(t))} className="octile" style={{ background: color.raised, border: `1px solid ${color.border}`, borderRadius: 12, padding: "15px 10px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <span style={{ fontSize: 21, fontWeight: 700, fontFamily: font.mono, letterSpacing: "-.02em", color: "#f0eef9" }}>{t}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: tcColor[l] }}>{l}</span>
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 11, flexWrap: "wrap" }}>
            <GhostBtn icon="⚇" title="Play with a friend" sub="Create a private challenge link" onClick={() => setOverlay("friend")} />
            <GhostBtn icon="♟" title="Play the computer" sub="Train against bots of any level" onClick={() => navigate("/game")} />
            <GhostBtn icon="🎲" title="Chess variants" sub="960, Crazyhouse, Atomic & more" onClick={() => navigate("/variants")} />
            <GhostBtn icon="✉" title="Correspondence" sub="Play daily games at your own pace" onClick={() => navigate("/correspondence")} />
          </div>

          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 16px", borderBottom: `1px solid ${color.borderSoft}` }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap" }}>Open seeks</div>
              <div style={{ fontSize: 12, color: color.green, display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: color.green, display: "inline-block" }} />{SEEKS.length} waiting</div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr .9fr .9fr", padding: "9px 16px", fontSize: 11, fontWeight: 600, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
              <span>Player</span><span>Rating range</span><span>Time</span><span>Mode</span>
            </div>
            <div style={{ maxHeight: 296, overflowY: "auto" }}>
              {SEEKS.map(([u, r, range, t, m, c]) => (
                <a key={u} href="/game" onClick={(e) => { e.preventDefault(); navigate("/game"); }} className="ocrow" style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr .9fr .9fr", alignItems: "center", padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span style={{ fontSize: 9, fontWeight: 700, color: color.textDim, background: "#262630", borderRadius: 4, padding: "2px 5px", fontFamily: font.mono }}>{c}</span>
                    <span style={{ fontSize: 13.5, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u}</span>
                    <span style={{ fontSize: 12.5, color: color.textMute, fontFamily: font.mono }}>{r}</span>
                  </span>
                  <span style={{ fontSize: 12.5, color: "#a6a6ae", fontFamily: font.mono }}>{range}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, fontFamily: font.mono, color: "#e0def0" }}>{t}</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: tcColor[m], background: "rgba(255,255,255,.04)", border: `1px solid ${color.border}`, borderRadius: 6, padding: "3px 8px", justifySelf: "start" }}>{m}</span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT RAIL */}
        <aside style={{ flex: "1 1 300px", minWidth: 280, maxWidth: 340, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 15px" }}>
              <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".01em", whiteSpace: "nowrap" }}>OpenChess TV</span>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: color.live, letterSpacing: ".04em" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: color.live, display: "inline-block", boxShadow: `0 0 8px ${color.live}` }} />LIVE</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 15px 8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}><div style={{ width: 9, height: 9, borderRadius: 2, background: "#2b2b31", border: "1px solid #555" }} /><span style={{ fontSize: 13, fontWeight: 600 }}>rook_to_e8</span></div>
              <span style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono }}>2364</span>
            </div>
            <div style={{ padding: "0 15px" }}>
              <Board fen={frame ? frame.fen : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"} lastFrom={frame?.from} lastTo={frame?.to} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 15px 4px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}><div style={{ width: 9, height: 9, borderRadius: 2, background: "#f1efe8", border: "1px solid #aaa" }} /><span style={{ fontSize: 13, fontWeight: 600 }}>Nimzo_Defender</span></div>
              <span style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono }}>2391</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 15px 13px", borderTop: "1px solid rgba(255,255,255,.04)", marginTop: 6 }}>
              <span style={{ fontSize: 12.5, color: color.textMute }}>{frame ? frame.label : "Loading…"}</span>
              <a href="/watch" onClick={(e) => { e.preventDefault(); navigate("/watch"); }} style={{ fontSize: 12.5, fontWeight: 600, color: color.accent }}>Watch all →</a>
            </div>
          </div>

          <div style={card}>
            <div style={{ padding: "12px 15px 10px", fontSize: 14, fontWeight: 700 }}>Puzzle of the day</div>
            <div style={{ padding: "0 15px" }}><Board fen={PUZZLE_FEN} /></div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 15px 14px" }}>
              <div><div style={{ fontSize: 13.5, fontWeight: 600 }}>White to move</div><div style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono }}>Rating 1923</div></div>
              <a href="/puzzles" onClick={(e) => { e.preventDefault(); navigate("/puzzles"); }} className="ocbtn" style={{ padding: "9px 16px", borderRadius: 10, background: gradient.accent, color: color.accentInk, fontWeight: 700, fontSize: 13.5 }}>Solve</a>
            </div>
          </div>
        </aside>
      </div>

      {/* SEARCHING overlay */}
      {overlay === "searching" && (
        <Modal onClose={cancelSearch} width={340}>
          <div style={{ textAlign: "center" }}>
            <div style={{ width: 64, height: 64, margin: "0 auto", borderRadius: "50%", border: "3px solid rgba(183,148,246,.18)", borderTopColor: color.accent, animation: "ocspin .9s linear infinite" }} />
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 20 }}>Searching…</div>
            <div style={{ fontSize: 14, color: color.textDim, marginTop: 4 }}>Finding an opponent near your rating</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, margin: "18px 0 6px", fontFamily: font.mono }}>
              <span style={{ fontSize: 13, color: color.textMute }}>{searchTC} · {40 + ((Math.sin(searchSecs) * 8) | 0) + 12} in pool</span>
              <span style={{ fontSize: 13, color: color.accent }}>{searchSecs.toFixed(1)}s</span>
            </div>
            <button onClick={cancelSearch} className="ocghost" style={{ width: "100%", height: 44, borderRadius: 12, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600, fontSize: 14, marginTop: 12 }}>Cancel</button>
          </div>
        </Modal>
      )}

      {/* CUSTOM GAME modal */}
      {overlay === "custom" && (
        <Modal onClose={() => setOverlay(null)} width={400}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}><div style={{ fontSize: 19, fontWeight: 800 }}>Custom game</div><CloseBtn onClick={() => setOverlay(null)} /></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <Stepper label="Minutes per side" value={`${cMin} min`} onDown={() => setCMin((v) => Math.max(1, v - 1))} onUp={() => setCMin((v) => Math.min(60, v + 1))} />
            <Stepper label="Increment per move" value={`+${cInc} sec`} onDown={() => setCInc((v) => Math.max(0, v - 1))} onUp={() => setCInc((v) => Math.min(30, v + 1))} />
            <div><div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 7 }}>Your color</div><div style={{ display: "flex", gap: 7 }}>{colorOpts(cColor, setCColor)}</div></div>
            <div onClick={() => setCRated((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 11, cursor: "pointer" }}>
              <span style={{ width: 42, height: 24, borderRadius: 13, flexShrink: 0, background: cRated ? color.accent : "#33333b", boxShadow: cRated ? "inset -18px 0 0 -9px #1a1024" : "inset 18px 0 0 -9px #888" }} />
              <div style={{ fontSize: 14, fontWeight: 600 }}>Rated</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 22 }}>
            <button onClick={() => setOverlay(null)} className="ocghost" style={{ flex: 1, height: 46, borderRadius: 12, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600, fontSize: 14 }}>Cancel</button>
            <button onClick={() => startSearch(`${cMin}+${cInc}`, cRated)} style={{ flex: 1.6, height: 46, borderRadius: 12, background: gradient.accent, color: color.accentInk, fontWeight: 800, fontSize: 15 }}>Find opponent</button>
          </div>
        </Modal>
      )}

      {/* FRIEND modal */}
      {overlay === "friend" && (
        <Modal onClose={() => setOverlay(null)} width={400}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}><div style={{ fontSize: 19, fontWeight: 800 }}>Challenge a friend</div><CloseBtn onClick={() => setOverlay(null)} /></div>
          <div style={{ fontSize: 13.5, color: color.textDim, marginBottom: 18 }}>Share this link — the first person to open it joins your game.</div>
          <div style={{ display: "flex", gap: 7, marginBottom: 18 }}>
            <div style={{ flex: 1, height: 46, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, display: "flex", alignItems: "center", padding: "0 14px", fontFamily: font.mono, fontSize: 13, color: "#cfcfd6", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>openchess.org/challenge/aZ3kQ9</div>
            <button onClick={copyLink} style={{ height: 46, padding: "0 16px", borderRadius: 11, background: gradient.accent, color: color.accentInk, fontWeight: 700, fontSize: 13.5, whiteSpace: "nowrap" }}>{copied ? "✓ Copied" : "Copy link"}</button>
          </div>
          <div><div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 7 }}>You play as</div><div style={{ display: "flex", gap: 7 }}>{colorOpts(friendColor, setFriendColor)}</div></div>
        </Modal>
      )}
    </main>
  );
}

function GhostBtn({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="ocghost" style={{ flex: "1 1 200px", minWidth: 180, display: "flex", alignItems: "center", gap: 13, padding: "16px 18px", background: color.surface, border: "1px solid rgba(255,255,255,.07)", borderRadius: 13, transition: "all .12s", textAlign: "left", cursor: "pointer" }}>
      <div style={{ width: 38, height: 38, borderRadius: 10, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, color: "#bda1f7" }}>{icon}</div>
      <div><div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div><div style={{ fontSize: 12.5, color: color.textMute }}>{sub}</div></div>
    </button>
  );
}

function Modal({ children, onClose, width }: { children: React.ReactNode; onClose: () => void; width: number }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(8,8,11,.7)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 50, padding: 18 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: color.surface, border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: 24, width, maxWidth: "100%", animation: "ocpop .16s ease", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
        {children}
      </div>
    </div>
  );
}

function CloseBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} style={{ width: 30, height: 30, borderRadius: 8, background: color.raised2, color: color.textDim, fontSize: 15 }}>✕</button>;
}

function Stepper({ label, value, onDown, onUp }: { label: string; value: string; onDown: () => void; onUp: () => void }) {
  const btn: CSSProperties = { width: 38, height: 42, borderRadius: 9, background: color.raised2, fontSize: 19, color: "#c3c3cb" };
  return (
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 7 }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button onClick={onDown} className="ocstep" style={btn}>−</button>
        <div style={{ flex: 1, height: 42, borderRadius: 9, background: color.inset, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, fontFamily: font.mono }}>{value}</div>
        <button onClick={onUp} className="ocstep" style={btn}>＋</button>
      </div>
    </div>
  );
}
