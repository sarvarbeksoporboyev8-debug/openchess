/* OpenChess engine — complete legal-move chess logic.
   Board: flat array[64], index = rank*8 + file, rank 0 = 8th rank (top), file 0 = 'a'.
   Pieces: uppercase = white (KQRBNP), lowercase = black. null = empty.

   Ported verbatim from the prototype's chess-engine.js — the logic is unchanged;
   only the IIFE/`window.OpenChessEngine` wrapper was replaced with ES module exports. */
"use strict";

const FILES = "abcdefgh";
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const sqName = (r, f) => FILES[f] + (8 - r);
const isWhite = (p) => p >= "A" && p <= "Z";
const colorOf = (p) => (isWhite(p) ? "w" : "b");
const typeOf = (p) => p.toUpperCase();

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const KING = [...BISHOP, ...ROOK];

class ChessGame {
  constructor(fen) {
    this.startFen = fen || START_FEN;
    this.load(this.startFen);
    this.history = [];
    this.positionCounts = {};
    this._count();
  }
  load(fen) {
    const parts = fen.trim().split(/\s+/);
    this.board = new Array(64).fill(null);
    const rows = parts[0].split("/");
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (ch >= "1" && ch <= "8") f += +ch;
        else { this.board[r * 8 + f] = ch; f++; }
      }
    }
    this.turn = parts[1] === "b" ? "b" : "w";
    this.castling = parts[2] || "-";
    this.ep = parts[3] && parts[3] !== "-" ? parts[3] : null;
    this.halfmove = +(parts[4] || 0);
    this.fullmove = +(parts[5] || 1);
  }
  placement() {
    let s = "";
    for (let r = 0; r < 8; r++) {
      let e = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 8 + f];
        if (!p) e++;
        else { if (e) { s += e; e = 0; } s += p; }
      }
      if (e) s += e;
      if (r < 7) s += "/";
    }
    return s;
  }
  fen() {
    return [this.placement(), this.turn, this.castling, this.ep || "-", this.halfmove, this.fullmove].join(" ");
  }
  posKey() { return this.placement() + " " + this.turn + " " + this.castling + " " + (this.ep || "-"); }
  _count() { const k = this.posKey(); this.positionCounts[k] = (this.positionCounts[k] || 0) + 1; }
  findKing(c) { const k = c === "w" ? "K" : "k"; for (let i = 0; i < 64; i++) if (this.board[i] === k) return i; return -1; }
  _at(r, f, p) { if (r < 0 || r > 7 || f < 0 || f > 7) return false; return this.board[r * 8 + f] === p; }
  _ray(r, f, dr, df, set) {
    let rr = r + dr, ff = f + df;
    while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
      const p = this.board[rr * 8 + ff];
      if (p) return set.includes(p);
      rr += dr; ff += df;
    }
    return false;
  }
  isAttacked(sq, by) {
    const r = (sq / 8) | 0, f = sq % 8;
    if (by === "w") { if (this._at(r + 1, f - 1, "P") || this._at(r + 1, f + 1, "P")) return true; }
    else { if (this._at(r - 1, f - 1, "p") || this._at(r - 1, f + 1, "p")) return true; }
    for (const [dr, df] of KNIGHT) if (this._at(r + dr, f + df, by === "w" ? "N" : "n")) return true;
    for (const [dr, df] of KING) if (this._at(r + dr, f + df, by === "w" ? "K" : "k")) return true;
    for (const [dr, df] of BISHOP) if (this._ray(r, f, dr, df, by === "w" ? ["B", "Q"] : ["b", "q"])) return true;
    for (const [dr, df] of ROOK) if (this._ray(r, f, dr, df, by === "w" ? ["R", "Q"] : ["r", "q"])) return true;
    return false;
  }
  _snap() { return { board: this.board.slice(), turn: this.turn, castling: this.castling, ep: this.ep, halfmove: this.halfmove, fullmove: this.fullmove }; }
  _restore(s) { this.board = s.board; this.turn = s.turn; this.castling = s.castling; this.ep = s.ep; this.halfmove = s.halfmove; this.fullmove = s.fullmove; }
  pseudoLegal(color) {
    const moves = [];
    for (let i = 0; i < 64; i++) {
      const p = this.board[i];
      if (!p || colorOf(p) !== color) continue;
      this._gen(i, p, color, moves);
    }
    return moves;
  }
  _gen(i, p, color, moves) {
    const r = (i / 8) | 0, f = i % 8, t = typeOf(p);
    const add = (tr, tf) => {
      if (tr < 0 || tr > 7 || tf < 0 || tf > 7) return false;
      const tsq = tr * 8 + tf, tp = this.board[tsq];
      if (tp && colorOf(tp) === color) return false;
      moves.push({ from: i, to: tsq, piece: p, captured: tp || null });
      return !tp;
    };
    if (t === "P") {
      const dir = color === "w" ? -1 : 1;
      const start = color === "w" ? 6 : 1;
      const promo = color === "w" ? 0 : 7;
      const one = r + dir;
      if (one >= 0 && one <= 7 && !this.board[one * 8 + f]) {
        if (one === promo) for (const pr of "qrbn") moves.push({ from: i, to: one * 8 + f, piece: p, captured: null, promotion: color === "w" ? pr.toUpperCase() : pr });
        else {
          moves.push({ from: i, to: one * 8 + f, piece: p, captured: null });
          if (r === start && !this.board[(r + 2 * dir) * 8 + f]) moves.push({ from: i, to: (r + 2 * dir) * 8 + f, piece: p, captured: null, double: true });
        }
      }
      for (const df of [-1, 1]) {
        const cr = r + dir, cf = f + df;
        if (cr < 0 || cr > 7 || cf < 0 || cf > 7) continue;
        const csq = cr * 8 + cf, tp = this.board[csq];
        if (tp && colorOf(tp) !== color) {
          if (cr === promo) for (const pr of "qrbn") moves.push({ from: i, to: csq, piece: p, captured: tp, promotion: color === "w" ? pr.toUpperCase() : pr });
          else moves.push({ from: i, to: csq, piece: p, captured: tp });
        } else if (this.ep && sqName(cr, cf) === this.ep) {
          moves.push({ from: i, to: csq, piece: p, captured: this.board[r * 8 + cf], ep: true, epCapSq: r * 8 + cf });
        }
      }
    } else if (t === "N") {
      for (const [dr, df] of KNIGHT) add(r + dr, f + df);
    } else if (t === "K") {
      for (const [dr, df] of KING) add(r + dr, f + df);
      this._castle(i, color, moves);
    } else {
      const dirs = t === "B" ? BISHOP : t === "R" ? ROOK : KING;
      for (const [dr, df] of dirs) { let rr = r + dr, ff = f + df; while (add(rr, ff)) { rr += dr; ff += df; } }
    }
  }
  _castle(i, color, moves) {
    const opp = color === "w" ? "b" : "w";
    const home = color === "w" ? 7 : 0;
    if (i !== home * 8 + 4) return;
    if (this.isAttacked(i, opp)) return;
    const K = color === "w" ? "K" : "k", Q = color === "w" ? "Q" : "q", R = color === "w" ? "R" : "r";
    if (this.castling.includes(K)) {
      const f5 = home * 8 + 5, g6 = home * 8 + 6;
      if (!this.board[f5] && !this.board[g6] && this.board[home * 8 + 7] === R && !this.isAttacked(f5, opp) && !this.isAttacked(g6, opp))
        moves.push({ from: i, to: g6, piece: this.board[i], captured: null, castle: "K", rookFrom: home * 8 + 7, rookTo: f5 });
    }
    if (this.castling.includes(Q)) {
      const d3 = home * 8 + 3, c2 = home * 8 + 2, b1 = home * 8 + 1;
      if (!this.board[d3] && !this.board[c2] && !this.board[b1] && this.board[home * 8] === R && !this.isAttacked(d3, opp) && !this.isAttacked(c2, opp))
        moves.push({ from: i, to: c2, piece: this.board[i], captured: null, castle: "Q", rookFrom: home * 8, rookTo: d3 });
    }
  }
  legalMoves() {
    const color = this.turn, opp = color === "w" ? "b" : "w", out = [];
    for (const m of this.pseudoLegal(color)) {
      const s = this._snap();
      this._applyRaw(m);
      const k = this.findKing(color);
      if (k === -1 || !this.isAttacked(k, opp)) out.push(m);
      this._restore(s);
    }
    return out;
  }
  legalMovesFrom(sq) { return this.legalMoves().filter((m) => m.from === sq); }
  _applyRaw(m) {
    const color = colorOf(m.piece);
    this.board[m.to] = m.promotion ? m.promotion : m.piece;
    this.board[m.from] = null;
    if (m.ep) this.board[m.epCapSq] = null;
    if (m.castle) { this.board[m.rookTo] = this.board[m.rookFrom]; this.board[m.rookFrom] = null; }
    this.ep = m.double ? sqName(((m.from / 8) | 0) + (color === "w" ? -1 : 1), m.from % 8) : null;
    if (this.castling !== "-") {
      let c = this.castling;
      if (typeOf(m.piece) === "K") c = color === "w" ? c.replace(/[KQ]/g, "") : c.replace(/[kq]/g, "");
      const corner = { 56: "Q", 63: "K", 0: "q", 7: "k" };
      if (corner[m.from]) c = c.replace(corner[m.from], "");
      if (corner[m.to]) c = c.replace(corner[m.to], "");
      this.castling = c === "" ? "-" : c;
    }
    if (typeOf(m.piece) === "P" || m.captured) this.halfmove = 0; else this.halfmove++;
    if (color === "b") this.fullmove++;
    this.turn = color === "w" ? "b" : "w";
  }
  sanFor(m, legal) {
    if (m.castle === "K") return "O-O";
    if (m.castle === "Q") return "O-O-O";
    const t = typeOf(m.piece), to = sqName((m.to / 8) | 0, m.to % 8);
    let san;
    if (t === "P") {
      san = (m.captured || m.ep) ? FILES[m.from % 8] + "x" + to : to;
      if (m.promotion) san += "=" + m.promotion.toUpperCase();
    } else {
      san = t;
      const others = legal.filter((x) => x !== m && typeOf(x.piece) === t && x.to === m.to);
      if (others.length) {
        const sameFile = others.some((x) => x.from % 8 === m.from % 8);
        const sameRank = others.some((x) => ((x.from / 8) | 0) === ((m.from / 8) | 0));
        if (!sameFile) san += FILES[m.from % 8];
        else if (!sameRank) san += String(8 - ((m.from / 8) | 0));
        else san += sqName((m.from / 8) | 0, m.from % 8);
      }
      if (m.captured) san += "x";
      san += to;
    }
    return san;
  }
  move(from, to, promotion) {
    const legal = this.legalMoves();
    // default an omitted promotion piece to queen (universal convention) — never matches an illegal move
    const wantPromo = promotion ? promotion.toUpperCase() : "Q";
    const m = legal.find((x) => x.from === from && x.to === to && (!x.promotion || x.promotion.toUpperCase() === wantPromo));
    if (!m) return null;
    let san = this.sanFor(m, legal);
    const color = this.turn, moveNumber = this.fullmove;
    this._applyRaw(m);
    this._count();
    const next = this.legalMoves(), inCheck = this.inCheck();
    if (inCheck && next.length === 0) san += "#";
    else if (inCheck) san += "+";
    const rec = { san, fen: this.fen(), color, moveNumber, from, to, promotion: m.promotion || null, capture: !!m.captured || !!m.ep };
    this.history.push(rec);
    return rec;
  }
  inCheck() { const k = this.findKing(this.turn); return k !== -1 && this.isAttacked(k, this.turn === "w" ? "b" : "w"); }
  isCheckmate() { return this.inCheck() && this.legalMoves().length === 0; }
  isStalemate() { return !this.inCheck() && this.legalMoves().length === 0; }
  isThreefold() { return (this.positionCounts[this.posKey()] || 0) >= 3; }
  isFiftyMove() { return this.halfmove >= 100; }
  isInsufficient() {
    // collect non-king material with the colour of the square each piece stands on
    const pieces = [];
    for (let i = 0; i < 64; i++) {
      const p = this.board[i];
      if (!p) continue;
      const t = typeOf(p);
      if (t !== "K") pieces.push({ t, sq: (((i >> 3) + (i & 7)) & 1) });
    }
    if (pieces.length === 0) return true; // K vs K
    if (pieces.length === 1 && (pieces[0].t === "B" || pieces[0].t === "N")) return true; // K + lone minor vs K
    // any number of bishops, ALL on the same square colour, and nothing else → no mate possible.
    // Bishops on opposite colours (incl. KB vs KB opposite, or K+2-opp-bishops which is a forced win) are NOT insufficient.
    if (pieces.every((p) => p.t === "B") && pieces.every((p) => p.sq === pieces[0].sq)) return true;
    return false;
  }
  isDraw() { return this.isStalemate() || this.isThreefold() || this.isFiftyMove() || this.isInsufficient(); }
  randomMove() {
    const legal = this.legalMoves();
    if (!legal.length) return null;
    for (const m of legal) { const s = this._snap(); this._applyRaw(m); const mate = this.inCheck() && this.legalMoves().length === 0; this._restore(s); if (mate) return m; }
    const caps = legal.filter((m) => m.captured);
    if (caps.length && Math.random() < 0.62) return caps[(Math.random() * caps.length) | 0];
    return legal[(Math.random() * legal.length) | 0];
  }
  capturedBy(color) {
    const start = { P: 8, N: 2, B: 2, R: 2, Q: 1 };
    const oppWhite = color === "b";
    const counts = {};
    for (const p of this.board) { if (!p) continue; if (isWhite(p) === oppWhite) { const t = typeOf(p); counts[t] = (counts[t] || 0) + 1; } }
    const out = [];
    for (const t of ["Q", "R", "B", "N", "P"]) for (let k = 0; k < (start[t] || 0) - (counts[t] || 0); k++) out.push(t);
    return out;
  }
  materialDiff() {
    const val = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
    let d = 0;
    for (const p of this.board) { if (!p) continue; const t = typeOf(p); if (t === "K") continue; d += (isWhite(p) ? 1 : -1) * val[t]; }
    return d;
  }
}

function randomChess960Fen() {
  const pos = new Array(8).fill(null);
  pos[[0, 2, 4, 6][(Math.random() * 4) | 0]] = "b";
  pos[[1, 3, 5, 7][(Math.random() * 4) | 0]] = "b";
  const empties = () => pos.map((v, i) => (v ? null : i)).filter((v) => v !== null);
  let e = empties(); pos[e[(Math.random() * e.length) | 0]] = "q";
  e = empties(); pos[e[(Math.random() * e.length) | 0]] = "n";
  e = empties(); pos[e[(Math.random() * e.length) | 0]] = "n";
  e = empties(); pos[e[0]] = "r"; pos[e[1]] = "k"; pos[e[2]] = "r";
  const black = pos.join("");
  return black + "/pppppppp/8/8/8/8/PPPPPPPP/" + black.toUpperCase() + " w KQkq - 0 1";
}

export { ChessGame, sqName, FILES, START_FEN, colorOf, typeOf, randomChess960Fen };
export default { ChessGame, sqName, FILES, START_FEN, colorOf, typeOf, randomChess960Fen };
