// Learn — ported from Learn.dc.html. Lessons / Coordinate Trainer / Board Editor.
// Lesson boards render through the shared presentational <Board>; the coordinate
// trainer and board editor are custom 8x8 grids (click-to-guess / click-to-place)
// that don't fit the Board/InteractiveBoard interaction shape.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import { Link } from "react-router-dom";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { color, font } from "../theme/tokens";

type Tab = "lessons" | "coord" | "editor";
type View = "list" | "lesson";
type CoordState = "idle" | "playing" | "over";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
const LIGHT = "#eeeed2";
const DARK = "#769656";

type Step = [string, string, string, string]; // fen, from, to, text

const LESSONS: Record<string, Step[]> = {
  "How the rook moves": [["8/8/8/8/3R4/8/8/8", "", "", "Meet the rook. In a game it begins in the corner; here it stands alone on d4 so we can study it."], ["3R4/8/8/8/8/8/8/8", "d4", "d8", "The rook slides any number of squares along a file — straight up or down."], ["8/8/8/8/7R/8/8/8", "d4", "h4", "…or along a rank, side to side. It controls an entire line at once and is deadly on open files."]],
  "How the bishop moves": [["8/8/8/8/3B4/8/8/8", "", "", "The bishop, here on d4, travels along diagonals."], ["8/B7/8/8/8/8/8/8", "d4", "a7", "Any number of squares — but only diagonally, so it can never change color."], ["8/6B1/8/8/8/8/8/8", "d4", "g7", "This one lives on dark squares forever. A pair of bishops covering both colors is a powerful duo."]],
  "The knight's L-shape": [["8/8/8/8/3N4/8/8/8", "", "", "The knight is the trickiest mover. It hops in an L-shape."], ["8/8/4N3/8/8/8/8/8", "d4", "e6", "Two squares in one direction, then one at a right angle: d4 to e6."], ["8/8/8/5N2/8/8/8/8", "d4", "f5", "It's also the only piece that leaps over others. From the center it strikes up to eight squares."]],
  "The queen & king": [["8/8/8/8/3Q4/8/8/8", "", "", "The queen combines rook and bishop — the most powerful piece on the board."], ["7Q/8/8/8/8/8/8/8", "d4", "h8", "She sweeps any distance along diagonals…"], ["3Q4/8/8/8/8/8/8/8", "d4", "d8", "…and along ranks and files. Mighty — but don't expose her early, smaller pieces can chase her."]],
  "Pawns & promotion": [["8/8/8/8/8/8/4P3/8", "", "", "Pawns march forward only — one square, or two from their starting rank."], ["8/8/8/8/4P3/8/8/8", "e2", "e4", "But they capture differently: one square diagonally forward. Pawns shape the whole battle."], ["4Q3/8/8/8/8/8/8/8", "e7", "e8", "Reach the far rank and a pawn promotes — almost always to a queen. The humble pawn becomes a monarch."]],
  "Check & checkmate": [["6k1/8/8/8/8/6Q1/8/6K1", "", "", "Check! White's queen attacks the black king along the g-file. A king in check must respond at once."], ["4R1k1/5ppp/8/8/8/8/5PPP/6K1", "e1", "e8", "Checkmate: the king is attacked and has no legal escape. This is how every game is won."]],
  "Capturing safely": [["8/8/8/3p4/8/8/8/3R4", "", "", "White's rook eyes the lone pawn on d5. Can it simply grab it?"], ["8/8/8/3R4/8/8/8/8", "d1", "d5", "This pawn is undefended — so yes! Always check what protects a piece before you capture it."]],
  "Defended pieces": [["8/8/4p3/3p4/8/8/8/3R4", "", "", "Now the d5 pawn is guarded by the pawn on e6. Taking it is a different story…"], ["8/8/4p3/3R4/8/8/8/8", "d1", "d5", "…because e6 recaptures — you'd trade a whole rook for a single pawn. Defended pieces are safe to leave."]],
  "Piece values": [["8/8/8/8/8/8/8/QRBN4", "", "", "A rough value scale: queen 9, rook 5, bishop and knight 3 each, and the pawn 1."], ["8/8/8/8/8/8/8/QRBN4", "", "", "Use it to judge trades. Giving a rook (5) for a bishop (3) usually loses material — count before you swap."]],
  "Trading pieces": [["8/8/8/3n4/8/2N5/8/8", "", "", "Knights face off: White on c3, Black on d5. Should White trade?"], ["8/8/8/3N4/8/8/8/8", "c3", "d5", "Equal trades simplify the game. When you're ahead, trade pieces; when behind, keep them on the board."]],
  "Two rooks mate": [["6k1/8/8/8/8/7R/6R1/8", "", "", "The 'lawnmower': two rooks roll the enemy king to the edge of the board."], ["6kR/8/8/8/8/8/6R1/8", "h3", "h8", "One rook checks along a rank while the other guards the escape. Mate on the back rank!"]],
  "Queen & king mate": [["4k3/8/4K3/8/8/7Q/8/8", "", "", "Box the king to the edge with your queen, keeping your own king close for support."], ["4k3/4Q3/4K3/8/8/8/8/8", "h4", "e7", "Qe7 is mate — the queen delivers, the king guards her. Until the last move, always leave the king a square."]],
  "Rook & king mate": [["4k3/8/4K3/8/8/8/8/R7", "", "", "With only a rook, your king takes the key squares while the rook delivers."], ["R3k3/8/4K3/8/8/8/8/8", "a1", "a8", "Ra8 — checkmate. The king covers d7, e7 and f7; the rook lands the check on the back rank."]],
  "Back-rank mate": [["6k1/5ppp/8/8/8/8/5PPP/4R1K1", "", "", "Black's king is trapped behind its own pawns on f7, g7 and h7."], ["4R1k1/5ppp/8/8/8/8/5PPP/6K1", "e1", "e8", "Re8 — checkmate. With no escape and no defender, the back rank is fatal. Make luft for your king early!"]],
  "The fork": [["8/8/2k3q1/8/8/5N2/8/8", "", "", "A fork attacks two pieces at once. White's knight sits on f3, with the king on c6 and queen on g6."], ["8/8/2k3q1/4N3/8/8/8/8", "f3", "e5", "Ne5+ forks the king and queen. The king must move — and White wins the queen. Knights are the great forkers."]],
  "The pin": [["4k3/4r3/8/8/8/8/8/4R1K1", "", "", "White's rook on e1 pins the black rook: it cannot move without exposing its own king."], ["4k3/4r3/8/8/8/8/8/4R1K1", "", "", "A pinned piece is stuck in place. Pile more attackers onto it — it can't run away."]],
  "The skewer": [["4q3/8/8/4k3/8/8/8/4R1K1", "", "", "A skewer is a pin in reverse. The rook checks the king down the e-file — the king must step aside…"], ["4R3/8/8/3k4/8/8/8/6K1", "e1", "e8", "…and the rook captures the queen behind it. Attack through a smaller piece to win the bigger one."]],
  "Discovered attacks": [["4q3/8/8/4N3/8/8/8/4R1K1", "", "", "White's knight stands in front of the rook, both aimed up the e-file. Now move the knight…"], ["4q3/5N2/8/8/8/8/8/4R1K1", "e5", "f7", "Nf7 attacks the queen AND uncovers the rook's hit on e8 — two threats at once. Discoveries are devastating."]],
};

