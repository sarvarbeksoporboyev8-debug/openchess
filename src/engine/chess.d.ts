// Type declarations for the verbatim-ported chess.js engine.

export type Color = "w" | "b";
export type Square = number; // 0..63, index = rank*8 + file (rank 0 = 8th rank)

export interface Move {
  from: Square;
  to: Square;
  piece: string;
  captured: string | null;
  promotion?: string;
  double?: boolean;
  ep?: boolean;
  epCapSq?: Square;
  castle?: "K" | "Q";
  rookFrom?: Square;
  rookTo?: Square;
}

export interface MoveRecord {
  san: string;
  fen: string;
  color: Color;
  moveNumber: number;
  from: Square;
  to: Square;
  promotion: string | null;
  capture: boolean;
}

export class ChessGame {
  constructor(fen?: string);
  startFen: string;
  board: (string | null)[];
  turn: Color;
  castling: string;
  ep: string | null;
  halfmove: number;
  fullmove: number;
  history: MoveRecord[];
  positionCounts: Record<string, number>;

  load(fen: string): void;
  placement(): string;
  // low-level make/unmake — used by search (ai.worker) and perft tests
  _snap(): unknown;
  _restore(snap: unknown): void;
  _applyRaw(m: Move): void;
  fen(): string;
  posKey(): string;
  findKing(c: Color): Square;
  isAttacked(sq: Square, by: Color): boolean;
  pseudoLegal(color: Color): Move[];
  legalMoves(): Move[];
  legalMovesFrom(sq: Square): Move[];
  sanFor(m: Move, legal: Move[]): string;
  move(from: Square, to: Square, promotion?: string | null): MoveRecord | null;
  inCheck(): boolean;
  isCheckmate(): boolean;
  isStalemate(): boolean;
  isThreefold(): boolean;
  isFiftyMove(): boolean;
  isInsufficient(): boolean;
  isDraw(): boolean;
  randomMove(): Move | null;
  capturedBy(color: Color): string[];
  materialDiff(): number;
}

export const FILES: string;
export const START_FEN: string;
export function sqName(r: number, f: number): string;
export function colorOf(p: string): Color;
export function typeOf(p: string): string;
export function randomChess960Fen(): string;

declare const _default: {
  ChessGame: typeof ChessGame;
  sqName: typeof sqName;
  FILES: typeof FILES;
  START_FEN: typeof START_FEN;
  colorOf: typeof colorOf;
  typeOf: typeof typeOf;
  randomChess960Fen: typeof randomChess960Fen;
};
export default _default;
