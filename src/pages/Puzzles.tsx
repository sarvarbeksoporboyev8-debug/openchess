// Puzzles — Train / Streak / Storm / Racer + Dashboard. Puzzles are served from the
// backend (a real, engine-verified set imported from the Lichess open DB). Each puzzle
// is a FEN + a UCI solution line whose first move is the opponent's setup move (played
// automatically); the solver then follows the stored line move-by-move.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

type Mode = "train" | "streak" | "storm" | "racer" | "dashboard";
interface Puzzle { id: string; fen: string; moves: string[]; rating: number; themes: string[] }
interface SolStep { from: number; to: number; promo: string | null }
interface Racer { name: string; score: number; spd: number }
interface PuzzleStats { solved: number; attempts: number; byTheme: { theme: string; solved: number; total: number }[] }

// engine squares are 0..63 with a8=0, h1=63 — convert a UCI coordinate move
const uciToStep = (uci: string): SolStep => ({
  from: (8 - Number(uci[1])) * 8 + (uci.charCodeAt(0) - 97),
  to: (8 - Number(uci[3])) * 8 + (uci.charCodeAt(2) - 97),
  promo: uci.length > 4 ? uci[4] : null,
});
const prettyTheme = (t?: string) => (t ? t.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim() : "Tactics");

const mmss = (s: number) => `${(s / 60) | 0}:${String(s % 60).padStart(2, "0")}`;