type StageDef = [string, string, string]; // title, status, meta
type ChapterDef = [string, string, string, string, string, StageDef[]]; // icon, iconBg, iconCol, title, subtitle, stages

const CHAPTERS: ChapterDef[] = [
  ["♟", "rgba(134,162,94,.16)", "#86a25e", "Chess basics", "How the pieces move and capture", [["How the rook moves", "done", "2 min"], ["How the bishop moves", "done", "2 min"], ["The knight's L-shape", "done", "3 min"], ["The queen & king", "done", "2 min"], ["Pawns & promotion", "current", "4 min"], ["Check & checkmate", "locked", "5 min"]]],
  ["⚔", "rgba(224,114,106,.16)", "#e0726a", "Fundamentals", "Capturing, defending and the value of pieces", [["Capturing safely", "done", "3 min"], ["Defended pieces", "current", "4 min"], ["Piece values", "locked", "3 min"], ["Trading pieces", "locked", "4 min"]]],
  ["♚", "rgba(111,160,200,.16)", "#6fa0c8", "Checkmating patterns", "Deliver mate with common material", [["Two rooks mate", "locked", "4 min"], ["Queen & king mate", "locked", "5 min"], ["Rook & king mate", "locked", "6 min"], ["Back-rank mate", "locked", "4 min"]]],
  ["◎", "rgba(183,148,246,.16)", "#bda1f7", "Tactics 101", "The patterns that win material", [["The fork", "locked", "4 min"], ["The pin", "locked", "4 min"], ["The skewer", "locked", "3 min"], ["Discovered attacks", "locked", "5 min"]]],
];

