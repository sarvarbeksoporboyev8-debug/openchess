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

  it("insufficient material is square-colour aware (does not auto-draw forced wins)", () => {
    // K vs K — draw
    expect(new ChessGame("8/8/8/3k4/8/8/8/K7 w - - 0 1").isInsufficient()).toBe(true);
    // K+B vs K — draw
    expect(new ChessGame("8/8/8/3k4/8/8/8/KB6 w - - 0 1").isInsufficient()).toBe(true);
    // K + two SAME-colour bishops (c1,e1 both dark) vs K — draw
    expect(new ChessGame("8/8/8/3k4/8/8/8/K1B1B3 w - - 0 1").isInsufficient()).toBe(true);
    // K + two OPPOSITE-colour bishops (b1 light, c1 dark) vs K — a FORCED WIN, must NOT be a draw
    expect(new ChessGame("8/8/8/3k4/8/8/8/KBB5 w - - 0 1").isInsufficient()).toBe(false);
    // KB vs KB on opposite colours — not insufficient
    expect(new ChessGame("8/8/8/2bk4/8/8/8/KB6 w - - 0 1").isInsufficient()).toBe(false);
  });

  it("promotion defaults to queen when the piece is omitted", () => {
    const g = new ChessGame("8/P7/8/8/8/8/8/k1K5 w - - 0 1");
    const sq = (s: string) => "abcdefgh".indexOf(s[0]) + (8 - +s[1]) * 8;
    const rec = g.move(sq("a7"), sq("a8")); // no promotion arg
    expect(rec).not.toBe(null);
    expect(rec!.san).toContain("Q");
  });
});