export default function Puzzles() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;
  const { user } = useSession();

  const mode = useRef<Mode>("train");
  const orientation = useRef<"white" | "black">("white");
  const queue = useRef<Puzzle[]>([]);
  const qi = useRef(0);
  const loading = useRef(false);
  const puzzle = useRef<Puzzle | null>(null);
  const pg = useRef<InstanceType<typeof ChessGame> | null>(null);
  const sol = useRef<SolStep[]>([]);
  const solIndex = useRef(0);
  const submitted = useRef(false);
  const puzzleStart = useRef(0);
  const stats = useRef<PuzzleStats | null>(null);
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
    fillQueue(true).then(loadCurrent);
    return () => stopTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopTimers() {
    if (stormTimer.current) clearInterval(stormTimer.current);
    if (racerTimer.current) clearInterval(racerTimer.current);
  }
  // fetch a fresh queue of real puzzles around the player's current rating
  async function fillQueue(replace: boolean) {
    if (loading.current) return;
    loading.current = true;
    try {
      const { puzzles } = await api.puzzleBatch(Math.round(userRating.current), 30);
      const mapped: Puzzle[] = puzzles
        .map((p) => ({ ...p, moves: String(p.moves).trim().split(/\s+/) }))
        // need a setup move + at least one reply; drop player-side underpromotions
        // (board input is from→to only and auto-queens, so it can't express them)
        .filter((p) => p.moves.length >= 2 && !p.moves.some((mv, i) => i % 2 === 1 && mv.length > 4 && mv[4] !== "q"));
      if (replace) { queue.current = mapped; qi.current = 0; }
      else queue.current = queue.current.concat(mapped);
    } catch { /* keep whatever we have */ }
    loading.current = false;
  }
  function loadCurrent() {
    const p = queue.current[qi.current];
    if (!p) { refresh(); return; }
    puzzle.current = p;
    const g = new ChessGame(p.fen);
    const steps = p.moves.map(uciToStep);
    // play the opponent's setup move automatically — the player solves from here
    const s0 = steps[0];
    g.move(s0.from, s0.to, s0.promo ? s0.promo.toUpperCase() : null);
    pg.current = g;
    sol.current = steps;
    solIndex.current = 1;
    status.current = "solving";
    lastMove.current = { from: s0.from, to: s0.to };
    wrongFlash.current = -1;
    hintSq.current = -1;
    failedThis.current = false;
    submitted.current = false;
    puzzleStart.current = Date.now();
    lastDelta.current = 0;
    orientation.current = g.turn === "w" ? "white" : "black";
    refresh();
  }
  function nextPuzzle() {
    qi.current++;
    // prefetch more before the queue runs dry so rapid modes never stall
    if (queue.current.length - qi.current < 6) fillQueue(false);
    if (qi.current >= queue.current.length) { fillQueue(true).then(loadCurrent); return; }
    loadCurrent();
  }
  function submitAttempt(ok: boolean) {
    const p = puzzle.current;
    if (!p || submitted.current) return;
    submitted.current = true;
    api.attemptPuzzle(p.id, ok, Date.now() - puzzleStart.current).catch(() => {});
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
      racers.current = ["Pacesetter A", "Pacesetter B", "Pacesetter C", "Pacesetter D", "Pacesetter E"].map((n) => ({ name: n, score: 0, spd: 0.4 + Math.random() * 0.42 }));
      racerTimer.current = setInterval(() => {
        racerTime.current--;
        for (const r of racers.current) if (Math.random() < r.spd) r.score = Math.min(25, r.score + 1);
        if (racerTime.current <= 0) { racerTime.current = 0; racerOver.current = true; if (racerTimer.current) clearInterval(racerTimer.current); }
        refresh();
      }, 1000);
    }
    if (m === "dashboard") { stats.current = null; api.puzzleStats().then((s) => { stats.current = s; refresh(); }).catch(() => {}); }
    else { fillQueue(true).then(loadCurrent); }
    refresh();
  };

  const getTargets = (sq: number) => pg.current!.legalMovesFrom(sq).map((m) => m.to);

  function onMove(from: number, to: number) {
    const g = pg.current!;
    const m = g.legalMovesFrom(from).find((x) => x.to === to);
    if (!m) { refresh(); return; }
    const exp = sol.current[solIndex.current];
    if (exp && exp.from === from && exp.to === to) {
      // follow the solution's promotion piece so queen-promo lines stay in sync
      // (underpromotion puzzles are filtered out of the queue, so exp.promo is q here)
      g.move(from, to, exp.promo ? exp.promo.toUpperCase() : (m.promotion ? "Q" : null));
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
    submitAttempt(!failedThis.current);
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
    failedThis.current = true; // a miss this puzzle — recorded for accuracy regardless of mode
    if (mode.current === "train") {
      status.current = "incorrect";
      sessionStreak.current = 0;
      if (lastDelta.current === 0) { const d = delta(false); userRating.current += d; lastDelta.current = d; }
      refresh();
      setTimeout(() => { if (status.current === "incorrect") { status.current = "solving"; wrongFlash.current = -1; refresh(); } }, 850);
    } else if (mode.current === "streak") {
      submitAttempt(false);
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
    if (mode.current === "train" && lastDelta.current === 0) {
      failedThis.current = true; sessionStreak.current = 0;
      const d = delta(false); userRating.current += d; lastDelta.current = d;
    }
    submitAttempt(false);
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
    const all = [...racers.current.map((r) => ({ name: r.name, score: r.score, you: false })), { name: (user?.username || "You") + " (you)", score: racerScore.current, you: true }];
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

  // ----- DASHBOARD ----- (real stats from the player's puzzle_attempts)
  if (mode.current === "dashboard") {
    const s = stats.current;
    const acc = s && s.attempts > 0 ? Math.round((s.solved / s.attempts) * 100) : 0;
    const statCards = [
      { label: "Puzzle rating", value: userRating.current, color: color.accent, sub: "this session" },
      { label: "Solved", value: s ? s.solved.toLocaleString() : "—", color: color.text, sub: "all time" },
      { label: "Attempts", value: s ? s.attempts.toLocaleString() : "—", color: color.text, sub: "all time" },
      { label: "Accuracy", value: s && s.attempts > 0 ? acc + "%" : "—", color: "#86a25e", sub: "all time" },
    ];
    const byTheme = s?.byTheme || [];
    return (
      <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 40px", width: "100%" }}>
        <div style={{ width: "100%", maxWidth: 1120 }}>
          {Tabs}
          {!user ? (
            <div style={{ ...card, padding: "26px 20px", color: color.textMute, fontSize: 14 }}>Sign in to track your puzzle stats — solved count, accuracy, and a breakdown by theme.</div>
          ) : !s ? (
            <div style={{ ...card, padding: "26px 20px", color: color.textMute, fontSize: 14 }}>Loading your stats…</div>
          ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {statCards.map((sc) => (
                <div key={sc.label} style={{ ...card, flex: "1 1 160px", padding: "16px 18px" }}>
                  <div style={{ fontSize: 12.5, color: color.textMute }}>{sc.label}</div>
                  <div style={{ fontSize: 27, fontWeight: 800, fontFamily: font.mono, marginTop: 3, color: sc.color }}>{sc.value}</div>
                  <div style={{ fontSize: 12, color: color.textFaint }}>{sc.sub}</div>
                </div>
              ))}
            </div>
            <div style={{ ...card, flex: "1 1 280px", padding: 18 }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Accuracy by theme</div>
              {byTheme.length === 0 ? (
                <div style={{ fontSize: 13.5, color: color.textFaint }}>Solve some puzzles to see your strengths by theme.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
                  {byTheme.map((t) => {
                    const pct = t.total > 0 ? Math.round((t.solved / t.total) * 100) : 0;
                    return (
                      <div key={t.theme}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 5 }}>
                          <span style={{ color: "#d4d4da" }}>{prettyTheme(t.theme)}</span>
                          <span style={{ color: color.textMute, fontFamily: font.mono }}>{pct}% <span style={{ color: color.textFaint }}>({t.solved}/{t.total})</span></span>
                        </div>
                        <div style={{ height: 7, borderRadius: 4, background: color.raised2, overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${pct}%`, background: "linear-gradient(90deg,#9a73ef,#bda1f7)" }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div style={{ ...card, padding: 18, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
              <div><div style={{ fontSize: 15, fontWeight: 700 }}>Keep training</div><div style={{ fontSize: 12.5, color: color.textMute, marginTop: 2 }}>Puzzles are picked to match your rating.</div></div>
              <button onClick={() => setMode("train")} className="ocbtn" style={{ height: 42, padding: "0 20px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 14 }}>Train</button>
            </div>
          </div>
          )}
        </div>
      </main>
    );
  }

  // ----- SOLVER -----
  const g = pg.current;
  if (!g || !puzzle.current) return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 40px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1120 }}>
        {Tabs}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 60, color: color.textMute, fontSize: 14 }}>Loading puzzles…</div>
      </div>
    </main>
  );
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
  let statusIcon = "○", statusTitle = "Your move", statusSub = "Find the best move";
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
                <span style={{ fontSize: 11, fontWeight: 600, color: color.textDim, background: "#262630", borderRadius: 6, padding: "4px 9px" }}>{status.current === "solving" ? "Find the move" : p.themes.slice(0, 2).map(prettyTheme).join(" · ") || "Tactics"}</span>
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
