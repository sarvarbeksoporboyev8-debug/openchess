// Puzzles — ported from Puzzles.dc.html. Train / Streak / Storm / Racer + Dashboard.
// Board input goes through the shared InteractiveBoard; solution lines are computed
// from the bundled mate puzzles via a small mate solver (engine make/unmake).
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";
import type { Move } from "../engine/chess";
import { color, font } from "../theme/tokens";

type Mode = "train" | "streak" | "storm" | "racer" | "dashboard";
interface Puzzle { fen: string; mateIn: number; theme: string; rating: number }
interface SolStep { from: number; to: number; promo: string | null; opp?: boolean }
interface Racer { name: string; score: number; spd: number }

const PUZZLES: Puzzle[] = [
  { fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", mateIn: 1, theme: "Back-rank mate", rating: 760 },
  { fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1", mateIn: 1, theme: "Mating attack", rating: 540 },
  { fen: "7k/8/6K1/6Q1/8/8/8/8 w - - 0 1", mateIn: 1, theme: "Queen mate", rating: 690 },
  { fen: "6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1", mateIn: 1, theme: "Smothered mate", rating: 1290 },
  { fen: "7k/6pp/8/8/8/8/8/R5K1 w - - 0 1", mateIn: 1, theme: "Back-rank mate", rating: 710 },
  { fen: "2r3k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1", mateIn: 1, theme: "Back-rank mate", rating: 880 },
  { fen: "6k1/5p1p/8/8/8/8/3Q4/4R1K1 w - - 0 1", mateIn: 2, theme: "Mate in two", rating: 1520 },
  { fen: "3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", mateIn: 1, theme: "Back-rank mate", rating: 830 },
  { fen: "6k1/5p1p/8/8/8/8/8/2Q1R1K1 w - - 0 1", mateIn: 2, theme: "Mate in two", rating: 1610 },
];

function findMate(g: any, plies: number): Move | null {
  for (const m of g.legalMoves()) {
    const snap = g._snap();
    g._applyRaw(m);
    let good = false;
    if (g.legalMoves().length === 0 && g.inCheck()) good = true;
    else if (plies > 1) {
      const opp = g.legalMoves();
      if (opp.length) {
        good = true;
        for (const r of opp) {
          const s2 = g._snap();
          g._applyRaw(r);
          const sub = findMate(g, plies - 1);
          g._restore(s2);
          if (!sub) { good = false; break; }
        }
      }
    }
    g._restore(snap);
    if (good) return m;
  }
  return null;
}

function buildSolution(fen: string, mateIn: number): SolStep[] {
  const g = new ChessGame(fen);
  const line: SolStep[] = [];
  let plies = mateIn;
  for (let guard = 0; guard < 8; guard++) {
    const m = findMate(g, plies);
    if (!m) break;
    line.push({ from: m.from, to: m.to, promo: m.promotion || null });
    g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
    if (g.legalMoves().length === 0) break;
    const r = g.legalMoves()[0];
    line.push({ from: r.from, to: r.to, promo: r.promotion || null, opp: true });
    g.move(r.from, r.to, r.promotion ? r.promotion.toUpperCase() : null);
    plies -= 1;
  }
  return line;
}

const mmss = (s: number) => `${(s / 60) | 0}:${String(s % 60).padStart(2, "0")}`;

export default function Puzzles() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;

  const mode = useRef<Mode>("train");
  const orientation = useRef<"white" | "black">("white");
  const order = useRef<number[]>([]);
  const pi = useRef(0);
  const puzzle = useRef<Puzzle | null>(null);
  const pg = useRef<InstanceType<typeof ChessGame> | null>(null);
  const sol = useRef<SolStep[]>([]);
  const solIndex = useRef(0);
  const status = useRef<"solving" | "progress" | "solved" | "incorrect" | "revealed" | "over">("solving");
  const lastMove = useRef<{ from: number; to: number } | null>(null);
  const wrongFlash = useRef<number>(-1);
  const hintSq = useRef<number>(-1);
  const failedThis = useRef(false);
  const userRating = useRef(1532);
  const lastDelta = useRef(0);
  const sessionStreak = useRef(0);
  const streakCount = useRef(0);
  const streakBest = useRef(0);
  const streakOver = useRef(false);
  const stormTime = useRef(180);
  const stormScore = useRef(0);
  const stormCombo = useRef(0);
  const stormOver = useRef(false);
  const racerTime = useRef(90);
  const racerScore = useRef(0);
  const racers = useRef<Racer[]>([]);
  const racerOver = useRef(false);
  const stormTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const racerTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const actx = useRef<AudioContext | null>(null);

  useEffect(() => {
    order.current = shuffle();
    pi.current = 0;
    loadPuzzle();
    return () => stopTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopTimers() {
    if (stormTimer.current) clearInterval(stormTimer.current);
    if (racerTimer.current) clearInterval(racerTimer.current);
  }
  function shuffle() {
    const a = PUZZLES.map((_, i) => i);
    for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function loadPuzzle() {
    const p = PUZZLES[order.current[pi.current]];
    puzzle.current = p;
    pg.current = new ChessGame(p.fen);
    sol.current = buildSolution(p.fen, p.mateIn);
    solIndex.current = 0;
    status.current = "solving";
    lastMove.current = null;
    wrongFlash.current = -1;
    hintSq.current = -1;
    failedThis.current = false;
    lastDelta.current = 0;
    orientation.current = pg.current.turn === "w" ? "white" : "black";
    refresh();
  }
  function nextPuzzle() {
    pi.current = (pi.current + 1) % order.current.length;
    if (pi.current === 0) order.current = shuffle();
    loadPuzzle();
  }

  const overlayOn = () =>
    (mode.current === "streak" && streakOver.current) ||
    (mode.current === "storm" && stormOver.current) ||
    (mode.current === "racer" && racerOver.current);

  const setMode = (m: Mode) => {
    mode.current = m;
    stopTimers();
    if (m === "train") sessionStreak.current = 0;
    if (m === "streak") { streakCount.current = 0; streakOver.current = false; }
    if (m === "storm") {
      stormTime.current = 180; stormScore.current = 0; stormCombo.current = 0; stormOver.current = false;
      stormTimer.current = setInterval(() => {
        stormTime.current--;
        if (stormTime.current <= 0) { stormTime.current = 0; stormOver.current = true; if (stormTimer.current) clearInterval(stormTimer.current); }
        refresh();
      }, 1000);
    }
    if (m === "racer") {
      racerTime.current = 90; racerScore.current = 0; racerOver.current = false;
      racers.current = ["puzzle_panda", "tempo_tom", "fork_finder", "mate_magnet", "swift_sicilian"].map((n) => ({ name: n, score: 0, spd: 0.4 + Math.random() * 0.42 }));
      racerTimer.current = setInterval(() => {
        racerTime.current--;
        for (const r of racers.current) if (Math.random() < r.spd) r.score = Math.min(25, r.score + 1);
        if (racerTime.current <= 0) { racerTime.current = 0; racerOver.current = true; if (racerTimer.current) clearInterval(racerTimer.current); }
        refresh();
      }, 1000);
    }
    if (m !== "dashboard") { order.current = shuffle(); pi.current = 0; loadPuzzle(); }
    refresh();
  };

  const getTargets = (sq: number) => pg.current!.legalMovesFrom(sq).map((m) => m.to);

  function onMove(from: number, to: number) {
    const g = pg.current!;
    const m = g.legalMovesFrom(from).find((x) => x.to === to);
    if (!m) { refresh(); return; }
    const exp = sol.current[solIndex.current];
    if (exp && exp.from === from && exp.to === to) {
      g.move(from, to, m.promotion ? m.promotion.toUpperCase() : null);
      lastMove.current = { from, to };
      solIndex.current++;
      hintSq.current = -1;
      sound(g.inCheck() ? "check" : "move");
      if (solIndex.current >= sol.current.length) { solved(); return; }
      status.current = "progress";
      refresh();
      setTimeout(() => {
        if (status.current !== "progress") return;
        const o = sol.current[solIndex.current];
        g.move(o.from, o.to, o.promo ? o.promo.toUpperCase() : null);
        lastMove.current = { from: o.from, to: o.to };
        solIndex.current++;
        status.current = "solving";
        sound("move");
        refresh();
      }, 430);
    } else {
      wrong(to);
    }
  }

  const delta = (ok: boolean) => {
    const base = (puzzle.current!.rating - userRating.current) / 40;
    return ok ? Math.max(5, Math.min(16, Math.round(8 + base))) : -Math.max(5, Math.min(16, Math.round(8 - base)));
  };

  function solved() {
    sound("end");
    status.current = "solved";
    if (mode.current === "train") {
      if (!failedThis.current) { const d = delta(true); userRating.current += d; lastDelta.current = d; sessionStreak.current++; }
      setTimeout(nextPuzzle, 1050);
    } else if (mode.current === "streak") {
      streakCount.current++; streakBest.current = Math.max(streakBest.current, streakCount.current);
      setTimeout(nextPuzzle, 620);
    } else if (mode.current === "storm") {
      stormScore.current++; stormCombo.current++; stormTime.current = Math.min(999, stormTime.current + 1);
      setTimeout(nextPuzzle, 320);
    } else if (mode.current === "racer") {
      racerScore.current = Math.min(25, racerScore.current + 1);
      setTimeout(nextPuzzle, 320);
    }
    refresh();
  }
  function wrong(to: number) {
    sound("wrong");
    wrongFlash.current = to;
    if (mode.current === "train") {
      status.current = "incorrect";
      sessionStreak.current = 0;
      if (!failedThis.current) { failedThis.current = true; const d = delta(false); userRating.current += d; lastDelta.current = d; }
      refresh();
      setTimeout(() => { if (status.current === "incorrect") { status.current = "solving"; wrongFlash.current = -1; refresh(); } }, 850);
    } else if (mode.current === "streak") {
      status.current = "over"; streakOver.current = true; refresh();
    } else if (mode.current === "storm") {
      stormCombo.current = 0; stormTime.current = Math.max(0, stormTime.current - 4); refresh();
      setTimeout(() => { wrongFlash.current = -1; refresh(); }, 480);
    } else {
      refresh();
      setTimeout(() => { wrongFlash.current = -1; refresh(); }, 480);
    }
  }

  const hint = () => {
    if (status.current !== "solving" && status.current !== "progress") return;
    const exp = sol.current[solIndex.current];
    if (exp) { hintSq.current = exp.from; refresh(); }
  };
  const solution = () => {
    if (overlayOn()) return;
    if (mode.current === "train" && !failedThis.current) {
      failedThis.current = true; sessionStreak.current = 0;
      const d = delta(false); userRating.current += d; lastDelta.current = d;
    }
    status.current = "revealed";
    playSolution();
  };
  function playSolution() {
    const step = () => {
      if (solIndex.current >= sol.current.length) {
        status.current = "revealed"; refresh();
        setTimeout(() => { if (mode.current === "train") nextPuzzle(); }, 1100);
        return;
      }
      const mv = sol.current[solIndex.current];
      pg.current!.move(mv.from, mv.to, mv.promo ? mv.promo.toUpperCase() : null);
      lastMove.current = { from: mv.from, to: mv.to };
      solIndex.current++;
      sound("move");
      refresh();
      setTimeout(step, 520);
    };
    step();
  }
  const skip = () => { if (!overlayOn()) nextPuzzle(); };
  const restart = () => setMode(mode.current);

  function sound(type: string) {
    try {
      if (!actx.current) actx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      const ac = actx.current!;
      const now = ac.currentTime;
      const blip = (f: number, t0: number, dur: number, vol: number) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0, now + t0); g.gain.linearRampToValueAtTime(vol, now + t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
        o.connect(g); g.connect(ac.destination); o.start(now + t0); o.stop(now + t0 + dur);
      };
      if (type === "wrong") { blip(200, 0, 0.16, 0.16); blip(150, 0.05, 0.18, 0.12); }
      else if (type === "end") { blip(523, 0, 0.12, 0.15); blip(659, 0.1, 0.14, 0.14); blip(784, 0.22, 0.2, 0.13); }
      else if (type === "check") { blip(660, 0, 0.1, 0.14); }
      else blip(440, 0, 0.08, 0.12);
    } catch {}
  }

  // racer standings (incl. you)
  const racerRows = () => {
    const all = [...racers.current.map((r) => ({ name: r.name, score: r.score, you: false })), { name: "alex_knight (you)", score: racerScore.current, you: true }];
    all.sort((a, b) => b.score - a.score);
    return all.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, you: r.you }));
  };
  const racerPlace = () => {
    const rows = racerRows();
    const p = rows.findIndex((r) => r.you) + 1;
    const sfx = p === 1 ? "st" : p === 2 ? "nd" : p === 3 ? "rd" : "th";
    return `Finished ${p}${sfx} of ${rows.length}`;
  };

  const tab = (m: Mode, label: string): CSSProperties => ({ padding: "11px 16px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: mode.current === m ? color.text : color.textMute, borderBottom: `2px solid ${mode.current === m ? color.accent : "transparent"}`, marginBottom: -1, transition: "all .12s" });
  const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14 };

  const TABS: [Mode, string][] = [["train", "Train"], ["streak", "Streak"], ["storm", "Storm"], ["racer", "Racer"], ["dashboard", "Dashboard"]];

  const Tabs = (
    <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: `1px solid ${color.border}`, overflowX: "auto", scrollbarWidth: "none" }}>
      {TABS.map(([m, label]) => <button key={m} className="octab" onClick={() => setMode(m)} style={tab(m, label)}>{label}</button>)}
    </div>
  );

  // ----- DASHBOARD -----
  if (mode.current === "dashboard") {
    const themes: [string, number, number, string][] = [["Back rank", 142, 88, "♜"], ["Fork", 206, 81, "♞"], ["Pin", 168, 79, "◎"], ["Skewer", 94, 84, "↗"], ["Discovered attack", 73, 72, "✦"], ["Mate in 2", 121, 68, "♛"], ["Endgame", 187, 76, "♚"], ["Sacrifice", 58, 64, "✸"], ["Deflection", 66, 70, "⤳"]];
    const hist = [1410, 1428, 1440, 1422, 1455, 1488, 1470, 1502, 1521, 1509, 1528, 1532];
    const min = Math.min(...hist) - 15, max = Math.max(...hist) + 15;
    const xOf = (i: number) => (i / (hist.length - 1)) * 100;
    const yOf = (v: number) => 48 - ((v - min) / (max - min)) * 46;
    const ratingPath = "M " + hist.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ");
    const ratingArea = "M 0 50 L " + hist.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ") + " L 100 50 Z";
    const statCards = [
      { label: "Puzzle rating", value: userRating.current, color: color.accent, sub: "Top 12%" },
      { label: "Solved", value: "1,114", color: color.text, sub: "all time" },
      { label: "Best streak", value: 38, color: "#86a25e", sub: "personal best" },
      { label: "Accuracy", value: "79%", color: color.text, sub: "last 90 days" },
    ];
    return (
      <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 40px", width: "100%" }}>
        <div style={{ width: "100%", maxWidth: 1120 }}>
          {Tabs}
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {statCards.map((s) => (
                <div key={s.label} style={{ ...card, flex: "1 1 160px", padding: "16px 18px" }}>
                  <div style={{ fontSize: 12.5, color: color.textMute }}>{s.label}</div>
                  <div style={{ fontSize: 27, fontWeight: 800, fontFamily: font.mono, marginTop: 3, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize: 12, color: color.textFaint }}>{s.sub}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
              <div style={{ ...card, flex: "2 1 440px", padding: 18 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                  <span style={{ fontSize: 15, fontWeight: 700 }}>Puzzle rating</span>
                  <span style={{ fontSize: 12.5, color: "#86a25e", fontWeight: 600 }}>+122 this month</span>
                </div>
                <div style={{ position: "relative", height: 150 }}>
                  <svg viewBox="0 0 100 50" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
                    <path d={ratingArea} fill="rgba(183,148,246,.13)" />
                    <path d={ratingPath} fill="none" stroke="#bda1f7" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
                  </svg>
                </div>
              </div>
              <div style={{ ...card, flex: "1 1 280px", padding: 18 }}>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>By theme</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
                  {themes.slice(0, 6).map(([name, , acc]) => (
                    <div key={name}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 5 }}>
                        <span style={{ color: "#d4d4da" }}>{name}</span>
                        <span style={{ color: color.textMute, fontFamily: font.mono }}>{acc}%</span>
                      </div>
                      <div style={{ height: 7, borderRadius: 4, background: color.raised2, overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${acc}%`, background: "linear-gradient(90deg,#9a73ef,#bda1f7)" }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div style={{ ...card, padding: 18 }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Practice a theme</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 10 }}>
                {themes.map(([name, count, , icon]) => (
                  <button key={name} onClick={() => setMode("train")} className="ocghost" style={{ textAlign: "left", background: color.raised, border: `1px solid ${color.border}`, borderRadius: 12, padding: "13px 15px" }}>
                    <div style={{ fontSize: 19, marginBottom: 6 }}>{icon}</div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{name}</div>
                    <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono }}>{count} solved</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // ----- SOLVER -----
  const g = pg.current;
  if (!g || !puzzle.current) return <main style={{ flex: 1 }} />;
  const p = puzzle.current;
  const interactive = status.current === "solving" && !overlayOn();
  const checkSq = g.inCheck() ? g.findKing(g.turn) : -1;
  const modeMeta: Record<string, [string, string, string]> = {
    train: ["◎", "Puzzle training", "Find the best move"],
    streak: ["⚡", "Puzzle Streak", "Solve until you miss"],
    storm: ["⛈", "Puzzle Storm", "As many as you can in 3:00"],
    racer: ["🏁", "Puzzle Racer", "Race other solvers"],
  };
  const mm = modeMeta[mode.current] || ["◎", "Puzzles", ""];

  const st = status.current;
  let statusIcon = "○", statusTitle = "Your move", statusSub = p.mateIn === 1 ? "Mate in one" : "Mate in two";
  let statusColor = "#d4d4da";
  let statusBg: string = color.inset, statusBorder: string = color.border;
  if (st === "progress") { statusIcon = "◆"; statusTitle = "Good — keep going"; statusSub = "Find the finish"; statusColor = "#86a25e"; statusBg = "rgba(124,140,94,.08)"; statusBorder = "rgba(124,140,94,.2)"; }
  else if (st === "solved") { statusIcon = "✓"; statusTitle = "Solved!"; statusSub = mode.current === "train" ? "Next puzzle…" : "Nice"; statusColor = "#a3c168"; statusBg = "rgba(124,140,94,.1)"; statusBorder = "rgba(124,140,94,.25)"; }
  else if (st === "incorrect") { statusIcon = "✕"; statusTitle = "Not the move"; statusSub = "Try again"; statusColor = "#e0726a"; statusBg = "rgba(200,90,80,.1)"; statusBorder = "rgba(200,90,80,.25)"; }
  else if (st === "revealed") { statusIcon = "◈"; statusTitle = "Solution"; statusSub = "Watch the line"; statusColor = color.accent; statusBg = "rgba(183,148,246,.1)"; statusBorder = "rgba(183,148,246,.22)"; }

  let ov: { icon: string; label: string; value: number; sub: string; btn: string } | null = null;
  if (overlayOn()) {
    if (mode.current === "streak") ov = { icon: "⚡", label: "Streak over", value: streakCount.current, sub: "Best this session · " + streakBest.current, btn: "New streak" };
    else if (mode.current === "storm") ov = { icon: "⛈", label: "Time!", value: stormScore.current, sub: "puzzles solved · combo ×" + stormCombo.current, btn: "Play again" };
    else ov = { icon: "🏁", label: "Race finished", value: racerScore.current, sub: racerPlace(), btn: "Race again" };
  }
  const comboPct = Math.min(100, (stormCombo.current % 10) * 10);

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 40px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1120 }}>
        {Tabs}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start", justifyContent: "center" }}>
          <section style={{ flex: "1 1 420px", minWidth: 300, maxWidth: "min(620px, calc(100vh - 200px))", position: "relative" }}>
            <InteractiveBoard
              board={g.board}
              orientation={orientation.current}
              interactive={interactive}
              humanColor={g.turn}
              humanTurn={true}
              getTargets={getTargets}
              onMove={onMove}
              lastMove={lastMove.current}
              checkSquare={checkSq}
              hintSquare={hintSq.current}
              wrongSquare={wrongFlash.current}
            >
              {ov && (
                <div style={{ position: "absolute", inset: 0, background: "rgba(11,11,14,.78)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 25, borderRadius: 7, padding: 16 }}>
                  <div style={{ background: "#1d1d25", border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: 26, width: 280, textAlign: "center", animation: "ocpop .2s ease", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
                    <div style={{ width: 54, height: 54, borderRadius: 15, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, background: "rgba(183,148,246,.14)" }}>{ov.icon}</div>
                    <div style={{ fontSize: 13, color: color.textMute, marginTop: 14, letterSpacing: ".03em", textTransform: "uppercase" }}>{ov.label}</div>
                    <div style={{ fontSize: 42, fontWeight: 800, fontFamily: font.mono, letterSpacing: "-.02em", marginTop: 2, color: color.accent }}>{ov.value}</div>
                    <div style={{ fontSize: 13, color: color.textMute, marginTop: 4 }}>{ov.sub}</div>
                    <button className="ocbtn" onClick={restart} style={{ width: "100%", height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 15, marginTop: 18 }}>{ov.btn}</button>
                  </div>
                </div>
              )}
            </InteractiveBoard>
          </section>

          <aside style={{ flex: "0 1 330px", minWidth: 300, width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ ...card, padding: "16px 17px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 14 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, color: color.accent }}>{mm[0]}</div>
                <div><div style={{ fontSize: 16, fontWeight: 700 }}>{mm[1]}</div><div style={{ fontSize: 12.5, color: color.textMute }}>{mm[2]}</div></div>
              </div>

              {mode.current === "train" && (
                <div style={{ display: "flex", gap: 10 }}>
                  <div style={{ flex: 1, background: color.inset, borderRadius: 11, padding: "11px 13px" }}>
                    <div style={{ fontSize: 11.5, color: color.textMute }}>Your rating</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                      <span style={{ fontSize: 24, fontWeight: 700, fontFamily: font.mono }}>{userRating.current}</span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: lastDelta.current > 0 ? "#a3c168" : lastDelta.current < 0 ? "#e0726a" : "transparent" }}>{lastDelta.current ? (lastDelta.current > 0 ? "+" + lastDelta.current : lastDelta.current) : ""}</span>
                    </div>
                  </div>
                  <div style={{ flex: 1, background: color.inset, borderRadius: 11, padding: "11px 13px" }}>
                    <div style={{ fontSize: 11.5, color: color.textMute }}>Session</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                      <span style={{ fontSize: 24, fontWeight: 700, fontFamily: font.mono, color: color.accent }}>{sessionStreak.current}</span>
                      <span style={{ fontSize: 12, color: color.textFaint }}>solved</span>
                    </div>
                  </div>
                </div>
              )}
              {mode.current === "streak" && (
                <div style={{ textAlign: "center", padding: "8px 0 4px" }}>
                  <div style={{ fontSize: 12, color: color.textMute, letterSpacing: ".04em", textTransform: "uppercase" }}>Current streak</div>
                  <div style={{ fontSize: 52, fontWeight: 800, fontFamily: font.mono, lineHeight: 1.05, color: color.accent }}>{streakCount.current}</div>
                  <div style={{ fontSize: 12.5, color: color.textFaint }}>Best this session · {streakBest.current}</div>
                </div>
              )}
              {mode.current === "storm" && (
                <>
                  <div style={{ display: "flex", gap: 10, marginBottom: 11 }}>
                    <div style={{ flex: 1, background: color.inset, borderRadius: 11, padding: "11px 13px", textAlign: "center" }}>
                      <div style={{ fontSize: 11.5, color: color.textMute }}>Time</div>
                      <div style={{ fontSize: 24, fontWeight: 700, fontFamily: font.mono, color: stormTime.current <= 20 ? "#e0726a" : color.text }}>{mmss(stormTime.current)}</div>
                    </div>
                    <div style={{ flex: 1, background: color.inset, borderRadius: 11, padding: "11px 13px", textAlign: "center" }}>
                      <div style={{ fontSize: 11.5, color: color.textMute }}>Score</div>
                      <div style={{ fontSize: 24, fontWeight: 700, fontFamily: font.mono, color: color.accent }}>{stormScore.current}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: color.textMute, marginBottom: 5, display: "flex", justifyContent: "space-between" }}><span>Combo</span><span style={{ color: "#86a25e", fontWeight: 600 }}>×{stormCombo.current}</span></div>
                  <div style={{ height: 8, borderRadius: 5, background: color.raised2, overflow: "hidden" }}><div style={{ height: "100%", width: `${comboPct}%`, background: "linear-gradient(90deg,#86a25e,#bda1f7)", transition: "width .2s" }} /></div>
                </>
              )}

              <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 11, background: statusBg, border: `1px solid ${statusBorder}`, display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 17 }}>{statusIcon}</span>
                <div><div style={{ fontSize: 14, fontWeight: 600, color: statusColor }}>{statusTitle}</div><div style={{ fontSize: 12, color: color.textMute }}>{statusSub}</div></div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: color.textDim, background: "#262630", borderRadius: 6, padding: "4px 9px" }}>{p.theme}</span>
                <span style={{ fontSize: 11.5, color: color.textFaint, fontFamily: font.mono, marginLeft: "auto" }}>Puzzle {p.rating}</span>
              </div>
            </div>

            {mode.current === "racer" && (
              <div style={{ ...card, padding: "13px 15px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 11 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Race standings</span>
                  <span style={{ fontSize: 12.5, color: color.live, fontFamily: font.mono, fontWeight: 600 }}>{mmss(racerTime.current)}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  {racerRows().map((r) => (
                    <div key={r.name} style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <span style={{ fontSize: 11, width: 14, color: color.textFaint, fontFamily: font.mono }}>{r.rank}</span>
                      <span style={{ fontSize: 12.5, fontWeight: r.you ? 700 : 500, color: r.you ? color.accent : "#d4d4da", width: 92, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                      <div style={{ flex: 1, height: 7, borderRadius: 4, background: color.raised2, overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.min(100, (r.score / 25) * 100)}%`, background: r.you ? "linear-gradient(90deg,#bda1f7,#9a73ef)" : "#5a6a48", transition: "width .3s" }} /></div>
                      <span style={{ fontSize: 12, fontFamily: font.mono, color: "#cfcfd6", width: 18, textAlign: "right" }}>{r.score}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button className="ocghost" onClick={hint} style={{ flex: 1, height: 42, borderRadius: 11, background: color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5 }}>Hint</button>
              <button className="ocghost" onClick={solution} style={{ flex: 1, height: 42, borderRadius: 11, background: color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5 }}>Solution</button>
              <button className="ocbtn" onClick={skip} style={{ flex: 1, height: 42, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 13.5 }}>{st === "solved" || st === "revealed" ? "Next" : "Skip"}</button>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
