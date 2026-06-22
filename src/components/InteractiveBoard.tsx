// Shared interactive board — drag-and-drop + click-to-move + premoves, ported
// from the Game.dc.html board (_squares + pointer handlers). Used by Game,
// Puzzles, and Analysis. Promotion is reported to the parent via onMove; the
// page decides how to resolve it (auto-queen or a chooser modal).
//
// Mutable interaction state is held in refs (mirroring the prototype's DCLogic
// instance fields) with a force-render tick, which keeps the document-level
// pointer handlers free of stale closures.
import { CSSProperties, ReactNode, useEffect, useReducer, useRef } from "react";
import { colorOf } from "../engine/chess";

const GLYPH: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞", P: "♟" };
const FILES = "abcdefgh";
const LIGHT = "#eeeed2";
const DARK = "#769656";

interface DragState { sq: number; glyph: string; white: boolean; x: number; y: number; size: number }

export interface InteractiveBoardProps {
  board: (string | null)[];
  orientation: "white" | "black";
  interactive: boolean;
  /** color the local human may pick up; null = spectator/none */
  humanColor: "w" | "b" | null;
  /** is it currently the human's move? (false enables premove capture) */
  humanTurn: boolean;
  /** legal destination squares for a grabbed square */
  getTargets: (sq: number) => number[];
  /** optimistic premove destinations (movement ignoring turn) */
  getPremoveTargets?: (sq: number) => number[];
  onMove: (from: number, to: number) => void;
  lastMove?: { from: number; to: number } | null;
  checkSquare?: number;
  /** extra highlights (e.g. puzzle hint / wrong move) — engine square index or -1 */
  hintSquare?: number;
  wrongSquare?: number;
  coords?: boolean;
  /** crazyhouse: the pocket piece type currently armed for dropping (e.g. "N"), or null */
  dropSelected?: string | null;
  /** crazyhouse: squares a drop is allowed on (empty squares; pawns off the back ranks) */
  dropTargets?: number[];
  /** crazyhouse: fired when the user clicks a drop target with a piece armed */
  onDrop?: (type: string, to: number) => void;
  /** overlays rendered inside the board's relative container (promotion, result) */
  children?: ReactNode;
}

function pieceStyle(piece: string, sizeUnit: string): CSSProperties {
  const white = piece === piece.toUpperCase();
  return {
    fontSize: sizeUnit,
    lineHeight: 1,
    pointerEvents: "none",
    userSelect: "none",
    fontFamily: '"Arial Unicode MS","Segoe UI Symbol","Noto Sans Symbols2","Apple Symbols",sans-serif',
    color: white ? "#f6f4ee" : "#2b2b31",
    WebkitTextStroke: white ? "1.3px #46474a" : "1.1px #08080a",
    textShadow: "0 2px 3px rgba(0,0,0,.30)",
  };
}

