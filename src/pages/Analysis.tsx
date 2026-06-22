// Analysis board — ported from Analysis.dc.html.
// Eval bar + engine line (PV) + best-move arrow + eval graph + move annotations +
// FEN/PGN import + opening detection + accuracy. Uses InteractiveBoard for input
// and real Stockfish (engine ai.analyze) for eval bar / best-move arrow / PV and
// the full-game "Request analysis" pass.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";
import type { MoveRecord } from "../engine/chess";
import { analyze as engineAnalyze } from "../engine/ai";
import { api } from "../lib/api";
import { color, font, gradient } from "../theme/tokens";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
const ANN_COLORS: Record<string, string> = { "??": "#e0726a", "?": "#e0976a", "?!": "#d8c46a", "!": "#86bd74", "!!": "#5ec2a8" };

const OPENINGS: [string, string, string[]][] = [
  ["B00", "King's Pawn Opening", ["e4"]],
  ["A04", "Réti Opening", ["Nf3"]],
  ["A10", "English Opening", ["c4"]],
  ["A45", "Trompowsky Attack", ["d4", "Nf6", "Bg5"]],
  ["A40", "Queen's Pawn Game", ["d4"]],
  ["D00", "London System", ["d4", "d5", "Bf4"]],
  ["D06", "Queen's Gambit", ["d4", "d5", "c4"]],
  ["D30", "Queen's Gambit Declined", ["d4", "d5", "c4", "e6"]],
  ["D20", "Queen's Gambit Accepted", ["d4", "d5", "c4", "dxc4"]],
  ["D10", "Slav Defense", ["d4", "d5", "c4", "c6"]],
  ["E60", "King's Indian Defense", ["d4", "Nf6", "c4", "g6"]],
  ["E20", "Nimzo-Indian Defense", ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"]],
  ["E12", "Queen's Indian Defense", ["d4", "Nf6", "c4", "e6", "Nf3", "b6"]],
  ["A04", "Réti Opening", ["Nf3"]],
  ["A10", "English Opening", ["c4"]],
  ["A02", "Bird's Opening", ["f4"]],
  ["B20", "Sicilian Defense", ["e4", "c5"]],
  ["B90", "Sicilian, Najdorf", ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"]],
  ["B70", "Sicilian, Dragon", ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6"]],
  ["B23", "Sicilian, Closed", ["e4", "c5", "Nc3"]],
  ["C00", "French Defense", ["e4", "e6"]],
  ["B10", "Caro-Kann Defense", ["e4", "c6"]],
  ["B01", "Scandinavian Defense", ["e4", "d5"]],
  ["B07", "Pirc Defense", ["e4", "d6"]],
  ["C20", "King's Pawn Game", ["e4", "e5"]],
  ["C40", "Petrov / King's Knight", ["e4", "e5", "Nf3", "Nf6"]],
  ["C44", "Scotch Game", ["e4", "e5", "Nf3", "Nc6", "d4"]],
  ["C50", "Italian Game", ["e4", "e5", "Nf3", "Nc6", "Bc4"]],
  ["C53", "Italian, Giuoco Piano", ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3"]],
  ["C60", "Ruy López", ["e4", "e5", "Nf3", "Nc6", "Bb5"]],
  ["C30", "King's Gambit", ["e4", "e5", "f4"]],
];

interface Analysis { score: number; mateIn: number | null; move: { from: number; to: number } | null; pv: string[] }

function applySan(g: any, san: string) {
  const clean = san.replace(/[+#]/g, "");
  const legal = g.legalMoves();
  for (const m of legal) if (g.sanFor(m, legal).replace(/[+#]/g, "") === clean) return g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  return null;
}

const aIdx = (a: string) => (8 - +a[1]) * 8 + (a.charCodeAt(0) - 97);
// turn a UCI principal variation into SAN, replaying from a FEN
function uciToSan(fen: string, pvUci: string[]): string[] {
  const g = new ChessGame(fen);
  const out: string[] = [];
  for (const uci of pvUci.slice(0, 8)) {
    const from = aIdx(uci.slice(0, 2)), to = aIdx(uci.slice(2, 4));
    const promo = uci[4] ? uci[4].toUpperCase() : null;
    const L = g.legalMoves();
    const m = L.find((x: any) => x.from === from && x.to === to && (!x.promotion || x.promotion.toUpperCase() === (promo || "Q")));
    if (!m) break;
    out.push(g.sanFor(m, L));
    g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  }
  return out;
}

export default function AnalysisPage() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;
  const [sp] = useSearchParams();
  const importInfo = useRef("");
  const importErr = useRef("");
  const importing = useRef(false);
  const importField = useRef<HTMLInputElement | null>(null);
  const evalSeq = useRef(0);       // guards against stale async eval results
  const evalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const analyzing = useRef(false); // full-game pass in progress
  const analyzeSeq = useRef(0);    // cancels an in-flight bulk pass on unmount / restart
  const progress = useRef("");

  const game = useRef<InstanceType<typeof ChessGame>>(new ChessGame());
  const moveLog = useRef<{ from: number; to: number; promo: string | null }[]>([]);
  const lastMove = useRef<{ from: number; to: number } | null>(null);
  const orientation = useRef<"white" | "black">("white");
  const viewPly = useRef<number | null>(null);
  const engineOn = useRef(true);
  const showArrow = useRef(true);
  const analyzed = useRef(false);
  const depth = 12;
  const evalByPly = useRef<number[]>([]);
  const annByPly = useRef<string[]>([]);
  const analysis = useRef<Analysis | null>(null);
  const promo = useRef<{ from: number; to: number } | null>(null);
  const movesEl = useRef<HTMLDivElement | null>(null);
  const fenField = useRef<HTMLInputElement | null>(null);
  const pgnField = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    evalByPly.current = [];
    analyze();
    refresh();
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowLeft") { e.preventDefault(); navPrev(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); navNext(); }
      else if (e.key === "ArrowUp" || e.key === "Home") { e.preventDefault(); navFirst(); }
      else if (e.key === "ArrowDown" || e.key === "End") { e.preventDefault(); navLast(); }
      else if (e.key === "f" || e.key === "F") flip();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (evalTimer.current) clearTimeout(evalTimer.current); // don't fire a debounced eval after unmount
      analyzeSeq.current++; // cancel any in-flight bulk analysis pass
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const live = () => viewPly.current === null || viewPly.current === game.current.history.length;
  const displayGame = (): InstanceType<typeof ChessGame> => {
    if (viewPly.current === null || viewPly.current === game.current.history.length) return game.current;
    if (viewPly.current === 0) return new ChessGame();
    return new ChessGame(game.current.history[viewPly.current - 1].fen);
  };
  // live Stockfish eval of the displayed position (debounced; stale results discarded)
  function analyze() {
    if (!engineOn.current) { analysis.current = null; refresh(); return; }
    const fen = displayGame().fen();
    const seq = ++evalSeq.current;
    if (evalTimer.current) clearTimeout(evalTimer.current);
    evalTimer.current = setTimeout(() => {
      engineAnalyze(fen, { movetime: 600 }).then((r) => {
        if (seq !== evalSeq.current) return; // a newer position superseded this
        analysis.current = { score: r.cp, mateIn: r.mateIn, move: r.best ? { from: r.best.from, to: r.best.to } : null, pv: uciToSan(fen, r.pvUci) };
        refresh();
      }).catch(() => {});
    }, 120);
  }

  const getTargets = (sq: number) => game.current.legalMovesFrom(sq).map((m) => m.to);
  function onMove(from: number, to: number) {
    const p = game.current.board[from];
    if (!p) return;
    const rank = (to / 8) | 0;
    if (p.toUpperCase() === "P" && (rank === 0 || rank === 7)) { promo.current = { from, to }; refresh(); return; }
    commit(from, to, null);
  }
  function pickPromo(piece: string) {
    if (!promo.current) return;
    const { from, to } = promo.current;
    promo.current = null;
    commit(from, to, piece);
  }
  function commit(from: number, to: number, p: string | null) {
    const res = game.current.move(from, to, p);
    if (!res) { refresh(); return; }
    moveLog.current.push({ from, to, promo: p });
    lastMove.current = { from, to };
    viewPly.current = null;
    evalByPly.current = [];
    annByPly.current = [];
    analyzed.current = false;
    analyze();
    setTimeout(() => { if (movesEl.current) movesEl.current.scrollTop = movesEl.current.scrollHeight; }, 20);
    refresh();
  }

  const navFirst = () => { viewPly.current = 0; analyze(); refresh(); };
  const navPrev = () => { const t = viewPly.current === null ? game.current.history.length : viewPly.current; viewPly.current = Math.max(0, t - 1); analyze(); refresh(); };
  const navNext = () => { const h = game.current.history.length; const t = viewPly.current === null ? h : viewPly.current; const n = Math.min(h, t + 1); viewPly.current = n === h ? null : n; analyze(); refresh(); };
  const navLast = () => { viewPly.current = null; analyze(); refresh(); };
  const gotoPly = (p: number) => { viewPly.current = p === game.current.history.length ? null : p; analyze(); refresh(); };
  const flip = () => { orientation.current = orientation.current === "white" ? "black" : "white"; refresh(); };
  const toggleEngine = () => { engineOn.current = !engineOn.current; analyze(); refresh(); };
  const toggleArrow = () => { showArrow.current = !showArrow.current; refresh(); };
  const onGraphClick = (e: React.MouseEvent) => {
    const n = game.current.history.length;
    if (n === 0) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    gotoPly(Math.max(0, Math.min(n, Math.round(frac * n))));
  };
  // full-game Stockfish pass: eval every ply → eval graph + blunder annotations
  const requestAnalysis = async () => {
    if (analyzing.current) return;
    analyzing.current = true; progress.current = ""; refresh();
    // snapshot positions AND mover colours up front — the live game can change mid-pass
    // (a board move / new import) and reading game.current later would crash or mislabel
    const positions: string[] = [];
    const colors: ("w" | "b")[] = [];
    const g = new ChessGame();
    positions.push(g.fen());
    for (const mv of moveLog.current) { const rec = g.move(mv.from, mv.to, mv.promo ? mv.promo.toUpperCase() : null); if (rec) colors.push(rec.color); positions.push(g.fen()); }
    const seq = ++analyzeSeq.current; // bump to cancel a prior/needless pass
    try {
      const evals: number[] = [];
      for (let i = 0; i < positions.length; i++) {
        if (analyzeSeq.current !== seq) return; // a newer pass / unmount cancelled us
        const r = await engineAnalyze(positions[i], { movetime: 120 }); // bounded per-move time so the bulk pass can't stall
        evals.push(r.mateIn != null ? (r.mateIn > 0 ? 100000 : -100000) : r.cp);
        progress.current = `${i + 1}/${positions.length}`;
        refresh();
      }
      const ann: string[] = [];
      for (let k = 1; k < evals.length; k++) {
        const before = Math.max(-2000, Math.min(2000, evals[k - 1]));
        const after = Math.max(-2000, Math.min(2000, evals[k]));
        const moverWhite = colors[k - 1] === "w"; // from the snapshot, not the live ref
        const lossCp = moverWhite ? before - after : after - before;
        let glyph = "";
        if (lossCp >= 300) glyph = "??"; else if (lossCp >= 150) glyph = "?"; else if (lossCp >= 70) glyph = "?!";
        ann[k - 1] = glyph;
      }
      evalByPly.current = evals;
      annByPly.current = ann;
      analyzed.current = true;
    } finally {
      analyzing.current = false; // always clear so the button never wedges, even on throw
      progress.current = "";
      refresh();
    }
  };
  const loadFen = () => {
    const fen = (fenField.current?.value || "").trim();
    if (!fen) return;
    try {
      const g = new ChessGame(fen);
      g.legalMoves();
      game.current = g;
      moveLog.current = [];
      lastMove.current = null;
      viewPly.current = null;
      evalByPly.current = [];
      annByPly.current = [];
      analyzed.current = false;
      analyze();
      refresh();
    } catch {}
  };
  const loadPgn = () => loadPgnText(pgnField.current?.value || "");
  const loadPgnText = (raw: string) => {
    const txt = raw.replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\d+\.(\.\.)?/g, " ").replace(/[+#!?]/g, "").replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, " ");
    const tokens = txt.split(/\s+/).filter(Boolean);
    const g = new ChessGame();
    const log: { from: number; to: number; promo: string | null }[] = [];
    for (const tok of tokens) {
      const res = applySan(g, tok);
      if (!res) break;
      log.push({ from: res.from, to: res.to, promo: res.promotion });
    }
    if (log.length) {
      game.current = g;
      moveLog.current = log;
      const last = g.history[g.history.length - 1];
      lastMove.current = { from: last.from, to: last.to };
      viewPly.current = null;
      evalByPly.current = [];
      annByPly.current = [];
      analyzed.current = false;
      analyze();
      refresh();
    }
  };
  const importGame = async (url: string) => {
    const u = (url || "").trim();
    if (!u) return;
    importing.current = true; importErr.current = ""; importInfo.current = ""; refresh();
    try {
      const r = await api.importGame(u);
      loadPgnText(r.pgn);
      importInfo.current = `${r.white} vs ${r.black} · ${r.result} · ${r.site}`;
      if (pgnField.current) pgnField.current.value = r.pgn;
    } catch (e: any) { importErr.current = e.message || "Could not import that game"; }
    finally { importing.current = false; refresh(); }
  };
  // deep-link: /analysis?import=<url> (or ?game=) auto-loads the game
  useEffect(() => { const q = sp.get("import") || sp.get("game"); if (q) importGame(q); /* eslint-disable-next-line */ }, []);

  const copyFen = () => { try { navigator.clipboard.writeText(game.current.fen()); } catch {} };
  const copyPgn = () => {
    let s = "";
    const h = game.current.history;
    for (let i = 0; i < h.length; i += 2) s += i / 2 + 1 + ". " + h[i].san + (h[i + 1] ? " " + h[i + 1].san + " " : " ");
    try { navigator.clipboard.writeText(s.trim()); } catch {}
  };

  const opening = () => {
    const sans = game.current.history.map((h) => h.san.replace(/[+#]/g, ""));
    let bestName = "—", bestEco = "", bestLen = 0;
    for (const [eco, name, line] of OPENINGS) {
      if (line.length > sans.length) continue;
      let ok = true;
      for (let i = 0; i < line.length; i++) if (line[i] !== sans[i]) { ok = false; break; }
      if (ok && line.length >= bestLen) { bestLen = line.length; bestName = name; bestEco = eco; }
    }
    return { name: sans.length === 0 ? "Starting position" : bestName, eco: bestEco };
  };

  // ---- view ----
  const g = displayGame();
  const last = live() ? lastMove.current : viewPly.current === 0 ? null : (() => { const h = game.current.history[viewPly.current! - 1]; return { from: h.from, to: h.to }; })();
  const checkSq = g.inCheck() ? g.findKing(g.turn) : -1;
  const interactive = live() && !promo.current;
  const an = analysis.current;
  const score = an ? an.score : 0;
  const mateIn = an ? an.mateIn : null;
  const evalNum = !engineOn.current ? "–" : mateIn != null ? (mateIn > 0 ? "" : "-") + "M" + Math.abs(mateIn) : ((p) => (p > 0 ? "+" : p < 0 ? "−" : "") + Math.abs(p).toFixed(1))(score / 100);
  let fillPct = mateIn != null ? (mateIn > 0 ? 98 : 2) : 50 + Math.max(-48, Math.min(48, (score / 1000) * 48));
  const whiteBottom = orientation.current === "white";

  // arrow coords
  let arrow: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (engineOn.current && showArrow.current && an && an.move) {
    const toRC = (sq: number) => {
      const r = (sq / 8) | 0, f = sq % 8;
      const dCol = orientation.current === "white" ? f : 7 - f;
      const dRow = orientation.current === "white" ? r : 7 - r;
      return { x: dCol + 0.5, y: dRow + 0.5 };
    };
    const a = toRC(an.move.from), b = toRC(an.move.to);
    arrow = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }

  const hist = game.current.history;
  const curPly = viewPly.current === null ? hist.length : viewPly.current;
  const rows = [];
  for (let i = 0; i < hist.length; i += 2) rows.push({ num: i / 2 + 1 + ".", w: hist[i] as MoveRecord, wPly: i + 1, wIdx: i, b: hist[i + 1] as MoveRecord | undefined, bPly: i + 2, bIdx: i + 1 });

  // eval graph
  const evals = evalByPly.current.length ? evalByPly.current : [0];
  const n = evals.length;
  const cap = (v: number) => Math.max(-600, Math.min(600, Math.abs(v) > 100000 ? (v > 0 ? 600 : -600) : v));
  const xOf = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const yOf = (v: number) => 32 - (cap(v) / 600) * 30;
  let path = "", area = "";
  if (n > 1) {
    path = "M " + evals.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ");
    area = "M 0 32 L " + evals.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ") + " L 100 32 Z";
  }
  const evalMarkers: { x: number; y: number; color: string }[] = [];
  if (analyzed.current) annByPly.current.forEach((gl, idx) => { if (gl) evalMarkers.push({ x: xOf(idx + 1), y: yOf(evals[idx + 1]), color: ANN_COLORS[gl] }); });
  const plyCursorX = xOf(curPly);

  const op = opening();
  const pvText = an && an.pv ? an.pv.join(" ") : "";

  // accuracy
  let accuracyCards: { label: string; value: string; color: string; sub: string }[] | null = null;
  if (analyzed.current) {
    const tally = (col: "w" | "b") => {
      let inacc = 0, mist = 0, blun = 0;
      annByPly.current.forEach((gl, idx) => {
        if ((game.current.history[idx].color === "w") !== (col === "w")) return;
        if (gl === "?!") inacc++; else if (gl === "?") mist++; else if (gl === "??") blun++;
      });
      return { inacc, mist, blun };
    };
    const w = tally("w"), b = tally("b");
    // only score a colour that actually moved — don't report "Black 99%" when Black never played
    const moves = (col: "w" | "b") => game.current.history.filter((h) => (h.color === "w") === (col === "w")).length;
    const accOf = (t: { inacc: number; mist: number; blun: number }) => Math.max(40, Math.round(99 - (t.inacc * 2 + t.mist * 5 + t.blun * 11)));
    const card1 = (label: string, t: typeof w, col: "w" | "b", c: string) => moves(col) === 0
      ? { label, value: "—", color: c, sub: "no moves yet" }
      : { label, value: accOf(t) + "%", color: c, sub: t.blun + (t.blun === 1 ? " blunder" : " blunders") };
    accuracyCards = [card1("White accuracy", w, "w", "#f1efe8"), card1("Black accuracy", b, "b", color.accent)];
  }

  const ctl: CSSProperties = { flex: 1, height: 38, borderRadius: 9, background: color.raised, border: `1px solid ${color.border}`, color: color.textDim, fontSize: 16, display: "flex", alignItems: "center", justifyContent: "center", transition: "all .12s" };
  const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14 };
  const togStyle = (on: boolean): CSSProperties => ({ fontSize: 12, fontWeight: 700, padding: "5px 11px", borderRadius: 8, background: on ? "rgba(132,189,116,.14)" : color.raised2, color: on ? "#86bd74" : color.textDim, border: `1px solid ${on ? "rgba(132,189,116,.25)" : color.border}` });

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 40px", width: "100%" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 22, width: "100%", maxWidth: 1200, alignItems: "flex-start", justifyContent: "center" }}>

        <section style={{ flex: "1 1 440px", minWidth: 300, maxWidth: "min(720px, calc(100vh - 130px))", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "stretch" }}>
            {/* eval bar */}
            <div style={{ width: 24, borderRadius: 5, overflow: "hidden", background: "#33333b", position: "relative", flexShrink: 0, boxShadow: "inset 0 0 0 1px rgba(0,0,0,.3)" }}>
              {engineOn.current && <div style={{ position: "absolute", left: 0, right: 0, background: "#f1efe8", transition: "height .25s", height: `${fillPct}%`, [whiteBottom ? "bottom" : "top"]: 0 }} />}
              <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 1, background: "rgba(0,0,0,.35)" }} />
            </div>
            {/* board (wrapped: clicking while reviewing history jumps to live) */}
            <div
              style={{ position: "relative", flex: 1, minWidth: 0 }}
              onPointerDownCapture={(e) => { if (!live()) { e.stopPropagation(); navLast(); } }}
            >
              <InteractiveBoard
                board={g.board}
                orientation={orientation.current}
                interactive={interactive}
                humanColor={g.turn}
                humanTurn={true}
                getTargets={getTargets}
                onMove={onMove}
                lastMove={last}
                checkSquare={checkSq}
              >
                {arrow && (
                  <svg viewBox="0 0 8 8" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 8 }}>
                    <defs>
                      <marker id="ahead" markerWidth="2.6" markerHeight="2.6" refX="1.3" refY="1.3" orient="auto">
                        <path d="M0,0 L2.6,1.3 L0,2.6 z" fill="rgba(132,189,116,.92)" />
                      </marker>
                    </defs>
                    <line x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2} stroke="rgba(132,189,116,.92)" strokeWidth="0.2" strokeLinecap="round" markerEnd="url(#ahead)" />
                  </svg>
                )}
                {promo.current && (
                  <div onClick={() => { promo.current = null; refresh(); }} style={{ position: "absolute", inset: 0, background: "rgba(10,10,13,.6)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(3px)", zIndex: 25, borderRadius: 7 }}>
                    <div style={{ background: "#23232c", border: `1px solid ${color.borderStrong}`, borderRadius: 16, padding: 18, display: "flex", gap: 8 }}>
                      {["Q", "R", "B", "N"].map((t) => (
                        <button key={t} onClick={(e) => { e.stopPropagation(); pickPromo(t); }} style={{ width: 54, height: 54, borderRadius: 12, background: "#2c2c36", border: `1px solid ${color.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 33, color: "#f3f1ec", WebkitTextStroke: "1.1px #4a4a4a" }}>{GLYPH[t]}</button>
                      ))}
                    </div>
                  </div>
                )}
              </InteractiveBoard>
            </div>
          </div>

          {/* engine line */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", ...card, borderRadius: 12 }}>
            <div style={{ width: 9, height: 9, borderRadius: "50%", background: engineOn.current ? "#86bd74" : "#55555e", boxShadow: engineOn.current ? "0 0 8px rgba(134,189,116,.6)" : "none", flexShrink: 0 }} />
            <div style={{ fontFamily: font.mono, fontSize: 18, fontWeight: 600, color: color.text, minWidth: 62 }}>{evalNum}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase" }}>OpenChess Cloud · depth {depth}</div>
              <div style={{ fontSize: 13.5, color: "#b6b6c0", fontFamily: font.mono, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{engineOn.current ? pvText : "Engine off"}</div>
            </div>
            <button onClick={toggleEngine} style={togStyle(engineOn.current)}>{engineOn.current ? "on" : "off"}</button>
          </div>
        </section>

        <aside style={{ flex: "0 1 360px", minWidth: 300, width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 12 }}>
          {/* import a game from chess.com / lichess */}
          <div style={{ ...card, padding: "13px 15px" }}>
            <div style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase", marginBottom: 7 }}>Import game</div>
            <form onSubmit={(e) => { e.preventDefault(); importGame(importField.current?.value || ""); }} style={{ display: "flex", gap: 6 }}>
              <input ref={importField} placeholder="Paste a chess.com or lichess link" defaultValue={sp.get("import") || sp.get("game") || ""} spellCheck={false} style={{ flex: 1, minWidth: 0, background: color.inset, border: `1px solid ${color.border}`, borderRadius: 8, padding: "8px 10px", fontSize: 12, color: "#cfcfd6", outline: "none", fontFamily: font.mono }} />
              <button type="submit" disabled={importing.current} style={{ padding: "0 14px", borderRadius: 8, background: gradient.accent, color: color.accentInk, fontSize: 12.5, fontWeight: 700, opacity: importing.current ? 0.6 : 1 }}>{importing.current ? "…" : "Import"}</button>
            </form>
            {importInfo.current && <div style={{ fontSize: 12, color: "#86a25e", marginTop: 7 }}>✓ {importInfo.current} — analysing below</div>}
            {importErr.current && <div style={{ fontSize: 12, color: "#e0726a", marginTop: 7 }}>{importErr.current}</div>}
          </div>
          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "13px 15px", borderBottom: `1px solid ${color.borderSoft}` }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, color: color.accent }}>◳</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase" }}>Opening</div>
                <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{op.name}</div>
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 600, color: color.textMute, fontFamily: font.mono }}>{op.eco}</span>
            </div>

            <div ref={movesEl} style={{ height: 178, overflowY: "auto", padding: "6px 8px" }}>
              {hist.length === 0 ? (
                <div style={{ padding: "22px 12px", textAlign: "center", color: "#5e5e68", fontSize: 13 }}>Play moves or paste a PGN to begin.</div>
              ) : (
                rows.map((row, ri) => {
                  const cell = (mv: MoveRecord | undefined, ply: number, idx: number) => {
                    if (!mv) return null;
                    const glyph = annByPly.current[idx] || "";
                    return (
                      <button className="ocmv" onClick={() => gotoPly(ply)} style={{ display: "flex", alignItems: "center", textAlign: "left", padding: "5px 8px", borderRadius: 6, fontSize: 13.5, fontFamily: font.mono, fontWeight: ply === curPly ? 600 : 500, color: ply === curPly ? color.accentInk : "#d4d4da", background: ply === curPly ? color.accent : "transparent" }}>
                        {mv.san}
                        <span style={{ marginLeft: 2, fontWeight: 700, color: ANN_COLORS[glyph] || "transparent" }}>{glyph}</span>
                      </button>
                    );
                  };
                  return (
                    <div key={ri} style={{ display: "grid", gridTemplateColumns: "30px 1fr 1fr", alignItems: "stretch", borderRadius: 6 }}>
                      <span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 8, fontSize: 12, color: "#5e5e68", fontFamily: font.mono }}>{row.num}</span>
                      {cell(row.w, row.wPly, row.wIdx)}
                      {row.b && cell(row.b, row.bPly, row.bIdx)}
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ padding: "9px 12px", borderTop: `1px solid ${color.borderSoft}` }}>
              <div style={{ position: "relative", height: 64, borderRadius: 8, background: color.inset, overflow: "hidden", cursor: "pointer" }}>
                <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 1, background: "rgba(255,255,255,.07)" }} />
                {n > 1 ? (
                  <svg viewBox="0 0 100 64" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
                    <path d={area} fill="rgba(183,148,246,.16)" />
                    <path d={path} fill="none" stroke="#bda1f7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    {evalMarkers.map((mk, i) => <circle key={i} cx={mk.x} cy={mk.y} r="1.6" fill={mk.color} vectorEffect="non-scaling-stroke" />)}
                    <line x1={plyCursorX} y1="0" x2={plyCursorX} y2="64" stroke="rgba(255,255,255,.4)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  </svg>
                ) : (
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, color: "#4e4e58" }}>Evaluation graph</div>
                )}
                <div onClick={onGraphClick} style={{ position: "absolute", inset: 0 }} />
              </div>
            </div>

            <div style={{ display: "flex", gap: 4, padding: 8, borderTop: `1px solid ${color.borderSoft}` }}>
              <button className="occtl" onClick={navFirst} style={ctl}>≪</button>
              <button className="occtl" onClick={navPrev} style={ctl}>‹</button>
              <button className="occtl" onClick={navNext} style={ctl}>›</button>
              <button className="occtl" onClick={navLast} style={ctl}>≫</button>
              <button className="occtl" onClick={flip} title="Flip" style={ctl}>⇅</button>
              <button className="occtl" onClick={toggleArrow} title="Best move arrow" style={{ ...ctl, color: showArrow.current && engineOn.current ? "#86bd74" : color.textDim, background: showArrow.current && engineOn.current ? "rgba(132,189,116,.14)" : color.raised }}>➹</button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button className="ocbtn" onClick={requestAnalysis} disabled={analyzing.current} style={{ flex: 1, height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 13.5, opacity: analyzing.current ? 0.7 : 1 }}>{analyzing.current ? `Analysing ${progress.current}…` : analyzed.current ? "Re-analyse game" : "Request analysis"}</button>
            <Link to="/game" className="ocghost" style={{ flex: 1, height: 44, ...card, borderRadius: 11, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", justifyContent: "center" }}>Practice vs bot</Link>
          </div>

          {accuracyCards && (
            <div style={{ display: "flex", gap: 8 }}>
              {accuracyCards.map((a) => (
                <div key={a.label} style={{ flex: 1, ...card, borderRadius: 12, padding: "11px 13px" }}>
                  <div style={{ fontSize: 12, color: color.textMute }}>{a.label}</div>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 7, marginTop: 3 }}>
                    <span style={{ fontSize: 20, fontWeight: 700, fontFamily: font.mono, color: a.color }}>{a.value}</span>
                    <span style={{ fontSize: 11.5, color: color.textFaint }}>{a.sub}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ ...card, padding: "13px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                <span style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase" }}>FEN</span>
                <button onClick={copyFen} style={{ fontSize: 11.5, color: color.accent, fontWeight: 600 }}>Copy</button>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <input ref={fenField} key={g.fen()} defaultValue={g.fen()} spellCheck={false} style={{ flex: 1, minWidth: 0, background: color.inset, border: `1px solid ${color.border}`, borderRadius: 8, padding: "8px 10px", fontSize: 11.5, color: "#cfcfd6", outline: "none", fontFamily: font.mono }} />
                <button className="ocghost" onClick={loadFen} style={{ padding: "0 13px", borderRadius: 8, background: color.raised2, border: `1px solid ${color.border}`, fontSize: 12.5, fontWeight: 600, color: "#d7d7dd" }}>Load</button>
              </div>
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                <span style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".04em", textTransform: "uppercase" }}>PGN</span>
                <button onClick={copyPgn} style={{ fontSize: 11.5, color: color.accent, fontWeight: 600 }}>Copy</button>
              </div>
              <textarea ref={pgnField} spellCheck={false} placeholder="1. e4 e5 2. Nf3 ..." style={{ width: "100%", height: 64, resize: "vertical", background: color.inset, border: `1px solid ${color.border}`, borderRadius: 8, padding: "8px 10px", fontSize: 11.5, lineHeight: 1.5, color: "#cfcfd6", outline: "none", fontFamily: font.mono }} />
              <button className="ocghost" onClick={loadPgn} style={{ width: "100%", marginTop: 6, height: 34, borderRadius: 8, background: color.raised2, border: `1px solid ${color.border}`, fontSize: 12.5, fontWeight: 600, color: "#d7d7dd" }}>Import PGN</button>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
