// Studies — ported from Studies.dc.html. A shared-analysis studies browser with
// three views: a list of studies (tabs + cards with mini-boards), a "new study"
// creation form, and a viewer (chapter list + a stepping display board + move
// tokens + annotations + comments).
//
// Boards are presentational (Board), stepping through precomputed SAN-line frames
// built up-front with the engine. Custom start FENs (endgame studies) are honoured.
import { CSSProperties, useEffect, useReducer, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Board from "../components/Board";
import { ChessGame } from "../engine/chess";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const STD_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

interface Frame { fen: string; from: string; to: string; san: string }
interface Chapter {
  title: string;
  line: string[];
  fen?: string;
  customLine?: string[];
  comments: Record<number, string>;
  _frames?: Frame[];
  _startFen?: string;
}
interface Study {
  id: string;
  title: string;
  author: string;
  cat: string;
  catColor: string;
  chapters: number;
  likes: number;
  views: string;
  liked: boolean;
  chaps: Chapter[];
  remoteId?: number; // backend study id (real, user-created)
}

const CAT_COLORS: Record<string, string> = { Openings: "#86a25e", Endgames: "#6fa0c8", Classics: "#d8a35e", Strategy: "#bda1f7" };

const INITIAL_STUDIES: Study[] = [
  { id: "berlin", title: "The Berlin Defence: A Complete Repertoire", author: "the_professor", cat: "Openings", catColor: "#86a25e", chapters: 4, likes: 842, views: "12.4k", liked: false,
    chaps: [
      { title: "Main line: 4.O-O Nxe4", line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O", "Nxe4", "d4", "Nd6", "Bxc6", "dxc6", "dxe5", "Nf5", "Qxd8+", "Kxd8"], comments: { 0: "The Ruy López begins. 1.e4 e5 2.Nf3 Nc6 3.Bb5 — the Spanish.", 5: "3...Nf6, the Berlin Defence — rock-solid and famously hard to crack.", 11: "After 7.Bxc6 dxc6 Black accepts doubled pawns for the bishop pair.", 14: "8.Qxd8+ Kxd8 enters the famous Berlin endgame: queens off, Black's king has lost castling but the structure is sound." } },
      { title: "Anti-Berlin: 4.d3", line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "d3", "Bc5", "c3", "O-O", "O-O", "d6"], comments: { 6: "4.d3 sidesteps the endgame and keeps queens on for a slower game.", 10: "Both sides castle and prepare a classical maneuvering middlegame." } },
      { title: "The l'Hermet / 4...Bc5", line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O", "Bc5"], comments: { 7: "4...Bc5 is a sharp alternative to ...Nxe4, inviting tactical play." } },
      { title: "Endgame technique", line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O", "Nxe4", "d4", "Nd6", "Bxc6", "dxc6", "dxe5", "Nf5", "Qxd8+", "Kxd8", "Nc3", "Ke8", "h3", "h5"], comments: { 16: "9.Nc3 develops; Black untangles with ...Ke8 and ...h5 grabbing space.", 19: "The endgame is balanced — understanding the pawn structure is everything." } },
    ] },
  { id: "najdorf", title: "Najdorf Sicilian: The English Attack", author: "g_pawnstorm", cat: "Openings", catColor: "#86a25e", chapters: 3, likes: 631, views: "9.1k", liked: false,
    chaps: [
      { title: "Main line 6.Be3 e5", line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3", "Be6", "f3", "Be7"], comments: { 9: "5...a6 — the Najdorf, Black's most respected Sicilian.", 10: "6.Be3 signals the English Attack: f3, Qd2, O-O-O and a kingside pawn storm.", 11: "6...e5 strikes in the center, gaining space and the d4 square.", 14: "7.Nb3 retreats; 8.f3 prepares g4 and supports e4." } },
      { title: "6.Bg5 — the Classical", line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Bg5", "e6", "f4", "Be7"], comments: { 10: "6.Bg5 pins the knight and aims for sharp f4 play.", 12: "7.f4 — the Najdorf's most theoretical battlegrounds begin here." } },
      { title: "Black's queenside play", line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3", "Be6", "Qd2", "Nbd7"], comments: { 14: "8.Qd2 connects for queenside castling; Black plays ...Nbd7 and ...b5." } },
    ] },
  { id: "qgd", title: "Queen's Gambit Declined for Black", author: "endgame_emma", cat: "Openings", catColor: "#86a25e", chapters: 2, likes: 408, views: "6.7k", liked: false,
    chaps: [
      { title: "Orthodox: 5.Bg5 Be7", line: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3", "h6", "Bh4", "b6"], comments: { 6: "4.Bg5 — the Orthodox QGD, pinning the f6 knight.", 11: "...h6 puts the question to the bishop; 7.Bh4 keeps the pin.", 13: "...b6 prepares ...Bb7 for a solid, flexible setup." } },
      { title: "The Tartakower system", line: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3", "h6", "Bh4", "b6", "cxd5", "Nxd5"], comments: { 14: "8.cxd5 Nxd5 — the Tartakower, freeing Black's game with active pieces." } },
    ] },
  { id: "immortal", title: "Anderssen's Immortal Game (1851)", author: "the_lucena", cat: "Classics", catColor: "#d8a35e", chapters: 1, likes: 1204, views: "31.2k", liked: false,
    chaps: [
      { title: "Anderssen vs Kieseritzky", line: ["e4", "e5", "f4", "exf4", "Bc4", "Qh4+", "Kf1", "b5", "Bxb5", "Nf6", "Nf3", "Qh6", "d3", "Nh5", "Nh4", "Qg5", "Nf5", "c6"], comments: { 0: "London, 1851. The most famous attacking game ever played — the Immortal Game.", 2: "3.f4 — the King's Gambit, the romantic era's calling card.", 5: "5...Qh4+ 6.Kf1 — White gives up castling for fast development and attack.", 7: "7...b5!? Black counter-gambits, but Anderssen ignores material for the initiative.", 16: "Anderssen will go on to sacrifice both rooks and the queen to deliver mate with minor pieces — chess immortality." } },
    ] },
  { id: "caro", title: "Caro-Kann: The Advance Variation", author: "caro_kann_kid", cat: "Openings", catColor: "#86a25e", chapters: 2, likes: 356, views: "5.3k", liked: false,
    chaps: [
      { title: "3.e5 Bf5 main line", line: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Be2", "c5", "Be3", "Qb6"], comments: { 4: "3.e5 grabs space; the Advance is White's most ambitious try.", 5: "3...Bf5 — the whole point: Black develops the 'bad' bishop outside the chain.", 9: "...c5 strikes at White's center; the battle is over the d4 and e5 squares." } },
      { title: "Short System: 4.Nf3 e6 5.Be2", line: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Be2", "Ne7", "O-O", "h6"], comments: { 8: "5.Be2 — Nigel Short's quiet, positional approach.", 9: "...Ne7 reroutes toward g6 or f5 to challenge White's space." } },
    ] },
  { id: "endgames", title: "Essential Rook Endgames", author: "endgame_emma", cat: "Endgames", catColor: "#6fa0c8", chapters: 2, likes: 723, views: "14.8k", liked: false,
    chaps: [
      { title: "Lucena: building a bridge", line: [], fen: "2K5/2P1k3/8/8/8/8/r7/3R4 w - - 0 1", customLine: ["Rd4", "Ra1", "Kb7", "Rb1+", "Kc6", "Rc1+", "Kb6", "Rb1+", "Rb4"], comments: { 0: "The Lucena position — the fundamental winning method in rook endings.", 1: "1.Rd4! lifts the rook to the 4th rank to prepare the bridge.", 9: "5.Rb4! the bridge — the rook will block the checks and the pawn promotes." } },
      { title: "Philidor: the defensive draw", line: [], fen: "3k4/R7/4P3/3K4/8/8/8/5r2 b - - 0 1", customLine: ["Rf6", "e7", "Rf1"], comments: { 0: "The Philidor position — the key drawing method for the defender.", 1: "1...Rf6! keeps the rook on the 6th rank to stop the king's advance.", 2: "Once the pawn advances to the 6th, the rook swings behind for checks. A fortress draw." } },
    ] },
];

const alg = (sq: number) => "abcdefgh"[sq % 8] + (8 - ((sq / 8) | 0));

function buildChapter(ch: Chapter) {
  const startFen = ch.fen || undefined;
  const moves = ch.customLine || ch.line;
  const g = startFen ? new ChessGame(startFen) : new ChessGame();
  ch._frames = [{ fen: g.fen(), from: "", to: "", san: "" }];
  for (const san of moves) {
    const c = san.replace(/[+#]/g, "");
    const L = g.legalMoves();
    const m = L.find((x) => g.sanFor(x, L).replace(/[+#]/g, "") === c);
    if (!m) break;
    const r = g.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
    if (!r) break;
    ch._frames.push({ fen: g.fen(), from: alg(m.from), to: alg(m.to), san: r.san });
  }
  ch._startFen = startFen || START_FEN;
}

// precompute all frames once at module load
for (const st of INITIAL_STUDIES) for (const ch of st.chaps) buildChapter(ch);

// ---- backend study helpers ----
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
function pgnToSans(pgn: string): string[] {
  return (pgn || "").replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\d+\.(\.\.)?/g, " ").replace(/[+#!?]/g, "").replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, " ").split(/\s+/).filter(Boolean);
}
function remoteToCard(s: any): Study {
  return { id: "r" + s.id, remoteId: s.id, title: s.title, author: s.owner_name, cat: cap(s.category), catColor: CAT_COLORS[cap(s.category)] || "#86a25e", chapters: s.chapters, likes: s.likes, views: "", liked: false, chaps: [] };
}
function buildRemoteChapters(chapters: any[]): Chapter[] {
  return chapters.map((c) => {
    const ch: Chapter = { title: c.name, line: pgnToSans(c.pgn), fen: c.start_fen && c.start_fen !== STD_FEN ? c.start_fen : undefined, comments: {} };
    buildChapter(ch);
    return ch;
  });
}

const ago = (ts: number) => {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
};
const cBg = ["#86a25e", "#bda1f7", "#6fa0c8", "#d8a35e", "#e0976a", "#9bb56a"];

type View = "list" | "create" | "viewer";

const segBtn = (active: boolean): CSSProperties => ({ padding: "9px 15px", borderRadius: 9, fontSize: 13, fontWeight: 600, color: active ? "#1a1024" : "#9a9aa6", background: active ? "#bda1f7" : "#16161b", border: "1px solid rgba(255,255,255,.06)" });

const TABS: [string, string][] = [["featured", "Featured"], ["mine", "My studies"], ["openings", "Openings"], ["endgames", "Endgames"]];

export default function Studies() {
  const { user } = useSession();
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;

  const view = useRef<View>("list");
  const tab = useRef("featured");
  const remote = useRef<Study[]>([]); // backend (user-created) studies
  const current = useRef<Study | null>(null); // the open study
  const chapterIdx = useRef(0);
  const ply = useRef(0);
  const liked = useRef(false);
  const likeCount = useRef(0);
  const comments = useRef<{ id: number; author_name: string; body: string; created_at: number }[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [err, setErr] = useState("");

  // new-study form state — each chapter has a name + an optional PGN line
  const [nsName, setNsName] = useState("");
  const [nsCat, setNsCat] = useState("Openings");
  const [nsVisibility, setNsVisibility] = useState("public");
  const [nsChapters, setNsChapters] = useState<{ name: string; pgn: string }[]>([{ name: "Chapter 1", pgn: "" }]);

  const movesEl = useRef<HTMLDivElement | null>(null);

  const loadMine = () => { if (!user) { remote.current = []; refresh(); return; } api.studies({ mine: true }).then((r) => { remote.current = r.studies.map(remoteToCard); refresh(); }).catch(() => {}); };
  useEffect(() => { if (tab.current === "mine") loadMine(); /* eslint-disable-next-line */ }, [user]);

  const loadComments = (remoteId?: number) => {
    comments.current = []; setCommentDraft("");
    if (!remoteId) { refresh(); return; }
    api.studyComments(remoteId).then((r) => { comments.current = r.comments; refresh(); }).catch(() => {});
  };
  const open = async (s: Study) => {
    chapterIdx.current = 0; ply.current = 0;
    loadComments(s.remoteId);
    if (s.remoteId && s.chaps.length === 0) {
      current.current = { ...s }; liked.current = false; likeCount.current = s.likes; view.current = "viewer"; refresh();
      try {
        const { study, chapters, liked: lk } = await api.study(s.remoteId);
        current.current = { ...s, chaps: buildRemoteChapters(chapters), likes: study.likes };
        liked.current = lk; likeCount.current = study.likes; refresh();
      } catch { setErr("Could not load study"); }
    } else {
      current.current = s; liked.current = s.liked; likeCount.current = s.likes; view.current = "viewer"; refresh();
    }
  };
  const postComment = async () => {
    const s = current.current; if (!s || !s.remoteId) return;
    if (!user) { setErr("Sign in to comment."); return; }
    const body = commentDraft.trim(); if (!body) return;
    try { const cm = await api.addStudyComment(s.remoteId, body); comments.current = [...comments.current, cm]; setCommentDraft(""); refresh(); }
    catch (e: any) { setErr(e.message || "Could not post comment"); }
  };
  const backList = () => { view.current = "list"; current.current = null; refresh(); };
  const newStudy = () => { view.current = "create"; setErr(""); setNsName(""); setNsCat("Openings"); setNsVisibility("public"); setNsChapters([{ name: "Chapter 1", pgn: "" }]); refresh(); };
  const addChapter = () => setNsChapters((c) => [...c, { name: "Chapter " + (c.length + 1), pgn: "" }]);
  const removeChapter = (i: number) => setNsChapters((c) => { const next = c.filter((_, k) => k !== i); return next.length ? next : [{ name: "Chapter 1", pgn: "" }]; });
  const setChapter = (i: number, patch: Partial<{ name: string; pgn: string }>) => setNsChapters((c) => c.map((ch, k) => (k === i ? { ...ch, ...patch } : ch)));
  const createStudy = async () => {
    setErr("");
    if (!user) { setErr("Sign in to create a study."); return; }
    const name = nsName.trim() || "Untitled study";
    const payload = nsChapters.map((ch, i) => ({ name: ch.name.trim() || `Chapter ${i + 1}`, startFen: STD_FEN, pgn: ch.pgn.trim() }));
    try {
      const { id } = await api.createStudy(name, nsCat.toLowerCase(), nsVisibility, payload);
      tab.current = "mine";
      await api.studies({ mine: true }).then((r) => { remote.current = r.studies.map(remoteToCard); });
      const card = remote.current.find((s) => s.remoteId === id);
      if (card) open(card); else { view.current = "list"; refresh(); }
    } catch (e: any) { setErr(e.message || "Could not create study"); }
  };

  const setTab = (t: string) => { tab.current = t; setErr(""); if (t === "mine") loadMine(); refresh(); };
  const selectChapter = (i: number) => { chapterIdx.current = i; ply.current = 0; refresh(); };
  const gotoPly = (p: number) => { ply.current = p; refresh(); };
  const toggleLike = () => {
    const s = current.current; if (!s) return;
    if (s.remoteId) { if (!user) { setErr("Sign in to like studies."); return; } api.likeStudy(s.remoteId).then((r) => { liked.current = r.liked; likeCount.current = r.likes; refresh(); }).catch(() => {}); }
    else { liked.current = !liked.current; refresh(); }
  };
  const curChapter = (): Chapter | undefined => current.current?.chaps[chapterIdx.current];
  const navFirst = () => { ply.current = 0; refresh(); };
  const navPrev = () => { ply.current = Math.max(0, ply.current - 1); refresh(); };
  const navNext = () => { const f = curChapter()?._frames; if (f) { ply.current = Math.min(f.length - 1, ply.current + 1); refresh(); } };
  const navLast = () => { const f = curChapter()?._frames; if (f) { ply.current = f.length - 1; refresh(); } };

  const ctlStyle: CSSProperties = { flex: 1, height: 38, borderRadius: 9, background: "#22222b", border: "1px solid rgba(255,255,255,.05)", color: "#9a9aa6", fontSize: 16, display: "flex", alignItems: "center", justifyContent: "center" };

  const v = view.current;

  // ---- LIST (curated for featured/openings/endgames; backend for "mine") ----
  const listStudies = tab.current === "mine"
    ? remote.current
    : INITIAL_STUDIES.filter((s) => (tab.current === "openings" ? s.cat === "Openings" : tab.current === "endgames" ? s.cat === "Endgames" : true));

  // ---- VIEWER ----
  const study = current.current;
  const ch = v === "viewer" ? curChapter() : null;
  const frames = ch?._frames || [];
  const fr = frames[ply.current] || frames[0] || { fen: STD_FEN, from: "", to: "", san: "" };
  const comment = ch && ch.comments ? ch.comments[ply.current] : undefined;

  const moveTokens: { isNum?: boolean; text?: string; isMove?: boolean; san?: string; p?: number }[] = [];
  for (let p = 1; p < frames.length; p++) {
    if (p % 2 === 1) moveTokens.push({ isNum: true, text: (p - 1) / 2 + 1 + "." });
    moveTokens.push({ isMove: true, san: frames[p].san, p });
  }

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "20px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1180 }}>

        {/* LIST */}
        {v === "list" && (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 14, marginBottom: 20 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 25, fontWeight: 800, letterSpacing: "-.02em" }}>Studies</h1>
                <p style={{ margin: "4px 0 0", fontSize: 14, color: "#9a9aa6" }}>Annotated, shareable analysis — openings, endgames, and famous games, broken into chapters.</p>
              </div>
              <button onClick={newStudy} className="ocghost" style={{ height: 42, padding: "0 18px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", gap: 7 }}>＋ New study</button>
            </div>
            <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: "1px solid rgba(255,255,255,.06)" }}>
              {TABS.map(([m, label]) => (
                <button key={m} className="octab" onClick={() => setTab(m)} style={{ padding: "10px 15px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: tab.current === m ? "#ececee" : "#8a8a94", borderBottom: "2px solid " + (tab.current === m ? "#bda1f7" : "transparent"), marginBottom: -1 }}>{label}</button>
              ))}
            </div>
            {tab.current === "mine" && !user && (
              <div style={{ padding: "26px 16px", color: "#8a8a94", fontSize: 14 }}>Sign in to create and see your studies.</div>
            )}
            {tab.current === "mine" && user && listStudies.length === 0 && (
              <div style={{ padding: "26px 16px", color: "#6a6a74", fontSize: 14 }}>No studies yet — create your first one.</div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
              {listStudies.map((s) => (
                <button key={s.id} onClick={() => open(s)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "flex", gap: 14, padding: "15px 16px 13px" }}>
                    <div style={{ flex: "0 0 92px", width: 92 }}><Board fen={(s.chaps[0] && s.chaps[0]._startFen) || START_FEN} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.25 }}>{s.title}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}><span style={{ fontSize: 11, fontWeight: 700, color: s.catColor, background: "rgba(255,255,255,.05)", borderRadius: 5, padding: "2px 8px" }}>{s.cat}</span></div>
                      <div style={{ fontSize: 12, color: "#8a8a94", marginTop: 7 }}>by {s.author}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 16px", borderTop: "1px solid rgba(255,255,255,.05)", marginTop: "auto" }}>
                    <span style={{ fontSize: 11.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{s.chapters} chapters</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 11.5, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}><span>♥ {s.likes}</span><span>{s.views} views</span></div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {/* CREATE */}
        {v === "create" && (
          <>
            <button onClick={backList} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 14 }}>← All studies</button>
            <div style={{ maxWidth: 620, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 18, padding: 24 }}>
              <div style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-.02em", marginBottom: 4 }}>New study</div>
              <div style={{ fontSize: 13.5, color: "#9a9aa6", marginBottom: 22 }}>Create an annotated, shareable study. Add chapters and fill them with positions and analysis.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div>
                  <div style={{ fontSize: 12, color: "#9a9aa6", fontWeight: 600, marginBottom: 7 }}>Study name</div>
                  <input value={nsName} onChange={(e) => setNsName(e.target.value)} placeholder="e.g. My Sicilian Repertoire" style={{ width: "100%", background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, padding: "12px 14px", fontSize: 14, color: "#ececee", outline: "none", fontFamily: '"Hanken Grotesk",sans-serif' }} />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#9a9aa6", fontWeight: 600, marginBottom: 7 }}>Category</div>
                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                    {["Openings", "Endgames", "Classics", "Strategy"].map((c) => (
                      <button key={c} onClick={() => setNsCat(c)} style={segBtn(nsCat === c)}>{c}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#9a9aa6", fontWeight: 600, marginBottom: 7 }}>Visibility</div>
                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                    {([["public", "Public"], ["unlisted", "Unlisted"], ["private", "Private"]] as [string, string][]).map(([val, label]) => (
                      <button key={val} onClick={() => setNsVisibility(val)} style={segBtn(nsVisibility === val)}>{label}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}><span style={{ fontSize: 12, color: "#9a9aa6", fontWeight: 600 }}>Chapters</span><button onClick={addChapter} style={{ fontSize: 12.5, fontWeight: 700, color: "#bda1f7" }}>＋ Add chapter</button></div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                    {nsChapters.map((c, i) => (
                      <div key={i} style={{ background: "#16161b", border: "1px solid rgba(255,255,255,.06)", borderRadius: 11, padding: "11px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                          <span style={{ width: 22, height: 22, borderRadius: 6, background: "#2a2a33", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, fontFamily: '"Geist Mono",monospace', color: "#9a9aa6" }}>{i + 1}</span>
                          <input value={c.name} onChange={(e) => setChapter(i, { name: e.target.value })} placeholder="Chapter name" style={{ flex: 1, background: "transparent", border: "none", outline: "none", fontSize: 13.5, fontWeight: 500, color: "#ececee", fontFamily: '"Hanken Grotesk",sans-serif' }} />
                          <button onClick={() => removeChapter(i)} style={{ width: 26, height: 26, borderRadius: 7, background: "#26262f", color: "#8a8a94", fontSize: 13 }}>✕</button>
                        </div>
                        <textarea value={c.pgn} onChange={(e) => setChapter(i, { pgn: e.target.value })} placeholder="Paste moves / PGN — e.g. 1. e4 e5 2. Nf3 Nc6 3. Bb5" style={{ width: "100%", minHeight: 52, resize: "vertical", background: "#0f0f13", border: "1px solid rgba(255,255,255,.06)", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, color: "#cfcfd6", outline: "none", fontFamily: '"Geist Mono",monospace', lineHeight: 1.5 }} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              {err && <div style={{ color: "#e0726a", fontSize: 13, marginTop: 14 }}>{err}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 24 }}>
                <button onClick={backList} className="ocghost" style={{ flex: 1, height: 46, borderRadius: 12, background: "#26262f", border: "1px solid rgba(255,255,255,.07)", color: "#d7d7dd", fontWeight: 600, fontSize: 14 }}>Cancel</button>
                <button onClick={createStudy} style={{ flex: 1.6, height: 46, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15 }}>Create study</button>
              </div>
            </div>
          </>
        )}

        {/* VIEWER */}
        {v === "viewer" && study && (
          <>
            <button onClick={backList} style={{ fontSize: 13, color: "#9a9aa6", marginBottom: 14 }}>← All studies</button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>

              {/* chapter list */}
              <aside style={{ flex: "1 1 220px", minWidth: 200, maxWidth: 260, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, overflow: "hidden" }}>
                  <div style={{ padding: "13px 15px", borderBottom: "1px solid rgba(255,255,255,.05)" }}><div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.25 }}>{study.title}</div><div style={{ fontSize: 12, color: "#8a8a94", marginTop: 3 }}>by {study.author}</div></div>
                  <div style={{ padding: 6 }}>
                    {study.chaps.map((c, i) => (
                      <button key={i} className="occhap" onClick={() => selectChapter(i)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "8px 10px", borderRadius: 9, background: chapterIdx.current === i ? "rgba(183,148,246,.1)" : "transparent" }}>
                        <span style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, fontFamily: '"Geist Mono",monospace', background: chapterIdx.current === i ? "#bda1f7" : "#2a2a33", color: chapterIdx.current === i ? "#1a1024" : "#9a9aa6" }}>{i + 1}</span>
                        <span style={{ flex: 1, textAlign: "left", fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="ocghost" onClick={toggleLike} style={{ height: 40, padding: "0 16px", borderRadius: 11, fontWeight: 600, fontSize: 13, background: liked.current ? "rgba(224,114,106,.14)" : "#1c1c23", border: "1px solid " + (liked.current ? "rgba(224,114,106,.3)" : "rgba(255,255,255,.06)"), color: liked.current ? "#e0726a" : "#c3c3cb" }}>♥ {likeCount.current}</button>
                  <Link to="/analysis" className="ocghost" style={{ flex: 1, height: 40, borderRadius: 11, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", color: "#c3c3cb", fontWeight: 600, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>Analyse</Link>
                </div>
              </aside>

              {/* board */}
              <section style={{ flex: "1 1 360px", minWidth: 300, maxWidth: "min(520px, calc(100vh - 150px))" }}>
                <div style={{ borderRadius: 8, overflow: "hidden", boxShadow: "0 14px 40px rgba(0,0,0,.45)" }}><Board fen={fr.fen} lastFrom={fr.from || null} lastTo={fr.to || null} coords /></div>
                <div style={{ display: "flex", gap: 5, marginTop: 9 }}>
                  <button className="occtl" onClick={navFirst} style={ctlStyle}>≪</button>
                  <button className="occtl" onClick={navPrev} style={ctlStyle}>‹</button>
                  <button className="occtl" onClick={navNext} style={ctlStyle}>›</button>
                  <button className="occtl" onClick={navLast} style={ctlStyle}>≫</button>
                </div>
              </section>

              {/* annotations / moves */}
              <aside style={{ flex: "1 1 280px", minWidth: 260, maxWidth: 340, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, overflow: "hidden" }}>
                  <div style={{ padding: "12px 15px", borderBottom: "1px solid rgba(255,255,255,.05)", fontSize: 14, fontWeight: 700 }}>{ch?.title || (study.chaps.length === 0 ? "Loading…" : "")}</div>
                  <div ref={movesEl} style={{ padding: "11px 13px", display: "flex", flexWrap: "wrap", gap: "2px 0", alignItems: "baseline", maxHeight: 200, overflowY: "auto" }}>
                    {moveTokens.map((m, i) => m.isNum
                      ? <span key={i} style={{ fontSize: 13, color: "#6a6a74", fontFamily: '"Geist Mono",monospace', margin: "0 3px 0 6px" }}>{m.text}</span>
                      : <button key={i} className="ocmv" onClick={() => gotoPly(m.p!)} style={{ padding: "3px 6px", borderRadius: 5, fontSize: 13.5, fontFamily: '"Geist Mono",monospace', fontWeight: ply.current === m.p ? 700 : 500, color: ply.current === m.p ? "#1a1024" : "#d4d4da", background: ply.current === m.p ? "#bda1f7" : "transparent" }}>{m.san}</button>
                    )}
                  </div>
                </div>
                <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: "15px 16px", minHeight: 120 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: "#7a7a84", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 8 }}>Annotation</div>
                  {comment
                    ? <div style={{ fontFamily: '"Newsreader",Georgia,serif', fontSize: 16, lineHeight: 1.55, color: "#d6d6dd" }}>{comment}</div>
                    : <div style={{ fontSize: 13.5, color: "#5e5e68", fontStyle: "italic" }}>Step through the moves — annotations appear here.</div>}
                </div>
                {study.remoteId ? (
                  <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, overflow: "hidden" }}>
                    <div style={{ padding: "11px 15px", borderBottom: "1px solid rgba(255,255,255,.05)", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>Comments <span style={{ fontSize: 11, color: "#8a8a94", fontFamily: '"Geist Mono",monospace', fontWeight: 500 }}>{comments.current.length}</span></div>
                    <div style={{ padding: "9px 13px", display: "flex", flexDirection: "column", gap: 11 }}>
                      {comments.current.length === 0
                        ? <div style={{ fontSize: 13, color: "#5e5e68", fontStyle: "italic", padding: "4px 0" }}>No comments yet{user ? " — start the discussion." : "."}</div>
                        : comments.current.map((c, i) => (
                          <div key={c.id} style={{ display: "flex", gap: 10 }}>
                            <div style={{ width: 30, height: 30, borderRadius: 8, background: cBg[i % cBg.length], display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{(c.author_name[0] || "?").toUpperCase()}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ fontSize: 12.5, fontWeight: 600 }}>{c.author_name}</span><span style={{ fontSize: 11, color: "#6a6a74" }}>{ago(c.created_at)} ago</span></div>
                              <div style={{ fontSize: 13, color: "#c3c3cb", lineHeight: 1.45, marginTop: 2, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{c.body}</div>
                            </div>
                          </div>
                        ))}
                    </div>
                    {user
                      ? <div style={{ display: "flex", borderTop: "1px solid rgba(255,255,255,.05)" }}><input value={commentDraft} onChange={(e) => setCommentDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && postComment()} placeholder="Add a comment…" style={{ flex: 1, background: "transparent", border: "none", outline: "none", padding: "11px 14px", fontSize: 13, color: "#ececee" }} /><button onClick={postComment} disabled={!commentDraft.trim()} style={{ padding: "0 16px", fontSize: 13, fontWeight: 700, color: commentDraft.trim() ? "#bda1f7" : "#5e5e68" }}>Post</button></div>
                      : <div style={{ borderTop: "1px solid rgba(255,255,255,.05)", padding: "11px 14px", fontSize: 12.5, color: "#7a7a84" }}>Sign in to comment.</div>}
                  </div>
                ) : null}
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