export default function InteractiveBoard(props: InteractiveBoardProps) {
  const { board, orientation, interactive, humanColor, humanTurn, getTargets, getPremoveTargets, onMove, lastMove = null, checkSquare = -1, hintSquare = -1, wrongSquare = -1, coords = true, dropSelected = null, dropTargets = [], onDrop } = props;

  const [, force] = useReducer((n) => n + 1, 0);
  const sel = useRef<number | null>(null);
  const targets = useRef<number[]>([]);
  const drag = useRef<DragState | null>(null);
  const moved = useRef(false);
  const raf = useRef<number | null>(null);
  const premoveSel = useRef<number | null>(null);
  const premoveTargets = useRef<number[]>([]);
  const premove = useRef<{ from: number; to: number } | null>(null);
  const gridEl = useRef<HTMLDivElement | null>(null);

  // latest props for the document-level handlers
  const live = useRef(props);
  live.current = props;

  const movable = (sq: number) => {
    const p = board[sq];
    return !!p && humanColor != null && colorOf(p) === humanColor;
  };

  function handleDown(e: React.PointerEvent, sq: number) {
    if (!interactive) return;
    e.preventDefault();
    // crazyhouse: a pocket piece is armed → clicking a legal empty square drops it
    if (dropSelected && humanTurn && dropTargets.includes(sq)) {
      sel.current = null; targets.current = [];
      onDrop && onDrop(dropSelected, sq);
      return;
    }
    if (!humanTurn) {
      // premove capture
      if (premoveSel.current != null && premoveTargets.current.includes(sq)) {
        premove.current = { from: premoveSel.current, to: sq };
        premoveSel.current = null;
        premoveTargets.current = [];
      } else if (movable(sq)) {
        premoveSel.current = sq;
        premoveTargets.current = getPremoveTargets ? getPremoveTargets(sq) : [];
        premove.current = null;
      } else {
        premoveSel.current = null;
        premoveTargets.current = [];
        premove.current = null;
      }
      force();
      return;
    }
    if (sel.current != null && targets.current.includes(sq)) {
      doMove(sel.current, sq);
      return;
    }
    const pc = board[sq];
    if (pc && movable(sq)) {
      sel.current = sq;
      targets.current = getTargets(sq);
      const size = gridEl.current ? gridEl.current.clientWidth / 8 : 64;
      drag.current = { sq, glyph: GLYPH[pc.toUpperCase()], white: colorOf(pc) === "w", x: e.clientX, y: e.clientY, size };
      moved.current = false;
    } else {
      sel.current = null;
      targets.current = [];
    }
    force();
  }

  function doMove(from: number, to: number) {
    sel.current = null;
    targets.current = [];
    drag.current = null;
    onMove(from, to);
  }

  // document-level drag handlers (registered once)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!drag.current) return;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
      moved.current = true;
      if (raf.current) return;
      raf.current = requestAnimationFrame(() => { raf.current = null; force(); });
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!drag.current) return;
      const d = drag.current;
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const cell = el && el.closest ? el.closest("[data-sq]") : null;
      const to = cell ? +cell.getAttribute("data-sq")! : null;
      drag.current = null;
      if (to != null && to !== d.sq && targets.current.includes(to)) { doMove(d.sq, to); return; }
      if (moved.current) { sel.current = null; targets.current = []; }
      force();
    };
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  // fire a pending premove when it becomes the human's turn
  useEffect(() => {
    if (humanTurn && premove.current) {
      const p = premove.current;
      premove.current = null;
      premoveSel.current = null;
      premoveTargets.current = [];
      onMove(p.from, p.to);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [humanTurn]);

  // build cells
  const cells = [];
  for (let i = 0; i < 64; i++) {
    const dRow = (i / 8) | 0;
    const dCol = i % 8;
    const aFile = orientation === "white" ? dCol : 7 - dCol;
    const aRank = orientation === "white" ? dRow : 7 - dRow;
    const sq = aRank * 8 + aFile;
    const isLight = (aRank + aFile) % 2 === 0;
    const piece = board[sq];
    const hidden = drag.current && drag.current.sq === sq;
    const isSel = sel.current === sq || premoveSel.current === sq;
    const isPre = premove.current && (premove.current.from === sq || premove.current.to === sq);
    const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
    const isCheck = checkSquare === sq;
    const isTarget = targets.current.includes(sq) || premoveTargets.current.includes(sq) || (!!dropSelected && dropTargets.includes(sq));

    const isWrong = wrongSquare === sq;
    const isHint = hintSquare === sq;
    const baseCol = isLight ? LIGHT : DARK;
    const layers: string[] = [];
    if (isCheck) layers.push("radial-gradient(circle at center, rgba(232,72,72,.95) 0%, rgba(232,72,72,.5) 30%, rgba(232,72,72,0) 72%)");
    const hl = isWrong ? "rgba(224,114,106,.62)" : isSel ? "rgba(150,121,232,.6)" : isPre ? "rgba(214,116,92,.55)" : isHint ? "rgba(132,189,116,.5)" : isLast ? "rgba(186,160,246,.38)" : null;
    if (hl) layers.push(`linear-gradient(${hl},${hl})`);
    const bg = (layers.length ? layers.join(", ") + ", " : "") + baseCol;

    const hasEnemy = piece && !hidden;
    const dotStyle: CSSProperties | null = isTarget
      ? hasEnemy
        ? { position: "absolute", width: "88%", height: "88%", borderRadius: "50%", border: "4.5px solid rgba(20,28,16,.22)", boxSizing: "border-box", pointerEvents: "none" }
        : { position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: "30%", height: "30%", borderRadius: "50%", background: "rgba(20,28,16,.24)", pointerEvents: "none" }
      : null;

    const coordCol = isLight ? "#7a945a" : "#e7ecd0";
    cells.push(
      <div
        key={i}
        data-sq={sq}
        onPointerDown={(e) => handleDown(e, sq)}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: bg,
          cursor: interactive && (movable(sq) || targets.current.includes(sq)) ? "pointer" : "default",
        }}
      >
        {piece && !hidden && <span style={pieceStyle(piece, "10.5cqi")}>{GLYPH[piece.toUpperCase()]}</span>}
        {dotStyle && <span style={dotStyle} />}
        {coords && dRow === 7 && <span style={{ position: "absolute", right: 3, bottom: 1, fontSize: "2.6cqi", fontWeight: 700, color: coordCol, fontFamily: '"Geist Mono",monospace', pointerEvents: "none" }}>{FILES[aFile]}</span>}
        {coords && dCol === 0 && <span style={{ position: "absolute", left: 3, top: 1, fontSize: "2.6cqi", fontWeight: 700, color: coordCol, fontFamily: '"Geist Mono",monospace', pointerEvents: "none" }}>{8 - aRank}</span>}
      </div>
    );
  }

  const d = drag.current;
  return (
    <div style={{ position: "relative", width: "100%" }}>
      <div
        ref={gridEl}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(8,1fr)",
          gridTemplateRows: "repeat(8,1fr)",
          width: "100%",
          aspectRatio: "1",
          containerType: "inline-size",
          borderRadius: 7,
          overflow: "hidden",
          userSelect: "none",
          touchAction: "none",
          boxShadow: "0 14px 44px rgba(0,0,0,.5),0 0 0 1px rgba(0,0,0,.4)",
        }}
      >
        {cells}
      </div>
      {d && (
        <span
          style={{
            position: "fixed",
            left: d.x,
            top: d.y,
            transform: "translate(-50%,-50%)",
            fontSize: d.size * 0.84,
            zIndex: 60,
            pointerEvents: "none",
            fontFamily: '"Arial Unicode MS","Segoe UI Symbol","Noto Sans Symbols2","Apple Symbols",sans-serif',
            color: d.white ? "#f6f4ee" : "#2b2b31",
            WebkitTextStroke: d.white ? "1.3px #46474a" : "1.1px #08080a",
            textShadow: "0 8px 16px rgba(0,0,0,.5)",
            cursor: "grabbing",
          }}
        >
          {d.glyph}
        </span>
      )}
      {props.children as any}
    </div>
  );
}
