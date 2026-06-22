// Theory — ported from Theory.dc.html. A structured knowledge explorer with a
// category tree and four views: a knowledge dashboard (strengths radar + spaced-
// repetition entry + recommendations), a topic article (prose + line-stepping
// display boards + an interactive "Test yourself" board), a spaced-repetition
// Review flow, and a theory-aware game Report.
//
// Display boards (with line stepping) use the presentational Board; the
// "Test yourself" board uses the shared InteractiveBoard. Line frames and test
// solutions are computed up-front from the bundled openings via the engine.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import Board from "../components/Board";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame } from "../engine/chess";

type View = "dashboard" | "topic" | "review" | "report";

interface Frame { fen: string; from: string; to: string; san: string }
interface Block {
  type: "p" | "head" | "ideas" | "board";
  text?: string;
  items?: string[];
  fen?: string;
  line?: string[];
  caption?: string;
  _frames?: Frame[];
}
interface TestDef { fen: string; san: string; prompt: string; ok: string; no: string; _from?: number; _to?: number }
interface Topic { cat: string; path: string; title: string; mastery: number; blocks: Block[]; test?: TestDef }
interface ReviewCard { fen: string; topic: string; prompt: string; answer: string; expl: string }

const TOPICS: Record<string, Topic> = {
  opposition: { cat: "Endgame", path: "Endgame › Pawn endgames", title: "The Opposition", mastery: 64,
    blocks: [
      { type: "p", text: "The opposition is the most important idea in king-and-pawn endgames. Two kings stand 'in opposition' when they share a file, rank or diagonal with exactly one square between them. The side that does NOT have to move holds the opposition — the other king must step aside, letting the opponent's king outflank it." },
      { type: "board", fen: "4k3/8/4K3/4P3/8/8/8/8 b - - 0 1", line: ["Kd8", "Kf7", "Kd7", "e6+", "Kd8", "e7+", "Kc7", "e8=Q"], caption: "Black is in direct opposition and must give way. Whichever way the king steps, White's king escorts the pawn to promotion." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["Whoever must move gives ground — holding the opposition forces your opponent aside.", "Use it to escort a passed pawn or to invade with your king.", "Distant opposition (3 or 5 squares apart on a file) converts to direct opposition as the kings march toward each other."] },
    ] },
  lucena: { cat: "Endgame", path: "Endgame › Rook endgames", title: "The Lucena Position", mastery: 38,
    blocks: [
      { type: "p", text: "The Lucena position is the most famous winning method in rook endgames. With your king in front of a passed pawn on the 7th rank, you win by 'building a bridge' that shields your king from the enemy rook's checks." },
      { type: "board", fen: "2K5/2P1k3/8/8/8/8/r7/3R4 w - - 0 1", line: ["Rd4", "Ra1", "Kb7", "Rb1+", "Kc6", "Rc1+", "Kb6", "Rb1+", "Rb4"], caption: "1.Rd4! lifts the rook to the fourth rank. The king walks out; when the checks come, 5.Rb4 interposes — the bridge — and the pawn promotes." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["Your king shelters in front of the pawn; the enemy rook checks from the side or behind.", "Lift your rook to the FOURTH rank to prepare the bridge.", "March the king out; when checked along a file, block with the rook on the 4th rank — then queen the pawn."] },
    ] },
  greekgift: { cat: "Tactics", path: "Tactics › Sacrifices", title: "The Greek Gift Sacrifice", mastery: 55,
    blocks: [
      { type: "p", text: "The Greek Gift — the classical bishop sacrifice Bxh7+ — tears open a castled king. It works when a bishop bears down on h7, a knight can jump to g5 with check, and the queen can swing to the h-file." },
      { type: "board", fen: "r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 1", line: ["Bxh7+", "Kxh7", "Ng5+", "Kg8", "Qh5", "Re8", "Qxf7+", "Kh8", "Qh5+"], caption: "1.Bxh7+! Kxh7 2.Ng5+ Kg8 3.Qh5 threatens Qh7#. The attack crashes through with a decisive material and king-safety advantage." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["Pattern: Bxh7+ Kxh7, Ng5+, then Qh5 (or Qd3/Qg4) joining the attack.", "After Ng5+, every king move has problems: ...Kg8 meets Qh5; ...Kg6 walks into checks; ...Kh6 allows Nxf7+/Qd2+.", "Sanity-check first: is g5 safe, and can the defender cover h7 in time (a knight on f6, or ...Re8 freeing f8)?"] },
    ],
    test: { fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1", san: "Qxf7", prompt: "White to move. Black has left f7 fatally weak — find the finish.", ok: "Exactly — Qxf7# is mate, the queen defended by the bishop on c4.", no: "Look for a forcing blow on Black's weakest square, f7, with support behind it." } },
  iqp: { cat: "Strategy", path: "Strategy › Pawn structures", title: "Isolated Queen's Pawn", mastery: 47,
    blocks: [
      { type: "p", text: "An isolated queen's pawn (IQP) — a pawn on d4 (or d5) with no friendly pawns on the neighbouring c- and e-files — is both a strength and a weakness. The side WITH the IQP gets open files, active pieces and attacking chances; the side AGAINST it blockades the pawn and trades down toward an endgame." },
      { type: "board", fen: "r1bq1rk1/pp3ppp/2n1pn2/8/3P4/2N2N2/PP3PPP/R1BQ1RK1 w - - 0 1", caption: "White's d4 is isolated. White has the half-open c- and e-files, the e5 outpost, and dynamic pieces; Black wants a knight on d5 and mass trades." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["Attacker: exploit the c- and e-files, the e5/c5 outposts, and attack the king while pieces remain.", "The thematic break is d4–d5 at the right moment, opening lines toward the enemy king.", "Defender: blockade d5 (ideally with a knight), trade attacking pieces, and steer into an endgame where the pawn is simply weak."] },
    ] },
  italian: { cat: "Openings", path: "Openings › 1.e4 e5", title: "Italian Game", mastery: 71,
    blocks: [
      { type: "p", text: "The Italian Game (1.e4 e5 2.Nf3 Nc6 3.Bc4) develops quickly and eyes the f7 square, leading to rich classical play. The modern main line is the 'Giuoco Pianissimo': a slow c3/d3 build-up before any action in the centre." },
      { type: "board", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", line: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6", "O-O", "O-O", "Re1", "a6", "Bb3", "Ba7"], caption: "A model line: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d3 d6 6.O-O O-O 7.Re1 a6 8.Bb3 Ba7. Both sides build slowly behind a solid centre." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["3...Bc5 4.c3 prepares d4 and gives the bishop the a7–g1 diagonal after a later ...Ba7.", "Modern play prefers d3 over the old d4, keeping a solid centre and manoeuvring Nbd2–f1–g3.", "Black mirrors with ...d6, ...a6 and ...Ba7, castles, and keeps the central tension for a long middlegame."] },
    ] },
  backrank: { cat: "Tactics", path: "Tactics › Mating patterns", title: "Back-rank Weaknesses", mastery: 78,
    blocks: [
      { type: "p", text: "A back-rank weakness exists when a castled king is boxed in by its own pawns on f7, g7 and h7 while the back rank has no defender. A rook or queen reaching the 8th rank is then checkmate." },
      { type: "board", fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", line: ["Re8#"], caption: "The pawns on f7–g7–h7 trap their own king. Re8 lands on the undefended back rank — checkmate." },
      { type: "head", text: "Key ideas" },
      { type: "ideas", items: ["The mate: a major piece reaches the 8th rank with the king's pawn-shield blocking every escape.", "Defence: make 'luft' early with h3/g3 (or ...h6/...g6) so the king has an escape square.", "Attack: deflect or overload whatever defends the back rank, then deliver the mate."] },
    ],
    test: { fen: "2r3k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1", san: "Rxc8", prompt: "White to move. Black's rook is the only thing guarding the 8th rank.", ok: "Yes! Rxc8# — removing the last defender, the f7–g7–h7 pawns do the rest.", no: "What is defending Black's back rank, and how can you eliminate it with check?" } },
};

const CATS = ["Openings", "Middlegame", "Endgame", "Strategy", "Tactics"];

const REVIEW: ReviewCard[] = [
  { fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", topic: "Back-rank Weaknesses", prompt: "White to move — find the best move.", answer: "Re8#", expl: "Classic back-rank mate; the king is trapped by its own pawns." },
  { fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1", topic: "Mating attack", prompt: "White to move — find the mate.", answer: "Qxf7#", expl: "The queen is defended by the bishop on c4; the king has no escape." },
  { fen: "r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 1", topic: "Greek Gift Sacrifice", prompt: "How does White break through on the kingside?", answer: "Bxh7+!", expl: "Bxh7+ Kxh7 Ng5+ and Qh5 gives a crushing attack on the exposed king." },
  { fen: "4k3/8/4K3/4P3/8/8/8/8 b - - 0 1", topic: "The Opposition", prompt: "Black to move — what decides the position?", answer: "White holds the opposition", expl: "Black must give way; White's king outflanks and escorts the pawn home." },
  { fen: "2K5/2P1k3/8/8/8/8/r7/3R4 w - - 0 1", topic: "The Lucena Position", prompt: "White to move — the winning method?", answer: "Rd4 — build a bridge", expl: "Lift the rook to the 4th rank so it can later block the checks." },
  { fen: "r1bq1rk1/pp3ppp/2n1pn2/8/3P4/2N2N2/PP3PPP/R1BQ1RK1 w - - 0 1", topic: "Isolated Queen's Pawn", prompt: "White to move — the strategic plan?", answer: "Prepare d4–d5", expl: "Use the IQP's energy: the d5 break opens lines toward Black's king." },
];

const RADAR: [string, number][] = [["Openings", 71], ["Tactics", 67], ["Strategy", 47], ["Endgame", 44], ["Middlegame", 58]];

function applySan(g: InstanceType<typeof ChessGame>, san: string) {
  const clean = san.replace(/[+#]/g, "");
  const legal = g.legalMoves();
  for (const m of legal) if (g.sanFor(m, legal).replace(/[+#]/g, "") === clean) return g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  return null;
}

function buildFrames(fen: string, line: string[]): Frame[] {
  const g = new ChessGame(fen);
  const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));
  const out: Frame[] = [{ fen: g.fen(), from: "", to: "", san: "Start" }];
  for (const san of line) {
    const clean = san.replace(/[+#]/g, "");
    const legal = g.legalMoves();
    const m = legal.find((x) => g.sanFor(x, legal).replace(/[+#]/g, "") === clean);
    if (!m) break;
    const r = g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
    if (!r) break;
    out.push({ fen: g.fen(), from: alg(m.from), to: alg(m.to), san: r.moveNumber + (r.color === "w" ? "." : "…") + r.san });
  }
  return out;
}

// precompute line frames + test solution squares once at module load
for (const id in TOPICS) {
  for (const b of TOPICS[id].blocks) if (b.type === "board" && b.line) b._frames = buildFrames(b.fen!, b.line);
  const t = TOPICS[id].test;
  if (t) {
    const g = new ChessGame(t.fen);
    const legal = g.legalMoves();
    const m = legal.find((x) => g.sanFor(x, legal).replace(/[+#]/g, "") === t.san.replace(/[+#]/g, ""));
    if (m) { t._from = m.from; t._to = m.to; }
  }
}

export default function Theory() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;

  const view = useRef<View>("dashboard");
  const topicId = useRef<string | null>(null);
  const step = useRef<Record<number, number>>({});
  const masteredSet = useRef<Record<string, boolean>>({});

  // review state
  const reviewIdx = useRef(0);
  const reviewRevealed = useRef(false);
  const dueCount = useRef(12);
  const reviewDone = useRef(false);

  // test-board state
  const testGame = useRef<InstanceType<typeof ChessGame> | null>(null);
  const testGameId = useRef<string | null>(null);
  const testStatus = useRef<"idle" | "correct" | "wrong">("idle");
  const testLast = useRef<{ from: number; to: number } | null>(null);

  function resetTest() {
    const t = TOPICS[topicId.current!].test;
    testGame.current = new ChessGame(t!.fen);
    testGameId.current = topicId.current;
    testStatus.current = "idle";
    testLast.current = null;
  }
  function getTestGame() {
    if (!testGame.current || testGameId.current !== topicId.current) resetTest();
    return testGame.current!;
  }

  const goDashboard = () => { view.current = "dashboard"; refresh(); };
  const goReview = () => { view.current = "review"; reviewIdx.current = 0; reviewRevealed.current = false; reviewDone.current = dueCount.current <= 0; refresh(); };
  const goReport = () => { view.current = "report"; refresh(); };
  const openTopic = (id: string) => { view.current = "topic"; topicId.current = id; step.current = {}; testStatus.current = "idle"; testLast.current = null; testGame.current = null; refresh(); };
  const markMastered = () => { masteredSet.current[topicId.current!] = true; TOPICS[topicId.current!].mastery = 100; refresh(); };

  const framesLen = (i: number) => { const b = TOPICS[topicId.current!].blocks[i]; return b._frames ? b._frames.length : 1; };
  const stepPrev = (i: number) => { step.current[i] = Math.max(0, (step.current[i] || 0) - 1); refresh(); };
  const stepNext = (i: number) => { const len = framesLen(i); step.current[i] = Math.min(len - 1, (step.current[i] || 0) + 1); refresh(); };
  const stepReset = (i: number) => { step.current[i] = 0; refresh(); };

  const testReset = () => { resetTest(); refresh(); };
  const getTargets = (sq: number) => getTestGame().legalMovesFrom(sq).map((m) => m.to);
  function onTestMove(from: number, to: number) {
    const t = TOPICS[topicId.current!].test!;
    const g = getTestGame();
    if (testStatus.current === "correct") return;
    if (from === t._from && to === t._to) {
      g.move(from, to, "Q");
      testLast.current = { from, to };
      testStatus.current = "correct";
    } else {
      const mv = g.legalMovesFrom(from).find((m) => m.to === to);
      if (mv) testStatus.current = "wrong";
    }
    refresh();
  }

  const reviewReveal = () => { reviewRevealed.current = true; refresh(); };
  const grade = () => {
    dueCount.current = Math.max(0, dueCount.current - 1);
    if (reviewIdx.current + 1 >= REVIEW.length || dueCount.current <= 0) reviewDone.current = true;
    else { reviewIdx.current++; reviewRevealed.current = false; }
    refresh();
  };

  useEffect(() => { refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const v = view.current;

  // ---------- TREE ----------
  const tree = CATS.map((cat) => {
    const ids = Object.keys(TOPICS).filter((id) => TOPICS[id].cat === cat);
    const topics = ids.map((id) => {
      const t = TOPICS[id];
      const active = v === "topic" && topicId.current === id;
      const dotStyle: CSSProperties = { width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: t.mastery >= 80 ? "#86bd74" : t.mastery >= 50 ? "#d8c46a" : "#6a6a74" };
      const style: CSSProperties = { display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "8px 11px", borderRadius: 9, background: active ? "rgba(183,148,246,.13)" : "transparent", color: active ? "#ececee" : "#c3c3cb", transition: "all .1s" };
      return { id, title: t.title, mastery: t.mastery + "%", dotStyle, style };
    });
    const mastery = topics.length ? Math.round(ids.reduce((s, id) => s + TOPICS[id].mastery, 0) / ids.length) : 0;
    return { name: cat, mastery, topics };
  });

  const dashBtnStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", borderRadius: 10, background: v === "dashboard" ? "rgba(183,148,246,.13)" : "transparent", color: v === "dashboard" ? "#ececee" : "#c3c3cb" };
  const reviewBtnStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", borderRadius: 10, background: v === "review" ? "rgba(183,148,246,.13)" : "transparent", color: v === "review" ? "#ececee" : "#c3c3cb" };
  const dueBadgeStyle: CSSProperties = { fontSize: 11, fontWeight: 700, fontFamily: '"Geist Mono",monospace', background: "#bda1f7", color: "#1a1024", borderRadius: 6, padding: "2px 7px" };

  // ---------- DASHBOARD RADAR ----------
  const cx = 100, cy = 90, R = 62;
  const pt = (i: number, frac: number): [number, number] => { const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5; return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac]; };
  const radarPoly = RADAR.map(([, val], i) => pt(i, val / 100).map((n) => n.toFixed(1)).join(",")).join(" ");
  const radarRings = [0.33, 0.66, 1].map((f) => ({ points: RADAR.map((_, i) => pt(i, f).map((n) => n.toFixed(1)).join(",")).join(" ") }));
  const radarAxes = RADAR.map((_, i) => { const [x, y] = pt(i, 1); return { x: x.toFixed(1), y: y.toFixed(1) }; });
  const radarLabels = RADAR.map(([name], i) => { const [x, y] = pt(i, 1.22); return { name, x: x.toFixed(1), y: (y + 3).toFixed(1), anchor: Math.abs(x - cx) < 8 ? "middle" : x > cx ? "start" : "end" }; });
  const recIds = Object.keys(TOPICS).sort((a, b) => TOPICS[a].mastery - TOPICS[b].mastery).slice(0, 3);

  // ---------- REPORT ----------
  interface ReportMoment { fen: string; from: string; to: string; tag: string; tagCol: string; moveNo: string; headline: string; detail: string; link: string }
  const reportMomentsRaw: ReportMoment[] = [
    { fen: "r1bqk1nr/bppp1ppp/p1n5/4p3/2B1P3/2P2N2/PP1P1PPP/RNBQ1RK1 b - - 0 6", from: "f1", to: "e1", tag: "Out of book", tagCol: "#d8c46a", moveNo: "move 7", headline: "You left theory with 7…Bg4?!", detail: "The main line is 7…a6 8.Bb3 Ba7, keeping the bishop's retreat and the tension. 7…Bg4 lets White gain time with h3.", link: "Study: Italian Game" },
    { fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", from: "", to: "", tag: "Missed tactic", tagCol: "#e0726a", moveNo: "move 28", headline: "You missed Re8#", detail: "Your opponent's king was trapped behind its own pawns. Re8 was immediate checkmate — a classic back-rank pattern.", link: "Study: Back-rank Weaknesses" },
    { fen: "r1bq1rk1/pp3ppp/2n1pn2/8/3P4/2N2N2/PP3PPP/R1BQ1RK1 w - - 0 1", from: "", to: "", tag: "Good plan", tagCol: "#86bd74", moveNo: "move 14", headline: "Well played: you blockaded d5", detail: "Against the isolated d-pawn you put a knight on d5 and traded attackers — exactly the right approach.", link: "" },
  ];

  // ---------- TOPIC ----------
  const topic = v === "topic" && topicId.current ? TOPICS[topicId.current] : null;
  const tdef = topic?.test;
  const testG = topic && tdef ? getTestGame() : null;
  const testInteractive = testStatus.current !== "correct";
  let testFeed: { bg: string; border: string; icon: string; title: string; color: string; text: string };
  if (testStatus.current === "correct") testFeed = { bg: "rgba(124,140,94,.1)", border: "rgba(124,140,94,.28)", icon: "✓", title: "Correct", color: "#a3c168", text: tdef ? tdef.ok : "" };
  else if (testStatus.current === "wrong") testFeed = { bg: "rgba(200,90,80,.1)", border: "rgba(200,90,80,.28)", icon: "✕", title: "Not the move", color: "#e0726a", text: tdef ? tdef.no : "" };
  else testFeed = { bg: "#16161b", border: "rgba(255,255,255,.05)", icon: "♟", title: "Your move", color: "#cfcfd6", text: "Make your move on the board — drag or tap a piece." };

  // ---------- REVIEW ----------
  const reviewCard = REVIEW[reviewIdx.current] || REVIEW[0];
  const reviewGrades: { label: string; interval: string; col: string }[] = [
    { label: "Again", interval: "<1m", col: "#e0726a" },
    { label: "Hard", interval: "8m", col: "#e0976a" },
    { label: "Good", interval: "1d", col: "#86a25e" },
    { label: "Easy", interval: "4d", col: "#6fa0c8" },
  ];

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "20px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1200, display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start" }}>

        {/* TREE */}
        <aside style={{ flex: "1 1 250px", minWidth: 240, maxWidth: 300, display: "flex", flexDirection: "column", gap: 6, position: "sticky", top: 76 }}>
          <button className="octree" onClick={goDashboard} style={dashBtnStyle}><span style={{ fontSize: 16 }}>◈</span><span style={{ fontWeight: 600, fontSize: 14 }}>Knowledge dashboard</span></button>
          <button className="octree" onClick={goReview} style={reviewBtnStyle}><span style={{ fontSize: 16 }}>↻</span><span style={{ fontWeight: 600, fontSize: 14, flex: 1, textAlign: "left" }}>Review</span><span style={dueBadgeStyle}>{dueCount.current}</span></button>
          <div style={{ height: 1, background: "rgba(255,255,255,.06)", margin: "8px 4px" }} />
          {tree.map((cat) => (
            <div key={cat.name}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 11px 5px" }}><span style={{ fontSize: 11, fontWeight: 700, color: "#7a7a84", letterSpacing: ".06em", textTransform: "uppercase", flex: 1 }}>{cat.name}</span><span style={{ fontSize: 11, color: "#6a6a74", fontFamily: '"Geist Mono",monospace' }}>{cat.mastery}%</span></div>
              {cat.topics.map((t) => (
                <button key={t.id} className="octree" onClick={() => openTopic(t.id)} style={t.style}>
                  <span style={t.dotStyle} />
                  <span style={{ flex: 1, textAlign: "left", fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.title}</span>
                  <span style={{ fontSize: 11, color: "#6a6a74", fontFamily: '"Geist Mono",monospace' }}>{t.mastery}</span>
                </button>
              ))}
            </div>
          ))}
        </aside>

        <section style={{ flex: "3 1 520px", minWidth: 300 }}>

          {/* DASHBOARD */}
          {v === "dashboard" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 25, fontWeight: 800, letterSpacing: "-.02em" }}>Theory</h1>
                <p style={{ margin: "4px 0 0", fontSize: 14.5, color: "#9a9aa6", maxWidth: 560 }}>A structured path through chess knowledge — openings, middlegame, endgames, strategy and tactics — that tracks what you've mastered and what to study next.</p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
                <div style={{ flex: "1 1 320px", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, padding: 20, display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#cfcfd6", alignSelf: "flex-start", marginBottom: 6 }}>Your strengths</div>
                  <svg viewBox="0 0 200 180" style={{ width: "100%", maxWidth: 300, height: "auto", overflow: "visible" }}>
                    {radarRings.map((r, i) => <polygon key={i} points={r.points} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="1" />)}
                    {radarAxes.map((a, i) => <line key={i} x1="100" y1="90" x2={a.x} y2={a.y} stroke="rgba(255,255,255,.06)" strokeWidth="1" />)}
                    <polygon points={radarPoly} fill="rgba(183,148,246,.22)" stroke="#bda1f7" strokeWidth="1.6" />
                    {radarLabels.map((l, i) => <text key={i} x={l.x} y={l.y} fill="#9a9aa6" fontSize="9" fontFamily="Hanken Grotesk" textAnchor={l.anchor as "middle" | "start" | "end"}>{l.name}</text>)}
                  </svg>
                </div>
                <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 14 }}>
                  <div onClick={goReview} className="occard" style={{ background: "linear-gradient(135deg,#241c33,#1c1c23)", border: "1px solid rgba(183,148,246,.22)", borderRadius: 16, padding: 18, cursor: "pointer" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}><div style={{ width: 40, height: 40, borderRadius: 11, background: "rgba(183,148,246,.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "#bda1f7" }}>↻</div><div><div style={{ fontSize: 16, fontWeight: 700 }}>{dueCount.current} positions due today</div><div style={{ fontSize: 13, color: "#9a9aa6" }}>Spaced-repetition review</div></div></div>
                    <div style={{ marginTop: 13, height: 40, borderRadius: 10, background: "#bda1f7", color: "#1a1024", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 14 }}>Start review →</div>
                  </div>
                  <div onClick={goReport} className="occard" style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, padding: "16px 18px", cursor: "pointer" }}>
                    <div style={{ fontSize: 11, color: "#7a7a84", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 5 }}>Theory-aware review</div>
                    <div style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.35 }}>“You left book on move 7 of the Italian.”</div>
                    <div style={{ fontSize: 13, color: "#9a9aa6", marginTop: 4 }}>See where your last game diverged from theory →</div>
                  </div>
                </div>
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 11 }}>Continue learning</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 12 }}>
                  {recIds.map((id) => {
                    const t = TOPICS[id];
                    return (
                      <button key={id} onClick={() => openTopic(id)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: "15px 16px" }}>
                        <div style={{ fontSize: 11, color: "#7a7a84", letterSpacing: ".04em", textTransform: "uppercase" }}>{t.cat}</div>
                        <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3 }}>{t.title}</div>
                        <div style={{ height: 6, borderRadius: 4, background: "#26262f", overflow: "hidden", marginTop: 10 }}><div style={{ height: "100%", width: t.mastery + "%", background: "linear-gradient(90deg,#9a73ef,#bda1f7)" }} /></div>
                        <div style={{ fontSize: 11.5, color: "#8a8a94", marginTop: 6, fontFamily: '"Geist Mono",monospace' }}>{t.mastery}% mastered</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TOPIC */}
          {v === "topic" && topic && (
            <article style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 680 }}>
              <div>
                <div style={{ fontSize: 12.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{topic.path}</div>
                <h1 style={{ margin: "6px 0 0", fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>{topic.title}</h1>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
                  <div style={{ flex: 1, maxWidth: 220, height: 7, borderRadius: 4, background: "#26262f", overflow: "hidden" }}><div style={{ height: "100%", width: topic.mastery + "%", background: "linear-gradient(90deg,#9a73ef,#bda1f7)" }} /></div>
                  <span style={{ fontSize: 12.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{topic.mastery}% mastered</span>
                </div>
              </div>
              {topic.blocks.map((b, i) => {
                if (b.type === "p") return <p key={i} style={{ margin: 0, fontFamily: '"Newsreader",Georgia,serif', fontSize: 17.5, lineHeight: 1.6, color: "#d6d6dd" }}>{b.text}</p>;
                if (b.type === "head") return <h3 key={i} style={{ margin: "6px 0 -4px", fontSize: 16, fontWeight: 700, color: "#ececee" }}>{b.text}</h3>;
                if (b.type === "ideas") return (
                  <div key={i} style={{ display: "flex", flexDirection: "column", gap: 9, background: "#1a1a21", border: "1px solid rgba(255,255,255,.05)", borderRadius: 13, padding: "15px 17px" }}>
                    {b.items!.map((it, j) => <div key={j} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}><span style={{ color: "#bda1f7", fontSize: 15, lineHeight: 1.4 }}>▸</span><span style={{ fontSize: 14.5, lineHeight: 1.5, color: "#cfcfd6" }}>{it}</span></div>)}
                  </div>
                );
                // board
                const frames = b._frames;
                const idx = Math.min(step.current[i] || 0, frames ? frames.length - 1 : 0);
                const fr = frames ? frames[idx] : { fen: b.fen!, from: "", to: "", san: "" };
                const moveLabel = frames ? (idx === 0 ? "Starting position" : "Move " + idx + " · " + fr.san) : "";
                return (
                  <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start", background: "#1a1a21", border: "1px solid rgba(255,255,255,.05)", borderRadius: 14, padding: 15 }}>
                    <div style={{ flex: "0 0 230px", maxWidth: "100%", width: 230 }}><Board fen={fr.fen} lastFrom={fr.from || null} lastTo={fr.to || null} coords /></div>
                    <div style={{ flex: 1, minWidth: 180, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "#c3c3cb" }}>{b.caption}</div>
                      {frames && (
                        <>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontFamily: '"Geist Mono",monospace', fontSize: 14, fontWeight: 600, color: "#bda1f7", flex: 1 }}>{moveLabel}</span>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button onClick={() => stepReset(i)} className="ocghost" style={{ height: 34, padding: "0 12px", borderRadius: 8, background: "#22222b", border: "1px solid rgba(255,255,255,.06)", fontSize: 15, color: "#9a9aa6" }}>↺</button>
                            <button onClick={() => stepPrev(i)} className="ocghost" style={{ flex: 1, height: 34, borderRadius: 8, background: "#22222b", border: "1px solid rgba(255,255,255,.06)", fontSize: 16, color: "#9a9aa6" }}>‹</button>
                            <button onClick={() => stepNext(i)} className="ocghost" style={{ flex: 1, height: 34, borderRadius: 8, background: "#22222b", border: "1px solid rgba(255,255,255,.06)", fontSize: 16, color: "#9a9aa6" }}>›</button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {tdef && testG && (
                <div style={{ background: "linear-gradient(135deg,#211b2e,#1a1a21)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 16, padding: 18 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}><span style={{ fontSize: 11, fontWeight: 700, color: "#bda1f7", letterSpacing: ".06em", textTransform: "uppercase" }}>Test yourself</span></div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 13 }}>{tdef.prompt}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
                    <div style={{ flex: "0 0 260px", maxWidth: "100%", width: 260 }}>
                      <InteractiveBoard
                        board={testG.board}
                        orientation="white"
                        interactive={testInteractive}
                        humanColor={testG.turn}
                        humanTurn={true}
                        getTargets={getTargets}
                        onMove={onTestMove}
                        lastMove={testLast.current}
                        checkSquare={testG.inCheck() ? testG.findKing(testG.turn) : -1}
                        coords
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={{ padding: "13px 15px", borderRadius: 12, background: testFeed.bg, border: `1px solid ${testFeed.border}`, minHeight: 84 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span style={{ fontSize: 16 }}>{testFeed.icon}</span><span style={{ fontSize: 14, fontWeight: 700, color: testFeed.color }}>{testFeed.title}</span></div>
                        <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "#c3c3cb" }}>{testFeed.text}</div>
                      </div>
                      <button onClick={testReset} className="ocghost" style={{ marginTop: 10, width: "100%", height: 36, borderRadius: 9, background: "#22222b", border: "1px solid rgba(255,255,255,.06)", fontSize: 13, fontWeight: 600, color: "#9a9aa6" }}>Reset position</button>
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                <button onClick={markMastered} className="ocbtn" style={{ height: 44, padding: "0 20px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 14 }}>{masteredSet.current[topicId.current!] ? "✓ Mastered" : "Mark as mastered"}</button>
                <button onClick={goDashboard} className="ocghost" style={{ height: 44, padding: "0 18px", borderRadius: 11, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", color: "#c3c3cb", fontWeight: 600, fontSize: 14 }}>Back to dashboard</button>
              </div>
            </article>
          )}

          {/* REVIEW */}
          {v === "review" && (
            <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
              <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div><h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Review</h1><div style={{ fontSize: 13, color: "#9a9aa6" }}>{reviewDone.current ? "Complete" : dueCount.current + " cards due"}</div></div>
                <button onClick={goDashboard} className="ocghost" style={{ height: 38, padding: "0 14px", borderRadius: 10, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", fontSize: 13, fontWeight: 600, color: "#c3c3cb" }}>Done</button>
              </div>
              {!reviewDone.current && (
                <div style={{ width: "100%", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
                  <div style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 8 }}><span style={{ fontSize: 11, fontWeight: 600, color: "#9a9aa6", background: "#262630", borderRadius: 6, padding: "4px 9px" }}>{reviewCard.topic}</span></div>
                  <div style={{ width: 260, maxWidth: "100%" }}><Board fen={reviewCard.fen} coords /></div>
                  <div style={{ fontSize: 15.5, fontWeight: 600, textAlign: "center" }}>{reviewCard.prompt}</div>
                  {reviewRevealed.current ? (
                    <>
                      <div style={{ width: "100%", background: "#16161b", borderRadius: 12, padding: "13px 15px", textAlign: "center" }}>
                        <div style={{ fontSize: 18, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: "#bda1f7" }}>{reviewCard.answer}</div>
                        <div style={{ fontSize: 13.5, color: "#c3c3cb", marginTop: 4, lineHeight: 1.45 }}>{reviewCard.expl}</div>
                      </div>
                      <div style={{ display: "flex", gap: 8, width: "100%" }}>
                        {reviewGrades.map((g) => (
                          <button key={g.label} onClick={grade} className="ocghost" style={{ flex: 1, padding: "9px 0", borderRadius: 10, background: "#22222b", border: "1px solid rgba(255,255,255,.06)", color: g.col, display: "flex", flexDirection: "column", gap: 1, alignItems: "center" }}>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{g.label}</div>
                            <div style={{ fontSize: 11, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{g.interval}</div>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <button onClick={reviewReveal} className="ocbtn" style={{ width: "100%", height: 46, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 15 }}>Show answer</button>
                  )}
                </div>
              )}
              {reviewDone.current && (
                <div style={{ width: "100%", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, padding: "34px 18px", textAlign: "center" }}>
                  <div style={{ width: 56, height: 56, borderRadius: 16, background: "rgba(124,140,94,.16)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, color: "#a3c168", margin: "0 auto" }}>✓</div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 14 }}>All caught up!</div>
                  <div style={{ fontSize: 14, color: "#9a9aa6", marginTop: 3 }}>You've cleared today's review queue. Come back tomorrow.</div>
                  <button onClick={goDashboard} className="ocbtn" style={{ marginTop: 18, height: 44, padding: "0 22px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 14 }}>Back to dashboard</button>
                </div>
              )}
            </div>
          )}

          {/* GAME REPORT */}
          {v === "report" && (
            <div style={{ maxWidth: 680, display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <button onClick={goDashboard} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 8 }}>← Dashboard</button>
                <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>Theory-aware game review</h1>
                <p style={{ margin: "5px 0 0", fontSize: 14, color: "#9a9aa6" }}>Your blitz game vs Training bot · Italian Game (C50)</p>
              </div>
              {reportMomentsRaw.map((m, i) => {
                const border = m.tag === "Missed tactic" ? "rgba(200,90,80,.22)" : m.tag === "Good plan" ? "rgba(124,140,94,.22)" : "rgba(216,196,106,.22)";
                const onStudy = m.link.includes("Italian") ? () => openTopic("italian") : m.link.includes("Back-rank") ? () => openTopic("backrank") : () => {};
                return (
                  <div key={i} style={{ background: "#1c1c23", border: `1px solid ${border}`, borderRadius: 16, padding: 16, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
                    <div style={{ flex: "0 0 180px", maxWidth: "100%", width: 180 }}><Board fen={m.fen} lastFrom={m.from || null} lastTo={m.to || null} /></div>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}><span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: m.tagCol, background: "rgba(255,255,255,.05)", borderRadius: 5, padding: "3px 8px" }}>{m.tag}</span><span style={{ fontSize: 13, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{m.moveNo}</span></div>
                      <div style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.4 }}>{m.headline}</div>
                      <div style={{ fontSize: 13.5, color: "#c3c3cb", lineHeight: 1.5, marginTop: 6 }}>{m.detail}</div>
                      {m.link && <button onClick={onStudy} style={{ marginTop: 10, fontSize: 13, fontWeight: 700, color: "#bda1f7" }}>{m.link} →</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