function pieceGlyphStyle(piece: string, sz: string): CSSProperties {
  const white = piece === piece.toUpperCase();
  return { fontSize: sz, lineHeight: 1, pointerEvents: "none", userSelect: "none", fontFamily: '"Arial Unicode MS","Segoe UI Symbol","Noto Sans Symbols2","Apple Symbols",sans-serif', color: white ? "#f6f4ee" : "#2b2b31", WebkitTextStroke: white ? "1.2px #46474a" : "1px #08080a", textShadow: "0 2px 3px rgba(0,0,0,.28)" };
}

function editorFenOf(b: (string | null)[]): string {
  let s = "";
  for (let r = 0; r < 8; r++) {
    let e = 0;
    for (let f = 0; f < 8; f++) {
      const p = b[r * 8 + f];
      if (!p) e++;
      else { if (e) { s += e; e = 0; } s += p; }
    }
    if (e) s += e;
    if (r < 7) s += "/";
  }
  return s + " w - - 0 1";
}

function fenIsValid(b: (string | null)[]): boolean {
  let wk = 0, bk = 0;
  for (const p of b) { if (p === "K") wk++; if (p === "k") bk++; }
  return wk === 1 && bk === 1;
}

const randSquare = () => "abcdefgh"[(Math.random() * 8) | 0] + (1 + ((Math.random() * 8) | 0));

// lesson completion persists locally per browser (real progress; empty for new users)
const LESSON_KEY = "openchess:lessons";
const loadDone = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(LESSON_KEY) || "{}") || {}; } catch { return {}; } };
const saveDone = (d: Record<string, boolean>) => { try { localStorage.setItem(LESSON_KEY, JSON.stringify(d)); } catch {} };

