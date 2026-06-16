// Synchronous evaluator for the Analysis board — ported from Analysis.dc.html.
// Depth-2 negamax with material + piece-square tables. Runs inline (cheap) so the
// eval bar / PV / best-move arrow update instantly on every move and navigation.
// (The async ai.worker is for opponent play; this is for instant UI feedback.)
import { ChessGame } from "./chess.js";
import type { Move } from "./chess";

const MAT: Record<string, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

// prettier-ignore
const PST: Record<string, number[]> = {
  P: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  N: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  B: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  R: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  Q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  K: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};

function staticEval(g: any): number {
  let s = 0;
  const b = g.board;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const t = p.toUpperCase();
    const white = p === t;
    const pst = PST[t];
    if (white) s += MAT[t] + pst[i];
    else { const m = (7 - ((i / 8) | 0)) * 8 + (i % 8); s -= MAT[t] + pst[m]; }
  }
  return s;
}

function negamax(g: any, depth: number, alpha: number, beta: number): number {
  const legal = g.legalMoves();
  if (legal.length === 0) return g.inCheck() ? -120000 - depth : 0;
  if (depth === 0) return (g.turn === "w" ? 1 : -1) * staticEval(g);
  legal.sort((a: Move, b: Move) => (b.captured ? MAT[b.captured.toUpperCase()] : 0) - (a.captured ? MAT[a.captured.toUpperCase()] : 0));
  let best = -Infinity;
  for (const m of legal) {
    const snap = g._snap();
    g._applyRaw(m);
    const sc = -negamax(g, depth - 1, -beta, -alpha);
    g._restore(snap);
    if (sc > best) best = sc;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export interface EvalResult { move: Move | null; score: number; mate: boolean }

/** Best move with white-POV score (centipawns). */
export function bestMove(g: any, depth: number): EvalResult {
  const legal = g.legalMoves();
  if (legal.length === 0) return { move: null, score: g.inCheck() ? (g.turn === "w" ? -120000 : 120000) : 0, mate: g.inCheck() };
  legal.sort((a: Move, b: Move) => (b.captured ? MAT[b.captured.toUpperCase()] : 0) - (a.captured ? MAT[a.captured.toUpperCase()] : 0));
  let best: Move | null = null, bestScore = -Infinity, alpha = -Infinity;
  for (const m of legal) {
    const snap = g._snap();
    g._applyRaw(m);
    const sc = -negamax(g, depth - 1, -Infinity, -alpha);
    g._restore(snap);
    if (sc > bestScore) { bestScore = sc; best = m; }
    if (bestScore > alpha) alpha = bestScore;
  }
  const white = (g.turn === "w" ? 1 : -1) * bestScore;
  return { move: best, score: white, mate: Math.abs(bestScore) > 100000 };
}

export function evalWhite(g: any): EvalResult {
  return bestMove(g, 2);
}

/** Principal variation as SAN strings, up to n plies. */
export function pv(g: any, n: number): string[] {
  const tmp = new ChessGame(g.fen());
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const legal = tmp.legalMoves();
    const r = bestMove(tmp, 2);
    if (!r.move) break;
    const m = legal.find((x: Move) => x.from === r.move!.from && x.to === r.move!.to && (x.promotion || null) === (r.move!.promotion || null));
    if (!m) break;
    out.push(tmp.sanFor(m, legal));
    tmp.move(m.from, m.to, m.promotion ? m.promotion.toUpperCase() : null);
  }
  return out;
}
