// Verify each imported Lichess puzzle by replaying its full UCI line through the
// bundled engine. Only puzzles whose every move is legal are kept — guarantees we
// never ship a broken/unsolvable puzzle. Reads puzzles.tsv, writes puzzles.verified.tsv.
import { readFileSync, writeFileSync } from "node:fs";
import { ChessGame } from "../../src/engine/chess.js";

const uciToIdx = (s) => (8 - Number(s[1])) * 8 + (s.charCodeAt(0) - 97);

const rows = readFileSync(new URL("./puzzles.tsv", import.meta.url), "utf8").split("\n").filter(Boolean);
const ok = [];
let bad = 0;
for (const line of rows) {
  const [id, fen, moves, rating, themes, pop] = line.split("\t");
  try {
    const g = new ChessGame(fen);
    let legal = true;
    for (const uci of moves.trim().split(/\s+/)) {
      const from = uciToIdx(uci.slice(0, 2));
      const to = uciToIdx(uci.slice(2, 4));
      const promo = uci.length > 4 ? uci[4] : null;
      const rec = g.move(from, to, promo);
      if (!rec) { legal = false; break; }
    }
    if (legal && moves.trim()) ok.push([id, fen, moves, rating, themes, pop].join("\t"));
    else bad++;
  } catch { bad++; }
}
writeFileSync(new URL("./puzzles.verified.tsv", import.meta.url), ok.join("\n") + "\n");
console.log(`verified ${ok.length} / ${rows.length} (rejected ${bad})`);
