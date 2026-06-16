// Shared chessboard widget — ported from MiniBoard.dc.html.
// Presentational by default; pass interaction props (selected/targets/onSquareClick)
// to make it playable. Square indices are engine indices (0..63, rank0 = 8th rank).
import { CSSProperties } from "react";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
const FILES = "abcdefgh";

export function algToIndex(s?: string | null): number {
  if (!s || s.length < 2) return -1;
  const f = FILES.indexOf(s[0]);
  const r = 8 - +s[1];
  return f < 0 || r < 0 || r > 7 ? -1 : r * 8 + f;
}

function placementOf(fen: string): (string | null)[] {
  const placement = fen.split(/\s+/)[0];
  const board: (string | null)[] = new Array(64).fill(null);
  const rows = placement.split("/");
  for (let r = 0; r < 8 && r < rows.length; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") f += +ch;
      else { if (f < 8) board[r * 8 + f] = ch; f++; }
    }
  }
  return board;
}

function pieceStyle(piece: string): CSSProperties {
  const white = piece === piece.toUpperCase();
  return {
    fontSize: "10.6cqi",
    lineHeight: 1,
    pointerEvents: "none",
    userSelect: "none",
    fontFamily: '"Arial Unicode MS","Segoe UI Symbol","Noto Sans Symbols2","Apple Symbols",sans-serif',
    color: white ? "#f6f4ee" : "#2b2b31",
    WebkitTextStroke: white ? "1.1px #46474a" : "0.9px #08080a",
    textShadow: "0 1px 2px rgba(0,0,0,.26)",
  };
}

export interface BoardProps {
  fen: string;
  flip?: boolean;
  /** last move highlight, algebraic ("e2") or engine index */
  lastFrom?: string | number | null;
  lastTo?: string | number | null;
  coords?: boolean;
  /** interaction (optional) — engine square indices */
  selected?: number | null;
  targets?: number[];
  checkSquare?: number | null;
  onSquareClick?: (sq: number) => void;
  light?: string;
  dark?: string;
}

export default function Board({
  fen,
  flip = false,
  lastFrom = null,
  lastTo = null,
  coords = false,
  selected = null,
  targets = [],
  checkSquare = null,
  onSquareClick,
  light = "#eeeed2",
  dark = "#769656",
}: BoardProps) {
  const board = placementOf(fen);
  const lf = typeof lastFrom === "number" ? lastFrom : algToIndex(lastFrom);
  const lt = typeof lastTo === "number" ? lastTo : algToIndex(lastTo);
  const coordLight = "#7a945a";
  const coordDark = "#e7ecd0";
  const targetSet = new Set(targets);

  const cells = [];
  for (let i = 0; i < 64; i++) {
    const dRow = (i / 8) | 0;
    const dCol = i % 8;
    const aFile = flip ? 7 - dCol : dCol;
    const aRank = flip ? 7 - dRow : dRow;
    const sq = aRank * 8 + aFile;
    const isLight = (aRank + aFile) % 2 === 0;
    const piece = board[sq];
    const hl = sq === lf || sq === lt;
    const base = isLight ? light : dark;
    let bg = hl ? `linear-gradient(rgba(186,160,246,.42),rgba(186,160,246,.42)), ${base}` : base;
    if (sq === selected) bg = `linear-gradient(rgba(186,160,246,.55),rgba(186,160,246,.55)), ${base}`;
    if (sq === checkSquare) bg = `radial-gradient(circle, rgba(232,116,110,.85), rgba(232,116,110,.25) 70%), ${base}`;
    const coordCol = isLight ? coordLight : coordDark;
    const isTarget = targetSet.has(sq);

    cells.push(
      <div
        key={i}
        onClick={onSquareClick ? () => onSquareClick(sq) : undefined}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: bg,
          cursor: onSquareClick ? "pointer" : "default",
        }}
      >
        {piece && <span style={pieceStyle(piece)}>{GLYPH[piece.toUpperCase()]}</span>}
        {isTarget && (
          <span
            style={{
              position: "absolute",
              width: piece ? "82%" : "30%",
              height: piece ? "82%" : "30%",
              borderRadius: "50%",
              background: piece ? "transparent" : "rgba(20,20,24,.32)",
              border: piece ? "4px solid rgba(20,20,24,.32)" : "none",
              boxSizing: "border-box",
              pointerEvents: "none",
            }}
          />
        )}
        {coords && dRow === 7 && (
          <span style={{ position: "absolute", right: 2, bottom: 0, fontSize: "2.4cqi", fontWeight: 700, color: coordCol, fontFamily: '"Geist Mono",monospace' }}>
            {FILES[aFile]}
          </span>
        )}
        {coords && dCol === 0 && (
          <span style={{ position: "absolute", left: 2, top: 0, fontSize: "2.4cqi", fontWeight: 700, color: coordCol, fontFamily: '"Geist Mono",monospace' }}>
            {8 - aRank}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(8,1fr)",
        gridTemplateRows: "repeat(8,1fr)",
        width: "100%",
        aspectRatio: "1",
        containerType: "inline-size",
        borderRadius: 5,
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      {cells}
    </div>
  );
}