export default function Learn() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;

  const tab = useRef<Tab>("lessons");
  const view = useRef<View>("list");
  const lessonTitle = useRef<string | null>(null);
  const lessonStep = useRef(0);
  // real, persisted lesson completion (starts empty for a new user — no fake progress)
  const doneSet = useRef<Record<string, boolean>>(loadDone());

  const coordState = useRef<CoordState>("idle");
  const coordTarget = useRef("");
  const coordTime = useRef(30);
  const coordScore = useRef(0);
  const coordAttempts = useRef(0);
  const coordFlash = useRef<{ ok: boolean; text: string } | null>(null);
  const coordLabels = useRef(false);
  const coordRecord = useRef(24);
  const coordTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const flashT = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editorSel = useRef("wP");
  const editorBoard = useRef<(string | null)[] | null>(null);

  useEffect(() => {
    editorBoard.current = new ChessGame().board.slice();
    refresh();
    return () => {
      if (coordTimer.current) clearInterval(coordTimer.current);
      if (flashT.current) clearTimeout(flashT.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopCoord = () => {
    if (coordTimer.current) clearInterval(coordTimer.current);
    if (coordState.current === "playing") coordState.current = "idle";
  };

  const setTab = (t: Tab) => { tab.current = t; view.current = "list"; if (t !== "coord") stopCoord(); refresh(); };
  const openLesson = (title: string) => { tab.current = "lessons"; view.current = "lesson"; lessonTitle.current = LESSONS[title] ? title : "How the rook moves"; lessonStep.current = 0; stopCoord(); refresh(); };
  const backLessons = () => { view.current = "list"; refresh(); };
  const lessonNext = () => { const steps = LESSONS[lessonTitle.current!] || []; lessonStep.current = Math.min(steps.length - 1, lessonStep.current + 1); refresh(); };
  const lessonPrev = () => { lessonStep.current = Math.max(0, lessonStep.current - 1); refresh(); };
  const lessonGoto = (i: number) => { lessonStep.current = i; refresh(); };
  const completeLesson = () => { doneSet.current[lessonTitle.current!] = true; saveDone(doneSet.current); view.current = "list"; refresh(); };
  const continueLearning = () => {
    for (const [, , , , , stages] of CHAPTERS) for (const [title] of stages) { if (!doneSet.current[title]) { openLesson(title); return; } }
    openLesson("How the rook moves");
  };

  // coordinate trainer
  const endCoord = () => { if (coordTimer.current) clearInterval(coordTimer.current); coordState.current = "over"; if (coordScore.current > coordRecord.current) coordRecord.current = coordScore.current; refresh(); };
  const coordStart = () => {
    coordState.current = "playing"; coordTime.current = 30; coordScore.current = 0; coordAttempts.current = 0; coordTarget.current = randSquare(); coordFlash.current = null;
    if (coordTimer.current) clearInterval(coordTimer.current);
    coordTimer.current = setInterval(() => { coordTime.current -= 0.1; if (coordTime.current <= 0) { coordTime.current = 0; endCoord(); } refresh(); }, 100);
    refresh();
  };
  const coordGuess = (sq: string) => {
    if (coordState.current !== "playing") return;
    coordAttempts.current++;
    if (sq === coordTarget.current) { coordScore.current++; coordFlash.current = { ok: true, text: "✓ " + sq }; coordTarget.current = randSquare(); }
    else { coordFlash.current = { ok: false, text: "✗ that was " + sq }; }
    refresh();
    if (flashT.current) clearTimeout(flashT.current);
    flashT.current = setTimeout(() => { coordFlash.current = null; refresh(); }, 550);
  };
  const toggleCoordLabels = () => { coordLabels.current = !coordLabels.current; refresh(); };

  // editor
  const pickPiece = (p: string) => { editorSel.current = p; refresh(); };
  const pickEraser = () => { editorSel.current = "erase"; refresh(); };
  const editorPlace = (sq: number) => {
    const b = editorBoard.current;
    if (!b) return;
    if (editorSel.current === "erase") b[sq] = null;
    else { const c = editorSel.current[0], t = editorSel.current[1]; b[sq] = c === "w" ? t : t.toLowerCase(); }
    refresh();
  };
  const editorStart = () => { editorBoard.current = new ChessGame().board.slice(); refresh(); };
  const editorClear = () => { editorBoard.current = new Array(64).fill(null); refresh(); };
  const copyFen = () => { try { navigator.clipboard.writeText(editorFenOf(editorBoard.current || new Array(64).fill(null))); } catch {} };

  const isLessons = tab.current === "lessons" && view.current === "list";
  const isLessonView = tab.current === "lessons" && view.current === "lesson";
  const isCoord = tab.current === "coord";
  const isEditor = tab.current === "editor";

  const tabsData: [Tab, string][] = [["lessons", "Lessons"], ["coord", "Coordinate Trainer"], ["editor", "Board Editor"]];
  const tabStyle = (m: Tab): CSSProperties => ({ padding: "11px 16px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: tab.current === m ? color.text : color.textMute, borderBottom: `2px solid ${tab.current === m ? color.accent : "transparent"}`, marginBottom: -1 });

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1080 }}>
        <div style={{ display: "flex", gap: 4, marginBottom: 20, borderBottom: `1px solid ${color.border}`, overflowX: "auto", scrollbarWidth: "none" }}>
          {tabsData.map(([m, label]) => <button key={m} className="octab" onClick={() => setTab(m)} style={tabStyle(m)}>{label}</button>)}
        </div>

        {isLessons && <Lessons doneSet={doneSet.current} openLesson={openLesson} continueLearning={continueLearning} />}
        {isLessonView && <LessonViewer title={lessonTitle.current!} step={lessonStep.current} backLessons={backLessons} lessonPrev={lessonPrev} lessonNext={lessonNext} lessonGoto={lessonGoto} completeLesson={completeLesson} />}
        {isCoord && (
          <Coord
            state={coordState.current}
            target={coordTarget.current}
            time={coordTime.current}
            score={coordScore.current}
            attempts={coordAttempts.current}
            flash={coordFlash.current}
            labels={coordLabels.current}
            record={coordRecord.current}
            onGuess={coordGuess}
            onStart={coordStart}
            onToggleLabels={toggleCoordLabels}
          />
        )}
        {isEditor && <Editor board={editorBoard.current} sel={editorSel.current} onPlace={editorPlace} onPick={pickPiece} onPickEraser={pickEraser} onStart={editorStart} onClear={editorClear} onCopy={copyFen} />}
      </div>
    </main>
  );
}

// ---------- LESSONS ----------
function Lessons({ doneSet, openLesson, continueLearning }: { doneSet: Record<string, boolean>; openLesson: (t: string) => void; continueLearning: () => void }) {
  let totalStages = 0, completed = 0;
  const badgeMap: Record<string, [string, string, string]> = {
    done: ["✓", "#86a25e", "rgba(134,162,94,.16)"],
    current: ["▶", "#bda1f7", "rgba(183,148,246,.16)"],
    locked: ["🔒", "#6a6a74", "rgba(255,255,255,.05)"],
  };

  // status is DERIVED from real completion: done lessons are done; the first not-done
  // (in global order) is "current"; everything after it is "locked" (sequential unlock)
  let currentTitle: string | null = null;
  for (const [, , , , , stages] of CHAPTERS) { for (const [t] of stages) { if (!doneSet[t]) { currentTitle = t; break; } } if (currentTitle) break; }

  const chapters = CHAPTERS.map(([icon, iconBg, iconCol, title, subtitle, stages]) => {
    let done = 0;
    const st = stages.map(([stTitle, , meta], i) => {
      const status = doneSet[stTitle] ? "done" : stTitle === currentTitle ? "current" : "locked";
      if (status === "done") { done++; completed++; }
      totalStages++;
      return { title: stTitle, meta, num: i + 1, status, openLesson };
    });
    return { icon, iconBg, iconCol, title, subtitle, done, total: stages.length, stages: st };
  });
  const overallPct = Math.round((completed / totalStages) * 100);
  const circ = 2 * Math.PI * 15.5;
  const overallDash = ((overallPct / 100) * circ).toFixed(1) + " " + circ.toFixed(1);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", background: "linear-gradient(120deg,#241c33,#1a1a21)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 18, padding: "20px 22px" }}>
        <div style={{ position: "relative", width: 64, height: 64, flexShrink: 0 }}>
          <svg viewBox="0 0 36 36" style={{ width: 64, height: 64, transform: "rotate(-90deg)" }}>
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#33333b" strokeWidth="3.5" />
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#bda1f7" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={overallDash} />
          </svg>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 800, fontFamily: font.mono }}>{overallPct}%</div>
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 19, fontWeight: 800 }}>Your learning path</div>
          <div style={{ fontSize: 13.5, color: color.textDim, marginTop: 2 }}>{completed} of {totalStages} lessons complete · keep the streak going</div>
        </div>
        <button onClick={continueLearning} style={{ height: 46, padding: "0 24px", borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15 }}>Continue →</button>
      </div>

      <Link to="/studies" className="oclesson" style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16, padding: "16px 20px", transition: "border-color .12s" }}>
        <div style={{ width: 42, height: 42, borderRadius: 11, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "#bda1f7", flexShrink: 0 }}>📖</div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Studies</div>
          <div style={{ fontSize: 13, color: color.textDim, marginTop: 1 }}>Annotated openings, endgames & famous games — browse and create chapters</div>
        </div>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: "#bda1f7" }}>Open →</span>
      </Link>

      {chapters.map((ch) => (
        <div key={ch.title}>
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 12, background: ch.iconBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: ch.iconCol, flexShrink: 0 }}>{ch.icon}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16.5, fontWeight: 700 }}>{ch.title}</div>
              <div style={{ fontSize: 12.5, color: color.textMute }}>{ch.subtitle}</div>
            </div>
            <span style={{ fontSize: 12.5, color: color.textMute, fontFamily: font.mono }}>{ch.done}/{ch.total}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 10 }}>
            {ch.stages.map((s) => {
              const [bt, bc, bbg] = badgeMap[s.status];
              return (
                <button key={s.title} onClick={() => s.openLesson(s.title)} className="occard" style={{ textAlign: "left", background: s.status === "current" ? "rgba(183,148,246,.08)" : color.surface, border: `1px solid ${s.status === "current" ? "rgba(183,148,246,.3)" : color.border}`, borderRadius: 13, padding: "13px 14px", opacity: s.status === "locked" ? 0.62 : 1 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ width: 24, height: 24, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: bc, background: bbg }}>{bt}</span>
                    <span style={{ fontSize: 11, color: color.textFaint, fontFamily: font.mono }}>{s.num}</span>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginTop: 9, lineHeight: 1.3 }}>{s.title}</div>
                  <div style={{ fontSize: 11.5, color: color.textMute, marginTop: 3 }}>{s.meta}</div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- LESSON VIEWER ----------
function LessonViewer({ title, step, backLessons, lessonPrev, lessonNext, lessonGoto, completeLesson }: { title: string; step: number; backLessons: () => void; lessonPrev: () => void; lessonNext: () => void; lessonGoto: (i: number) => void; completeLesson: () => void }) {
  const steps = LESSONS[title] || [];
  const i = Math.min(step, steps.length - 1);
  const cur = steps[i] || ["", "", "", ""];
  let chapTitle = "";
  for (const [, , , ct, , stages] of CHAPTERS) if (stages.some(([t]) => t === title)) chapTitle = ct;
  const atFirst = i === 0;
  const atLast = i === steps.length - 1;

  const ghost: CSSProperties = { flex: 1, height: 46, borderRadius: 12, background: color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 14 };

  return (
    <>
      <button onClick={backLessons} style={{ fontSize: 13, color: color.textDim, marginBottom: 14 }}>← Back to lessons</button>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 26, alignItems: "flex-start", justifyContent: "center" }}>
        <div style={{ flex: "1 1 340px", minWidth: 300, maxWidth: "min(460px, calc(100vh - 220px))" }}>
          <div style={{ borderRadius: 8, overflow: "hidden", boxShadow: "0 14px 40px rgba(0,0,0,.45)" }}>
            <Board fen={cur[0]} lastFrom={cur[1]} lastTo={cur[2]} coords />
          </div>
        </div>
        <div style={{ flex: "1 1 320px", minWidth: 280, maxWidth: 420, display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#bda1f7", letterSpacing: ".04em", textTransform: "uppercase" }}>{chapTitle}</div>
            <h1 style={{ margin: "5px 0 0", fontSize: 26, fontWeight: 800, letterSpacing: "-.02em" }}>{title}</h1>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            {steps.map((_, k) => (
              <button key={k} onClick={() => lessonGoto(k)} style={{ width: k === i ? 22 : 8, height: 8, borderRadius: 5, background: k === i ? "#bda1f7" : k < i ? "#6a5a9a" : "#33333b", transition: "all .15s", cursor: "pointer", border: "none", padding: 0 }} />
            ))}
            <span style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono, marginLeft: "auto" }}>Step {i + 1} of {steps.length}</span>
          </div>
          <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16, padding: 20, fontSize: 17, lineHeight: 1.6, color: "#d6d6dd", minHeight: 120 }}>{cur[3]}</div>
          <div style={{ display: "flex", gap: 8 }}>
            {atFirst && <button onClick={backLessons} className="ocghost" style={ghost}>Exit lesson</button>}
            {!atFirst && <button onClick={lessonPrev} className="ocghost" style={ghost}>‹ Previous</button>}
            {atLast && <button onClick={completeLesson} style={{ flex: 1.4, height: 46, borderRadius: 12, background: "linear-gradient(140deg,#86bd74,#5fa84e)", color: "#10210a", fontWeight: 800, fontSize: 15 }}>✓ Mark complete</button>}
            {!atLast && <button onClick={lessonNext} style={{ flex: 1.4, height: 46, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15 }}>Next ›</button>}
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- COORDINATE TRAINER ----------
function Coord({ state, target, time, score, attempts, flash, labels, record, onGuess, onStart, onToggleLabels }: {
  state: CoordState; target: string; time: number; score: number; attempts: number; flash: { ok: boolean; text: string } | null; labels: boolean; record: number; onGuess: (sq: string) => void; onStart: () => void; onToggleLabels: () => void;
}) {
  const accuracy = attempts ? Math.round((score / attempts) * 100) : 0;
  const squares = [];
  for (let i = 0; i < 64; i++) {
    const r = (i / 8) | 0, f = i % 8;
    const sq = "abcdefgh"[f] + (8 - r);
    const isLight = (r + f) % 2 === 0;
    squares.push(
      <button key={i} onClick={() => onGuess(sq)} style={{ position: "relative", border: "none", padding: 0, background: isLight ? LIGHT : DARK, cursor: state === "playing" ? "pointer" : "default", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {labels && <span style={{ fontSize: "3cqi", fontWeight: 700, color: isLight ? "#7a945a" : "#e7ecd0", fontFamily: '"Geist Mono",monospace' }}>{sq}</span>}
      </button>
    );
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start", justifyContent: "center" }}>
      <div style={{ flex: "1 1 380px", minWidth: 300, maxWidth: "min(520px, calc(100vh - 200px))", position: "relative" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(8,1fr)", gridTemplateRows: "repeat(8,1fr)", width: "100%", aspectRatio: "1", containerType: "inline-size", borderRadius: 8, overflow: "hidden", userSelect: "none", boxShadow: "0 14px 44px rgba(0,0,0,.5),0 0 0 1px rgba(0,0,0,.4)" }}>
          {squares}
        </div>
        {flash && (
          <div style={{ position: "absolute", left: "50%", bottom: 12, transform: "translateX(-50%)", padding: "8px 18px", borderRadius: 10, fontSize: 15, fontWeight: 700, fontFamily: '"Geist Mono",monospace', background: flash.ok ? "rgba(124,140,94,.92)" : "rgba(200,90,80,.92)", color: "#fff", boxShadow: "0 6px 20px rgba(0,0,0,.4)", pointerEvents: "none" }}>{flash.text}</div>
        )}
      </div>
      <div style={{ flex: "0 1 300px", minWidth: 280, width: "100%", maxWidth: 340, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16, padding: 20, textAlign: "center" }}>
          {state === "idle" && (
            <>
              <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Coordinate Trainer</div>
              <div style={{ fontSize: 13.5, color: color.textDim, lineHeight: 1.5, marginBottom: 16 }}>Find each named square as fast as you can. You have 30 seconds — how many can you hit?</div>
              <button onClick={onStart} style={{ width: "100%", height: 48, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 16 }}>Start</button>
            </>
          )}
          {state === "playing" && (
            <>
              <div style={{ fontSize: 12.5, color: color.textMute, letterSpacing: ".04em", textTransform: "uppercase" }}>Find</div>
              <div style={{ fontSize: 54, fontWeight: 800, fontFamily: '"Geist Mono",monospace', letterSpacing: "-.02em", lineHeight: 1.05, color: "#bda1f7" }}>{target}</div>
              <div style={{ height: 8, borderRadius: 5, background: color.raised2, overflow: "hidden", marginTop: 14 }}>
                <div style={{ height: "100%", width: (time / 30) * 100 + "%", background: time < 8 ? "#e8746e" : "linear-gradient(90deg,#86a25e,#bda1f7)", transition: "width .1s linear" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                <span style={{ fontSize: 13, color: color.textMute, fontFamily: '"Geist Mono",monospace' }}>{Math.ceil(time)}s</span>
                <span style={{ fontSize: 13, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: "#86a25e" }}>{score} correct</span>
              </div>
            </>
          )}
          {state === "over" && (
            <div style={{ animation: "ocpop .2s ease" }}>
              <div style={{ fontSize: 13, color: color.textMute, letterSpacing: ".04em", textTransform: "uppercase" }}>Time!</div>
              <div style={{ fontSize: 56, fontWeight: 800, fontFamily: '"Geist Mono",monospace', lineHeight: 1.05, color: "#bda1f7" }}>{score}</div>
              <div style={{ fontSize: 13.5, color: color.textDim }}>squares found · {accuracy}% accuracy</div>
              <button onClick={onStart} style={{ width: "100%", height: 46, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15, marginTop: 16 }}>Play again</button>
            </div>
          )}
        </div>
        <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, padding: "15px 17px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 13, color: color.textDim }}>Coordinates shown</span>
            <button onClick={onToggleLabels} style={{ fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 7, background: labels ? "rgba(183,148,246,.16)" : color.raised2, color: labels ? "#bda1f7" : color.textDim, border: `1px solid ${color.border}` }}>{labels ? "On" : "Off"}</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 11 }}>
            <span style={{ fontSize: 13, color: color.textDim }}>Your record</span>
            <span style={{ fontSize: 14, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: "#cdb8f5" }}>{record}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- BOARD EDITOR ----------
function Editor({ board, sel, onPlace, onPick, onPickEraser, onStart, onClear, onCopy }: {
  board: (string | null)[] | null; sel: string; onPlace: (sq: number) => void; onPick: (p: string) => void; onPickEraser: () => void; onStart: () => void; onClear: () => void; onCopy: () => void;
}) {
  const squares = [];
  if (board) for (let i = 0; i < 64; i++) {
    const r = (i / 8) | 0, f = i % 8;
    const isLight = (r + f) % 2 === 0;
    const p = board[i];
    squares.push(
      <button key={i} onClick={() => onPlace(i)} style={{ border: "none", padding: 0, background: isLight ? LIGHT : DARK, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {p && <span style={pieceGlyphStyle(p, "10.5cqi")}>{GLYPH[p.toUpperCase()]}</span>}
      </button>
    );
  }

  const palStyle = (active: boolean): CSSProperties => ({ flex: 1, height: 44, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: active ? "rgba(183,148,246,.18)" : color.raised, border: `1px solid ${active ? "rgba(183,148,246,.5)" : color.border}`, transition: "all .1s" });
  const ghost: CSSProperties = { flex: 1, minWidth: 100, height: 40, borderRadius: 10, background: color.surface, border: `1px solid ${color.border}`, fontSize: 13, fontWeight: 600, color: "#c3c3cb" };

  const fen = editorFenOf(board || new Array(64).fill(null));
  const valid = board ? fenIsValid(board) : false;

  const pal = (c: "w" | "b") => ["K", "Q", "R", "B", "N", "P"].map((t) => {
    const code = c + t;
    const glyphPiece = c === "w" ? t : t.toLowerCase();
    return (
      <button key={code} onClick={() => onPick(code)} className="ocpc" style={palStyle(sel === code)}>
        <span style={pieceGlyphStyle(glyphPiece, "22px")}>{GLYPH[t]}</span>
      </button>
    );
  });

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start", justifyContent: "center" }}>
      <div style={{ flex: "1 1 380px", minWidth: 300, maxWidth: "min(540px, calc(100vh - 200px))" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}>
          <div style={{ fontSize: 12, color: color.textMute, marginRight: "auto" }}>Click a piece, then click squares to place. Eraser clears.</div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(8,1fr)", gridTemplateRows: "repeat(8,1fr)", width: "100%", aspectRatio: "1", containerType: "inline-size", borderRadius: 8, overflow: "hidden", userSelect: "none", boxShadow: "0 14px 44px rgba(0,0,0,.5),0 0 0 1px rgba(0,0,0,.4)" }}>
          {squares}
        </div>
      </div>
      <div style={{ flex: "0 1 320px", minWidth: 280, width: "100%", maxWidth: 360, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16, padding: 16 }}>
          <div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 9 }}>White pieces</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 13 }}>{pal("w")}</div>
          <div style={{ fontSize: 12, color: color.textDim, fontWeight: 600, marginBottom: 9 }}>Black pieces</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 13 }}>{pal("b")}</div>
          <button onClick={onPickEraser} className="ocpc" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, height: 40, borderRadius: 10, background: sel === "erase" ? "rgba(183,148,246,.18)" : color.raised, border: `1px solid ${sel === "erase" ? "rgba(183,148,246,.5)" : color.border}`, color: "#c3c3cb" }}>
            <span style={{ fontSize: 17 }}>⌫</span><span style={{ fontSize: 13, fontWeight: 600 }}>Eraser</span>
          </button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={onStart} className="ocghost" style={ghost}>Starting position</button>
          <button onClick={onClear} className="ocghost" style={ghost}>Clear board</button>
        </div>
        <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, padding: "14px 15px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
            <span style={{ fontSize: 11, color: color.textFaint, letterSpacing: ".05em", textTransform: "uppercase" }}>FEN</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: valid ? "#86a25e" : "#d8a35e", fontFamily: '"Geist Mono",monospace' }}>{valid ? "legal" : "needs 2 kings"}</span>
          </div>
          <div style={{ fontFamily: '"Geist Mono",monospace', fontSize: 11.5, color: "#cfcfd6", wordBreak: "break-all", lineHeight: 1.5, background: color.inset, borderRadius: 8, padding: "9px 11px", minHeight: 54 }}>{fen}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={onCopy} className="ocghost" style={{ flex: 1, height: 38, borderRadius: 9, background: color.raised, border: `1px solid ${color.border}`, fontSize: 13, fontWeight: 600, color: "#c3c3cb" }}>Copy FEN</button>
            <Link to="/analysis" className="ocghost" style={{ flex: 1, height: 38, borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>Analyse →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
