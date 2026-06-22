// Game vs computer — ported from Game.dc.html.
// DCLogic instance fields -> refs + a force-render tick (mirrors refresh()).
// The bot now uses the real search engine (ai.bestMove) instead of randomMove.
import { CSSProperties, useEffect, useReducer, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import InteractiveBoard from "../components/InteractiveBoard";
import { ChessGame, colorOf, START_FEN, randomChess960Fen } from "../engine/chess";
import type { MoveRecord } from "../engine/chess";
import { bestMove } from "../engine/ai";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { color, font } from "../theme/tokens";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
type Side = "w" | "b";

interface ChatMsg { system?: boolean; from?: "you" | "them"; text: string }
interface Result { winner: Side | null; reason: string; human: "win" | "loss" | "draw"; delta: number }

// botRating -> search level 1..8
const levelForRating = (r: number) => Math.max(1, Math.min(8, Math.round((r - 800) / 220)));

export default function Game() {
  const [, force] = useReducer((n) => n + 1, 0);
  const refresh = force;
  const { user } = useSession();
  const userRef = useRef(user);
  userRef.current = user;

  // variant play (Chess960 etc.) is launched from the Variants page via ?variant=&fen=
  const [params] = useSearchParams();
  const variant = useRef<string>(params.get("variant") || "standard");
  const startFen = useRef<string>(params.get("fen") || START_FEN);
  const VARIANT_LABELS: Record<string, string> = { chess960: "Chess960", threecheck: "Three-check", kingofthehill: "King of the Hill", racingkings: "Racing Kings", antichess: "Antichess", horde: "Horde", atomic: "Atomic", crazyhouse: "Crazyhouse" };
  const variantLabel = useRef<string>(VARIANT_LABELS[variant.current] || "");

  // --- engine + game state (refs, mirroring the prototype's instance fields) ---
  const game = useRef<InstanceType<typeof ChessGame> | null>(null);
  const clock = useRef<{ w: number; b: number }>({ w: 300000, b: 300000 });
  const increment = useRef(3);
  const baseTime = useRef(300000);
  const moveLog = useRef<{ from: number; to: number; promo: string | null; drop?: string }[]>([]);
  const dropSel = useRef<string | null>(null); // crazyhouse: armed pocket piece
  const lastMove = useRef<{ from: number; to: number } | null>(null);
  const over = useRef(false);
  const started = useRef(false);
  const result = useRef<Result | null>(null);
  const viewPly = useRef<number | null>(null);
  const orientation = useRef<"white" | "black">("white");
  const soundOn = useRef(true);
  const drawOffered = useRef(false);
  const confirmResign = useRef(false);
  const promo = useRef<{ from: number; to: number } | null>(null);
  const humanColor = useRef<Side>("w");
  const botColor = useRef<Side>("b");
  const botName = useRef("Training bot");
  const botRating = useRef(1500);
  const chat = useRef<ChatMsg[]>([]);

  const lastTs = useRef(0);
  const clockTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const botT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drawT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tbT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const movesEl = useRef<HTMLDivElement | null>(null);
  const chatEl = useRef<HTMLDivElement | null>(null);
  const chatField = useRef<HTMLInputElement | null>(null);
  const actx = useRef<AudioContext | null>(null);

  useEffect(() => {
    boot();
    return () => {
      if (clockTimer.current) clearInterval(clockTimer.current);
      [botT, drawT, tbT].forEach((t) => t.current && clearTimeout(t.current));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function boot() {
    game.current = new ChessGame(startFen.current, variant.current);
    increment.current = 3;
    baseTime.current = 300000;
    clock.current = { w: baseTime.current, b: baseTime.current };
    moveLog.current = [];
    lastMove.current = null;
    dropSel.current = null;
    chat.current = [{ system: true, text: (variantLabel.current ? variantLabel.current + " · " : "") + botName.current + " joined the game." }, { from: "them", text: "gl hf!" }];
    started.current = true;
    over.current = false;
    result.current = null;
    lastTs.current = performance.now();
    clockTimer.current = setInterval(tick, 130);
    refresh();
  }

  function tick() {
    const g = game.current;
    if (!g || over.current || !started.current) return;
    const now = performance.now();
    const dt = now - lastTs.current;
    lastTs.current = now;
    // the clock doesn't start until the first move is played (no ticking at move 0)
    if (moveLog.current.length === 0) { refresh(); return; }
    const c = g.turn;
    clock.current[c] = Math.max(0, clock.current[c] - dt);
    if (clock.current[c] === 0) { end({ winner: c === "w" ? "b" : "w", reason: "time" }); return; }
    refresh();
  }

  // --- helpers ---
  const isLive = () => viewPly.current === null;
  const interactive = () => !!game.current && !over.current && isLive() && !promo.current;
  const boardArray = (): (string | null)[] => {
    const g = game.current!;
    if (isLive()) return g.board;
    if (viewPly.current === 0) return new ChessGame(startFen.current, variant.current).board;
    return new ChessGame(g.history[viewPly.current! - 1].fen).board;
  };
  const viewLastMove = () => {
    const g = game.current!;
    if (isLive()) return lastMove.current;
    if (viewPly.current === 0) return null;
    const h = g.history[viewPly.current! - 1];
    return { from: h.from, to: h.to };
  };
  const checkSquare = () => {
    const g = game.current!;
    if (isLive()) return g.inCheck() ? g.findKing(g.turn) : -1;
    if (viewPly.current === 0) return -1;
    const gg = new ChessGame(g.history[viewPly.current! - 1].fen);
    return gg.inCheck() ? gg.findKing(gg.turn) : -1;
  };
  const getTargets = (sq: number) => {
    const ms = game.current!.legalMovesFrom(sq);
    const t = new Set(ms.map((m) => m.to));
    // also expose "king takes own rook" as a castling target (needed for Chess960,
    // harmless for standard — it just adds the rook square alongside g/c)
    for (const m of ms) if (m.castle && m.rookFrom !== undefined) t.add(m.rookFrom);
    return [...t];
  };
  const getPremoveTargets = (sq: number) => {
    const g = game.current!;
    const p = g.board[sq];
    if (!p) return [];
    const tmp = new ChessGame(g.fen());
    tmp.turn = colorOf(p);
    return tmp.pseudoLegal(tmp.turn).filter((m) => m.from === sq).map((m) => m.to);
  };

  // --- move flow ---
  function onMove(from: number, to: number) {
    const g = game.current!;
    if (g.turn !== humanColor.current && !over.current) {
      // a premove fired from the board on the human's turn already filters; ignore stray
    }
    const p = g.board[from];
    if (!p) return;
    const rank = (to / 8) | 0;
    if (p.toUpperCase() === "P" && (rank === 0 || rank === 7)) {
      promo.current = { from, to };
      refresh();
      return;
    }
    commit(from, to, null);
  }
  function pickPromo(piece: string) {
    if (!promo.current) return;
    const { from, to } = promo.current;
    promo.current = null;
    commit(from, to, piece);
  }
  function commit(from: number, to: number, p: string | null) {
    const g = game.current!;
    const mover = g.turn;
    const res = g.move(from, to, p);
    if (!res) { refresh(); return; }
    clock.current[mover] += increment.current * 1000;
    moveLog.current.push({ from, to, promo: p });
    lastMove.current = { from, to };
    viewPly.current = null;
    sound(res.san.includes("#") ? "end" : res.san.includes("+") ? "check" : res.capture ? "capture" : "move");
    scrollMoves();
    if (!checkEnd()) {
      if (g.turn === botColor.current) scheduleBot();
    }
    refresh();
  }
  function commitDrop(type: string, to: number) {
    const g = game.current!;
    const mover = g.turn;
    const res = g.drop(type, to);
    if (!res) { refresh(); return; }
    clock.current[mover] += increment.current * 1000;
    moveLog.current.push({ from: -1, to, promo: null, drop: type });
    lastMove.current = { from: to, to };
    viewPly.current = null;
    dropSel.current = null;
    sound(res.san.includes("#") ? "end" : res.san.includes("+") ? "check" : "move");
    scrollMoves();
    if (!checkEnd()) { if (g.turn === botColor.current) scheduleBot(); }
    refresh();
  }
  function checkEnd() {
    const g = game.current!;
    // variant win/draw conditions take precedence over standard mate/stalemate
    const vs = g.variantStatus();
    if (vs) { end({ winner: vs.winner, reason: vs.reason }); return true; }
    if (g.isCheckmate()) { end({ winner: g.turn === "w" ? "b" : "w", reason: "checkmate" }); return true; }
    if (g.isStalemate()) { end({ winner: null, reason: "stalemate" }); return true; }
    if (g.isInsufficient()) { end({ winner: null, reason: "material" }); return true; }
    if (g.isThreefold()) { end({ winner: null, reason: "threefold" }); return true; }
    if (g.isFiftyMove()) { end({ winner: null, reason: "fifty" }); return true; }
    return false;
  }
  function scheduleBot() {
    if (botT.current) clearTimeout(botT.current);
    const g = game.current!;
    const fen = g.fen();
    const level = levelForRating(botRating.current);
    const minThink = 420 + Math.random() * 500;
    const t0 = performance.now();
    bestMove(fen, level, variant.current).then((m) => {
      if (over.current || !game.current || game.current.fen() !== fen) return;
      const wait = Math.max(0, minThink - (performance.now() - t0));
      botT.current = setTimeout(() => {
        if (over.current || !game.current) return;
        const mv = m || game.current.randomMove();
        if (!mv) { checkEnd(); return; }
        if (mv.drop) commitDrop(mv.drop, mv.to); // crazyhouse: bot dropped a piece
        else commit(mv.from, mv.to, mv.promotion ? mv.promotion.toUpperCase() : null);
      }, wait);
    });
  }
  function end(r: { winner: Side | null; reason: string }) {
    if (over.current) return;
    over.current = true;
    started.current = false;
    const human = r.winner === null ? "draw" : r.winner === humanColor.current ? "win" : "loss";
    // vs-computer is always casual — it never affects rating (no fabricated delta)
    result.current = { ...r, human, delta: 0 };
    if (r.reason === "resignation" && r.winner === botColor.current) chat.current.push({ from: "them", text: "gg" });
    else if (human === "loss") chat.current.push({ from: "them", text: "gg wp" });
    else if (human === "win") chat.current.push({ from: "them", text: "gg, well played" });
    if (botT.current) clearTimeout(botT.current);
    refresh();
    saveResult(r, human);
  }
  function saveResult(r: { winner: Side | null; reason: string }, _human: string) {
    const u = userRef.current;
    if (!u) return; // only persist for signed-in players
    const result = r.winner === null ? "1/2-1/2" : r.winner === "w" ? "1-0" : "0-1";
    const humanIsWhite = humanColor.current === "w";
    const pgn = game.current!.history.map((h, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${h.san}` : h.san)).join(" ");
    api.saveGame({
      whiteId: humanIsWhite ? u.id : null,
      blackId: humanIsWhite ? null : u.id,
      whiteName: humanIsWhite ? u.username : botName.current,
      blackName: humanIsWhite ? botName.current : u.username,
      result,
      termination: r.reason,
      category: "blitz",
      timeControl: "5+3",
      rated: false, // vs computer is casual
      pgn,
      fenFinal: game.current!.fen(),
      ply: game.current!.history.length,
    }).catch(() => {});
  }

  // --- actions ---
  const flip = () => { orientation.current = orientation.current === "white" ? "black" : "white"; refresh(); };
  const toggleSound = () => { soundOn.current = !soundOn.current; refresh(); };
  const resign = () => { if (game.current && !over.current) { confirmResign.current = true; refresh(); } };
  const cancelResign = () => { confirmResign.current = false; refresh(); };
  const doResign = () => { confirmResign.current = false; if (game.current && !over.current) end({ winner: botColor.current, reason: "resignation" }); };
  const offerDraw = () => {
    if (!game.current || over.current || drawOffered.current) return;
    drawOffered.current = true; refresh();
    if (drawT.current) clearTimeout(drawT.current);
    drawT.current = setTimeout(() => {
      drawOffered.current = false;
      if (over.current) return;
      if (Math.random() < 0.4) end({ winner: null, reason: "agreement" });
      else { chat.current.push({ from: "them", text: "i'll play on" }); refresh(); }
    }, 1300);
  };
  const takeback = () => {
    const g = game.current;
    if (!g || over.current || moveLog.current.length === 0) return;
    if (tbT.current) clearTimeout(tbT.current);
    if (botT.current) clearTimeout(botT.current);
    chat.current.push({ system: true, text: "Takeback accepted." });
    refresh();
    tbT.current = setTimeout(() => {
      const pops = moveLog.current.length % 2 === 1 ? 1 : 2;
      for (let k = 0; k < pops && moveLog.current.length; k++) moveLog.current.pop();
      rebuild();
      refresh();
    }, 480);
  };
  function rebuild() {
    const g = new ChessGame(startFen.current, variant.current);
    for (const mv of moveLog.current) {
      if (mv.drop) g.drop(mv.drop, mv.to);
      else g.move(mv.from, mv.to, mv.promo ? mv.promo.toUpperCase() : null);
    }
    game.current = g;
    const h = g.history[g.history.length - 1];
    lastMove.current = h ? { from: h.from, to: h.to } : null;
    viewPly.current = null;
    over.current = false;
    result.current = null;
    started.current = true;
    lastTs.current = performance.now();
  }
  const rematch = () => newGame(false);
  const newOpponent = () => newGame(true);
  function newGame(fresh: boolean) {
    // a "new opponent" in Chess960 means a fresh random starting position; a rematch keeps it
    if (fresh && variant.current === "chess960") startFen.current = randomChess960Fen();
    game.current = new ChessGame(startFen.current, variant.current);
    clock.current = { w: baseTime.current, b: baseTime.current };
    moveLog.current = [];
    lastMove.current = null;
    over.current = false;
    result.current = null;
    promo.current = null;
    viewPly.current = null;
    drawOffered.current = false;
    started.current = true;
    lastTs.current = performance.now();
    if (fresh) {
      const names = ["Endgame bot", "Tactics bot", "Training bot", "Practice bot"];
      botName.current = names[(Math.random() * names.length) | 0];
      botRating.current = 1300 + ((Math.random() * 6) | 0) * 100;
    }
    chat.current = [{ system: true, text: botName.current + " joined the game." }, { from: "them", text: "gl!" }];
    refresh();
  }

  const navFirst = () => { viewPly.current = 0; refresh(); };
  const navPrev = () => { const t = viewPly.current === null ? game.current!.history.length : viewPly.current; viewPly.current = Math.max(0, t - 1); refresh(); };
  const navNext = () => { const h = game.current!.history.length; const t = viewPly.current === null ? h : viewPly.current; const n = Math.min(h, t + 1); viewPly.current = n === h ? null : n; refresh(); };
  const navLast = () => { viewPly.current = null; refresh(); };
  const gotoPly = (p: number) => { viewPly.current = p === game.current!.history.length ? null : p; refresh(); };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const t = (chatField.current?.value || "").trim();
    if (!t) return;
    chat.current.push({ from: "you", text: t });
    if (chatField.current) chatField.current.value = "";
    refresh();
    scrollChat();
  };
  const scrollChat = () => setTimeout(() => { if (chatEl.current) chatEl.current.scrollTop = chatEl.current.scrollHeight; }, 30);
  const scrollMoves = () => setTimeout(() => { if (movesEl.current) movesEl.current.scrollTop = movesEl.current.scrollHeight; }, 30);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!game.current) return;
      const tag = (e.target as HTMLElement)?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowLeft") { e.preventDefault(); navPrev(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); navNext(); }
      else if (e.key === "ArrowUp" || e.key === "Home") { e.preventDefault(); navFirst(); }
      else if (e.key === "ArrowDown" || e.key === "End") { e.preventDefault(); navLast(); }
      else if (e.key === "f" || e.key === "F") flip();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function sound(type: string) {
    if (!soundOn.current) return;
    try {
      if (!actx.current) actx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      const ac = actx.current!;
      const now = ac.currentTime;
      const blip = (freq: number, t0: number, dur: number, vol: number) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine"; o.frequency.value = freq;
        g.gain.setValueAtTime(0, now + t0); g.gain.linearRampToValueAtTime(vol, now + t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
        o.connect(g); g.connect(ac.destination); o.start(now + t0); o.stop(now + t0 + dur);
      };
      if (type === "capture") { blip(320, 0, 0.12, 0.18); blip(180, 0.02, 0.14, 0.12); }
      else if (type === "check") { blip(660, 0, 0.1, 0.16); blip(880, 0.08, 0.12, 0.14); }
      else if (type === "end") { blip(520, 0, 0.14, 0.16); blip(392, 0.12, 0.2, 0.15); blip(330, 0.26, 0.26, 0.14); }
      else blip(440, 0, 0.09, 0.14);
    } catch {}
  }

  // --- view ---
  const fmtClock = (ms: number) => {
    const s = ms / 1000;
    if (s >= 20) { const m = Math.floor(s / 60), ss = Math.floor(s % 60); return m + ":" + String(ss).padStart(2, "0"); }
    return s.toFixed(1);
  };

  if (!game.current) return <main style={{ flex: 1 }} />;
  const g = game.current;
  const board = boardArray();
  const last = viewLastMove();
  const checkSq = checkSquare();
  const hist = g.history;
  const curPly = viewPly.current === null ? hist.length : viewPly.current;

  const humanIsWhite = humanColor.current === "w";
  const bottomColor: Side = orientation.current === "white" ? "w" : "b";
  const topColor: Side = bottomColor === "w" ? "b" : "w";
  const activeColor = !over.current && started.current ? g.turn : null;
  const diff = g.materialDiff();
  const player = (c: Side) => {
    const isHuman = c === humanColor.current;
    const myRating = userRef.current?.ratings?.blitz ? Math.round(userRef.current.ratings.blitz.rating) : "";
    return { name: isHuman ? (userRef.current?.username || "You") : botName.current, rating: isHuman ? myRating : botRating.current, isHuman, captured: g.capturedBy(c).map((t) => GLYPH[t]), avatarGlyph: isHuman ? (userRef.current?.username?.[0]?.toUpperCase() || "·") : "♟", side: (isHuman ? "you" : "them") as "you" | "them" };
  };
  const matFor = (c: Side) => { const adv = c === "w" ? diff : -diff; return adv > 0 ? "+" + adv : ""; };
  void humanIsWhite;

  const rows = [];
  for (let i = 0; i < hist.length; i += 2) {
    rows.push({ num: i / 2 + 1 + ".", w: hist[i], b: hist[i + 1] as MoveRecord | undefined, wPly: i + 1, bPly: i + 2 });
  }

  const r = result.current;
  let resultTitle = "", resultReason = "", resultBadge = "";
  let badgeBg: string = color.raised2, badgeColor: string = color.accent;
  if (r) {
    const reasons: Record<string, string> = { checkmate: "by checkmate", time: "on time", resignation: "by resignation", stalemate: "Stalemate", material: "Insufficient material", threefold: "Threefold repetition", fifty: "Fifty-move rule", agreement: "Draw by agreement", kingofthehill: "king reached the center", threecheck: "by three checks", racingkings: "king reached the 8th rank", antichess: "all pieces lost", horde: "the horde fell", atomic: "by explosion", draw: "Draw" };
    resultReason = reasons[r.reason] || "";
    if (r.human === "win") { resultTitle = "You won"; resultBadge = "✓"; badgeBg = "rgba(124,140,94,.18)"; badgeColor = "#a3c168"; if (r.reason === "resignation") resultReason = botName.current + " resigned"; }
    else if (r.human === "loss") { resultTitle = "You lost"; resultBadge = "✕"; badgeBg = "rgba(200,90,80,.16)"; badgeColor = "#d98b80"; if (r.reason === "resignation") resultReason = "You resigned"; }
    else { resultTitle = "Draw"; resultBadge = "½"; badgeBg = "rgba(150,150,160,.16)"; badgeColor = "#b6b6c0"; }
  }

  const cardStyle = (active: boolean): CSSProperties => ({ display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderRadius: 12, background: active ? "rgba(183,148,246,.07)" : color.surface, border: `1px solid ${active ? "rgba(183,148,246,.32)" : color.border}`, transition: "border-color .15s,background .15s" });
  const avatar = (side: "you" | "them"): CSSProperties => ({ width: 40, height: 40, borderRadius: 10, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: side === "you" ? 16 : 20, fontWeight: 700, background: side === "you" ? "linear-gradient(135deg,#3a3a46,#26262e)" : "linear-gradient(135deg,#2e2e38,#222229)", color: side === "you" ? "#cdb8f5" : "#7c8c5e", border: `1px solid ${color.border}` });
  const tagStyle = (isHuman: boolean): CSSProperties => isHuman ? { display: "none" } : { fontSize: 9.5, fontWeight: 700, letterSpacing: ".06em", padding: "2px 6px", borderRadius: 5, background: "rgba(124,140,94,.16)", color: "#9bb56a" };
  const clockStyle = (active: boolean, low: boolean): CSSProperties => ({ fontFamily: font.mono, fontSize: 26, fontWeight: 600, letterSpacing: "-.01em", padding: "6px 14px", borderRadius: 10, minWidth: 92, textAlign: "center", flexShrink: 0, background: active ? "#2b2b35" : color.surfaceAlt, color: low ? "#e87878" : active ? "#fff" : color.textMute, border: `1px solid ${active ? "rgba(183,148,246,.35)" : color.border}`, transition: "all .15s" });
  const ctl: CSSProperties = { flex: 1, height: 38, borderRadius: 9, background: color.raised, border: `1px solid ${color.border}`, color: color.textDim, fontSize: 17, display: "flex", alignItems: "center", justifyContent: "center", transition: "all .12s" };
  const actionBtn = (pending: boolean): CSSProperties => ({ flex: 1, height: 44, borderRadius: 11, fontSize: 13.5, fontWeight: 600, background: pending ? "rgba(183,148,246,.16)" : color.surface, border: `1px solid ${pending ? "rgba(183,148,246,.3)" : color.border}`, color: pending ? "#cdb8f5" : "#c3c3cb", transition: "all .12s" });

  const PlayerCard = ({ c }: { c: Side }) => {
    const pl = player(c);
    return (
      <div style={cardStyle(activeColor === c)}>
        <div style={avatar(pl.side)}>{pl.avatarGlyph}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pl.name}</span>
            <span style={{ fontSize: 13, color: color.textMute, fontFamily: font.mono }}>{pl.rating}</span>
            {!pl.isHuman && <span style={tagStyle(false)}>BOT</span>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 1, height: 18, marginTop: 2 }}>
            {pl.captured.map((gl, k) => (
              <span key={k} style={{ fontSize: 15, color: pl.side === "you" ? "#e8e6df" : "#3a3a40", lineHeight: 1, WebkitTextStroke: pl.side === "you" ? ".7px #b8b6ad" : ".7px #5a5a62" }}>{gl}</span>
            ))}
            {matFor(c) && <span style={{ fontSize: 12, color: "#7c8c5e", fontFamily: font.mono, marginLeft: 4, fontWeight: 600 }}>{matFor(c)}</span>}
          </div>
        </div>
        <div style={clockStyle(activeColor === c, clock.current[c] < 20000)}>{fmtClock(clock.current[c])}</div>
      </div>
    );
  };

  // crazyhouse: pocket of pieces in hand; the human's bar is clickable to arm a drop
  const isCz = variant.current === "crazyhouse";
  const dropTargets = isCz && dropSel.current && g.turn === humanColor.current && !over.current
    ? g.legalMoves().filter((m) => m.drop === dropSel.current).map((m) => m.to)
    : [];
  const PocketBar = ({ c }: { c: Side }) => {
    const pk = g.pockets[c];
    const clickable = c === humanColor.current && !over.current;
    const order = ["Q", "R", "B", "N", "P"];
    const empty = order.every((t) => !pk[t]);
    return (
      <div style={{ display: "flex", gap: 6, alignItems: "center", minHeight: 36, padding: "4px 10px", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 10 }}>
        {empty ? <span style={{ fontSize: 12, color: color.textMute }}>Pocket empty</span> : order.map((t) => pk[t] ? (
          <button key={t} disabled={!clickable} onClick={() => { dropSel.current = dropSel.current === t ? null : t; refresh(); }}
            style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 8, cursor: clickable ? "pointer" : "default", background: dropSel.current === t && clickable ? "rgba(183,148,246,.25)" : color.raised, border: `1px solid ${dropSel.current === t && clickable ? color.accent : color.border}` }}>
            <span style={{ fontSize: 19, lineHeight: 1, color: c === "w" ? "#f6f4ee" : "#2b2b31", WebkitTextStroke: c === "w" ? "1px #46474a" : "1px #08080a" }}>{GLYPH[t]}</span>
            <span style={{ fontSize: 12, fontFamily: font.mono, color: color.textDim }}>{pk[t]}</span>
          </button>
        ) : null)}
      </div>
    );
  };

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 40px", width: "100%" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 22, width: "100%", maxWidth: 1180, alignItems: "flex-start", justifyContent: "center" }}>

        {/* BOARD COLUMN */}
        <section style={{ flex: "1 1 440px", minWidth: 300, maxWidth: "min(720px, calc(100vh - 222px))", display: "flex", flexDirection: "column", gap: 8 }}>
          <PlayerCard c={topColor} />
          {isCz && <PocketBar c={topColor} />}

          <InteractiveBoard
            board={board}
            orientation={orientation.current}
            interactive={interactive()}
            humanColor={humanColor.current}
            humanTurn={g.turn === humanColor.current}
            getTargets={getTargets}
            getPremoveTargets={getPremoveTargets}
            onMove={onMove}
            lastMove={last}
            checkSquare={checkSq}
            dropSelected={isCz && g.turn === humanColor.current ? dropSel.current : null}
            dropTargets={dropTargets}
            onDrop={commitDrop}
          >
            {promo.current && (
              <div onClick={() => { promo.current = null; refresh(); }} style={{ position: "absolute", inset: 0, background: "rgba(10,10,13,.6)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(3px)", zIndex: 25, borderRadius: 7 }}>
                <div style={{ background: "#23232c", border: `1px solid ${color.borderStrong}`, borderRadius: 16, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12, alignItems: "center", animation: "ocpop .14s ease", boxShadow: "0 20px 60px rgba(0,0,0,.55)" }}>
                  <div style={{ fontSize: 13, color: color.textDim, fontWeight: 500 }}>Promote to</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {(variant.current === "antichess" ? ["Q", "R", "B", "N", "K"] : ["Q", "R", "B", "N"]).map((t) => (
                      <button key={t} className="ocpromo" onClick={(e) => { e.stopPropagation(); pickPromo(t); }} style={{ width: 56, height: 56, borderRadius: 12, background: "#2c2c36", border: `1px solid ${color.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, color: "#f3f1ec", WebkitTextStroke: "1.2px #4a4a4a", transition: "all .12s" }}>{GLYPH[t]}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {over.current && r && (
              <div style={{ position: "absolute", inset: 0, background: "rgba(11,11,14,.72)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 25, borderRadius: 7, padding: 16 }}>
                <div style={{ background: "#1d1d25", border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: "26px 26px 22px", width: 300, maxWidth: "100%", textAlign: "center", animation: "ocpop .2s ease", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
                  <div style={{ width: 52, height: 52, borderRadius: 14, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 700, background: badgeBg, color: badgeColor }}>{resultBadge}</div>
                  <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-.02em", marginTop: 14 }}>{resultTitle}</div>
                  <div style={{ fontSize: 14, color: color.textDim, marginTop: 3 }}>{resultReason}</div>
                  <div style={{ margin: "16px 0 4px", fontSize: 13, color: color.textMute }}>Casual game · rating unaffected</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 18 }}>
                    <button className="ocbtn" onClick={rematch} style={{ height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 15 }}>Rematch</button>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="ocghost" onClick={newOpponent} style={{ flex: 1, height: 40, borderRadius: 11, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600, fontSize: 13.5 }}>New opponent</button>
                      <Link to="/analysis" className="ocghost" style={{ flex: 1, height: 40, borderRadius: 11, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", justifyContent: "center" }}>Analyze</Link>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {confirmResign.current && (
              <div onClick={cancelResign} style={{ position: "absolute", inset: 0, background: "rgba(11,11,14,.72)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 26, borderRadius: 7, padding: 16 }}>
                <div onClick={(e) => e.stopPropagation()} style={{ background: "#1d1d25", border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: 24, width: 300, maxWidth: "100%", textAlign: "center", animation: "ocpop .16s ease", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
                  <div style={{ width: 50, height: 50, borderRadius: 14, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, background: "rgba(200,90,80,.16)", color: "#d98b80" }}>⚑</div>
                  <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-.01em", marginTop: 13 }}>Resign this game?</div>
                  <div style={{ fontSize: 13.5, color: color.textDim, marginTop: 4 }}>You'll forfeit the game. This is a casual game — your rating is unaffected.</div>
                  <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
                    <button className="ocghost" onClick={cancelResign} style={{ flex: 1, height: 42, borderRadius: 11, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600, fontSize: 14 }}>Keep playing</button>
                    <button className="ocbtn" onClick={doResign} style={{ flex: 1, height: 42, borderRadius: 11, background: "linear-gradient(140deg,#d98b80,#c8675c)", color: "#231012", fontWeight: 700, fontSize: 14 }}>Resign</button>
                  </div>
                </div>
              </div>
            )}
          </InteractiveBoard>

          {isCz && <PocketBar c={bottomColor} />}
          <PlayerCard c={bottomColor} />
        </section>

        {/* SIDEBAR */}
        <aside style={{ flex: "0 1 348px", minWidth: 300, width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: `1px solid ${color.borderSoft}` }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: "rgba(183,148,246,.14)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, color: color.accent }}>⚡</div>
              <div style={{ flex: 1, lineHeight: 1.15 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>Blitz</div>
                <div style={{ fontSize: 12, color: color.textMute }}>5+3 · Casual · {variantLabel.current || "Standard"}</div>
              </div>
            </div>

            <div ref={movesEl} style={{ height: 188, overflowY: "auto", padding: "6px 8px" }}>
              {hist.length === 0 ? (
                <div style={{ padding: "22px 12px", textAlign: "center", color: "#5e5e68", fontSize: 13 }}>Make your move — you're White.</div>
              ) : (
                rows.map((row, ri) => {
                  const cell = (mv: MoveRecord | undefined, ply: number) =>
                    mv ? (
                      <button className="ocmv" onClick={() => gotoPly(ply)} style={{ textAlign: "left", padding: "5px 8px", borderRadius: 6, fontSize: 13.5, fontFamily: font.mono, fontWeight: ply === curPly ? 600 : 500, color: ply === curPly ? color.accentInk : "#d4d4da", background: ply === curPly ? color.accent : "transparent" }}>{mv.san}</button>
                    ) : null;
                  return (
                    <div key={ri} style={{ display: "grid", gridTemplateColumns: "32px 1fr 1fr", alignItems: "stretch", borderRadius: 6 }}>
                      <span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 9, fontSize: 12.5, color: "#5e5e68", fontFamily: font.mono }}>{row.num}</span>
                      {cell(row.w, row.wPly)}
                      {row.b && cell(row.b, row.bPly)}
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: "flex", gap: 4, padding: 8, borderTop: `1px solid ${color.borderSoft}` }}>
              <button className="occtl" onClick={navFirst} style={ctl}>≪</button>
              <button className="occtl" onClick={navPrev} style={ctl}>‹</button>
              <button className="occtl" onClick={navNext} style={ctl}>›</button>
              <button className="occtl" onClick={navLast} style={ctl}>≫</button>
              <button className="occtl" onClick={flip} title="Flip board" style={ctl}>⇅</button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button className="ocghost" onClick={offerDraw} style={actionBtn(drawOffered.current)}>{drawOffered.current ? "Offered…" : "Draw"}</button>
            <button className="ocghost" onClick={takeback} style={actionBtn(false)}>Takeback</button>
            <button className="ocghost" onClick={resign} style={actionBtn(false)}>Resign</button>
          </div>

          <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "11px 15px", borderBottom: `1px solid ${color.borderSoft}`, fontSize: 12.5, fontWeight: 600, color: color.textDim, letterSpacing: ".02em" }}>Chat</div>
            <div ref={chatEl} style={{ height: 128, overflowY: "auto", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 7 }}>
              {chat.current.map((m, k) => (
                <div key={k} style={{ fontSize: 13, lineHeight: 1.4 }}>
                  {m.system ? (
                    <span style={{ color: "#5e5e68", fontStyle: "italic" }}>{m.text}</span>
                  ) : (
                    <>
                      <span style={{ fontWeight: 600, color: m.from === "you" ? color.accent : "#86a25e", fontSize: 13 }}>{m.from === "you" ? (userRef.current?.username || "You") : botName.current}</span>
                      <span style={{ color: "#c3c3cb" }}> {m.text}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={sendChat} style={{ display: "flex", borderTop: `1px solid ${color.borderSoft}` }}>
              <input ref={chatField} placeholder="Say something…" maxLength={120} style={{ flex: 1, background: "transparent", border: "none", outline: "none", padding: "11px 14px", fontSize: 13, color: color.text }} />
            </form>
          </div>
        </aside>
      </div>
    </main>
  );
}
