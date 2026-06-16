/// <reference lib="webworker" />
// OpenChess AI worker — negamax + alpha-beta search over the ported ChessGame.
// Runs off the main thread so the UI stays responsive. This is a real (offline)
// engine; a Stockfish-WASM backend can be slotted in behind the same message
// protocol later without touching callers (see ai.ts).

import { ChessGame } from "./chess.js";

const VAL: Record<string, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

// piece-square table (white POV, from a8=0 … h1=63), light positional nudge
// prettier-ignore
const PST = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10,-10,-10, 10, 10,  5,
   5, -5,-10,  0,  0,-10, -5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5,  5, 10, 25, 25, 10,  5,  5,
  10, 10, 20, 30, 30, 20, 10, 10,
  50, 50, 50, 50, 50, 50, 50, 50,
   0,  0,  0,  0,  0,  0,  0,  0,
];

function evaluate(g: any): number {
  // score from White's perspective, in centipawns
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = g.board[i];
    if (!p) continue;
    const white = p >= "A" && p <= "Z";
    const t = p.toUpperCase();
    const base = VAL[t] || 0;
    const pst = t === "P" ? PST[white ? i : 63 - i] : 0;
    s += (white ? 1 : -1) * (base + pst);
  }
  return s;
}

function negamax(g: any, depth: number, alpha: number, beta: number, sign: number): number {
  if (depth === 0) return sign * evaluate(g);
  const moves = g.legalMoves();
  if (moves.length === 0) {
    if (g.inCheck()) return -100000 + (10 - depth); // prefer faster mates
    return 0; // stalemate
  }
  // captures first for better pruning
  moves.sort((a: any, b: any) => (b.captured ? VAL[b.captured.toUpperCase()] || 0 : 0) - (a.captured ? VAL[a.captured.toUpperCase()] || 0 : 0));
  let best = -Infinity;
  for (const m of moves) {
    const snap = g._snap();
    g._applyRaw(m);
    const score = -negamax(g, depth - 1, -beta, -alpha, -sign);
    g._restore(snap);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// level 1..8 → search depth + randomness (weaker levels play looser)
function depthForLevel(level: number): number {
  if (level <= 1) return 1;
  if (level <= 3) return 2;
  if (level <= 5) return 3;
  if (level <= 7) return 4;
  return 5;
}

function bestMove(fen: string, level: number): any {
  const g = new ChessGame(fen);
  const moves = g.legalMoves();
  if (moves.length === 0) return null;
  const depth = depthForLevel(level);
  const sign = g.turn === "w" ? 1 : -1;

  // weak levels: blend in randomness so low difficulty feels human-beatable
  const noise = level <= 2 ? 0.55 : level <= 4 ? 0.18 : 0;
  if (noise && Math.random() < noise) {
    return moves[(Math.random() * moves.length) | 0];
  }

  let best = null,
    bestScore = -Infinity;
  for (const m of moves) {
    const snap = g._snap();
    g._applyRaw(m);
    const score = -negamax(g, depth - 1, -Infinity, Infinity, -sign);
    g._restore(snap);
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

self.onmessage = (e: MessageEvent) => {
  const { id, type, fen, level } = e.data || {};
  try {
    if (type === "bestmove") {
      const m = bestMove(fen, level || 5);
      (self as any).postMessage({ id, ok: true, move: m });
    } else if (type === "evaluate") {
      const g = new ChessGame(fen);
      (self as any).postMessage({ id, ok: true, cp: evaluate(g) });
    }
  } catch (err: any) {
    (self as any).postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
