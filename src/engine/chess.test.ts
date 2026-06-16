import { describe, it, expect } from "vitest";
import { ChessGame } from "./chess.js";

// perft — counts leaf nodes; validates move generation against known values.
function perft(g: any, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of g.legalMoves()) {
    const s = g._snap();
    g._applyRaw(m);
    n += perft(g, depth - 1);
    g._restore(s);
  }
  return n;
}

describe("chess engine", () => {
  it("perft from the start position", () => {
    const g = new ChessGame();
    expect(perft(g, 1)).toBe(20);
    expect(perft(g, 2)).toBe(400);
    expect(perft(g, 3)).toBe(8902);
    expect(perft(g, 4)).toBe(197281);
  });

  it("detects scholar's mate", () => {
    const g = new ChessGame();
    for (const [from, to] of [["e2", "e4"], ["e7", "e5"], ["f1", "c4"], ["b8", "c6"], ["d1", "h5"], ["g8", "f6"], ["h5", "f7"]]) {
      const sq = (s: string) => "abcdefgh".indexOf(s[0]) + (8 - +s[1]) * 8;
      g.move(sq(from), sq(to));
    }
    expect(g.isCheckmate()).toBe(true);
  });

  it("round-trips FEN", () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 3";
    const g = new ChessGame(fen);
    expect(g.fen()).toBe(fen);
  });
});
