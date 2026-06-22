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
  constructor(fen, variant) {
    // variant: "standard" | "chess960" | "threecheck" | "kingofthehill" | "racingkings"
    // (chess960 differs only in setup+castling, handled by the generic castling code).
    this.variant = variant || "standard";
    this.startFen = fen || START_FEN;
    this.load(this.startFen);
    this.checks = { w: 0, b: 0 }; // checks delivered BY each side (three-check)
    // crazyhouse: captured pieces held in hand (droppable); `promoted` = board indices
    // currently holding a promoted piece (reverts to a pawn when captured)
    this.pockets = { w: { Q: 0, R: 0, B: 0, N: 0, P: 0 }, b: { Q: 0, R: 0, B: 0, N: 0, P: 0 } };
    this.promoted = new Set();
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
  isAttacked(sq, by, ignoreKing) {
    const r = (sq / 8) | 0, f = sq % 8;
    if (by === "w") { if (this._at(r + 1, f - 1, "P") || this._at(r + 1, f + 1, "P")) return true; }
    else { if (this._at(r - 1, f - 1, "p") || this._at(r - 1, f + 1, "p")) return true; }
    for (const [dr, df] of KNIGHT) if (this._at(r + dr, f + df, by === "w" ? "N" : "n")) return true;
    // in atomic the enemy king gives no check (it can't capture) — callers pass ignoreKing
    if (!ignoreKing) for (const [dr, df] of KING) if (this._at(r + dr, f + df, by === "w" ? "K" : "k")) return true;
    for (const [dr, df] of BISHOP) if (this._ray(r, f, dr, df, by === "w" ? ["B", "Q"] : ["b", "q"])) return true;
    for (const [dr, df] of ROOK) if (this._ray(r, f, dr, df, by === "w" ? ["R", "Q"] : ["r", "q"])) return true;
    return false;
  }
  _snap() {
    const s = { board: this.board.slice(), turn: this.turn, castling: this.castling, ep: this.ep, halfmove: this.halfmove, fullmove: this.fullmove, cw: this.checks.w, cb: this.checks.b };
    if (this.variant === "crazyhouse") { s.pockets = { w: { ...this.pockets.w }, b: { ...this.pockets.b } }; s.promoted = [...this.promoted]; }
    return s;
  }
  _restore(s) {
    this.board = s.board; this.turn = s.turn; this.castling = s.castling; this.ep = s.ep; this.halfmove = s.halfmove; this.fullmove = s.fullmove; this.checks.w = s.cw; this.checks.b = s.cb;
    if (s.pockets) { this.pockets = { w: { ...s.pockets.w }, b: { ...s.pockets.b } }; this.promoted = new Set(s.promoted); }
  }
  pseudoLegal(color) {
    const moves = [];
    for (let i = 0; i < 64; i++) {
      const p = this.board[i];
      if (!p || colorOf(p) !== color) continue;
      this._gen(i, p, color, moves);
    }
    if (this.variant === "crazyhouse") this._genDrops(color, moves);
    return moves;
  }
  // crazyhouse: drop a piece from hand onto any empty square (pawns not on rank 1/8)
  _genDrops(color, moves) {
    const pk = this.pockets[color];
    for (const t of ["Q", "R", "B", "N", "P"]) {
      if (!pk[t]) continue;
      const piece = color === "w" ? t : t.toLowerCase();
      for (let sq = 0; sq < 64; sq++) {
        if (this.board[sq]) continue;
        if (t === "P" && (sq < 8 || sq >= 56)) continue; // no pawn drops on the back ranks
        moves.push({ from: -1, to: sq, piece, drop: t, captured: null });
      }
    }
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
      // antichess allows promoting to a king (it's a normal, non-royal piece there)
      const promoSet = this.variant === "antichess" ? "qrbnk" : "qrbn";
      // horde: white's first-rank pawns (row 7) may also advance two squares
      const canDouble = r === start || (this.variant === "horde" && color === "w" && r === 7);
      const one = r + dir;
      if (one >= 0 && one <= 7 && !this.board[one * 8 + f]) {
        if (one === promo) for (const pr of promoSet) moves.push({ from: i, to: one * 8 + f, piece: p, captured: null, promotion: color === "w" ? pr.toUpperCase() : pr });
        else {
          moves.push({ from: i, to: one * 8 + f, piece: p, captured: null });
          if (canDouble && !this.board[(r + 2 * dir) * 8 + f]) moves.push({ from: i, to: (r + 2 * dir) * 8 + f, piece: p, captured: null, double: true });
        }
      }
      for (const df of [-1, 1]) {
        const cr = r + dir, cf = f + df;
        if (cr < 0 || cr > 7 || cf < 0 || cf > 7) continue;
        const csq = cr * 8 + cf, tp = this.board[csq];
        if (tp && colorOf(tp) !== color) {
          if (cr === promo) for (const pr of promoSet) moves.push({ from: i, to: csq, piece: p, captured: tp, promotion: color === "w" ? pr.toUpperCase() : pr });
          else moves.push({ from: i, to: csq, piece: p, captured: tp });
        } else if (this.ep && sqName(cr, cf) === this.ep) {
          moves.push({ from: i, to: csq, piece: p, captured: this.board[r * 8 + cf], ep: true, epCapSq: r * 8 + cf });
        }
      }
    } else if (t === "N") {
      for (const [dr, df] of KNIGHT) add(r + dr, f + df);
    } else if (t === "K") {
      if (this.variant === "atomic") {
        // the king may never capture in atomic (it would explode itself) — empty squares only
        for (const [dr, df] of KING) {
          const tr = r + dr, tf = f + df;
          if (tr < 0 || tr > 7 || tf < 0 || tf > 7) continue;
          const tsq = tr * 8 + tf;
          if (!this.board[tsq]) moves.push({ from: i, to: tsq, piece: p, captured: null });
        }
      } else {
        for (const [dr, df] of KING) add(r + dr, f + df);
      }
      this._castle(i, color, moves);
    } else {
      const dirs = t === "B" ? BISHOP : t === "R" ? ROOK : KING;
      for (const [dr, df] of dirs) { let rr = r + dr, ff = f + df; while (add(rr, ff)) { rr += dr; ff += df; } }
    }
  }
  // the home file of the castling rook on `side` ("K"/"Q") for `color`. Derived from
  // the live board: a present castling right guarantees the king and that rook are
  // still on their home squares, so this is correct for standard AND Chess960 (where
  // the rook may start on any file). The castling rook is the outermost one on that
  // side of the king. Returns -1 if none.
  _castleRookFile(color, side) {
    const home = color === "w" ? 7 : 0;
    const k = this.findKing(color);
    if (k < 0 || ((k / 8) | 0) !== home) return -1;
    const kingFile = k % 8, R = color === "w" ? "R" : "r";
    let best = -1;
    for (let f = 0; f < 8; f++) {
      if (this.board[home * 8 + f] !== R) continue;
      if (side === "K" && f > kingFile && (best < 0 || f > best)) best = f;
      if (side === "Q" && f < kingFile && (best < 0 || f < best)) best = f;
    }
    return best;
  }
  _castle(i, color, moves) {
    if (this.variant === "antichess" || this.variant === "racingkings") return; // no castling in these variants
    const opp = color === "w" ? "b" : "w";
    const home = color === "w" ? 7 : 0;
    if (((i / 8) | 0) !== home) return;          // king not on its home rank
    if (this.isAttacked(i, opp)) return;         // can't castle out of check
    const kingFrom = i;
    const K = color === "w" ? "K" : "k", Q = color === "w" ? "Q" : "q", R = color === "w" ? "R" : "r";
    const span = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), out = []; for (let s = lo; s <= hi; s++) out.push(s); return out; };
    // king ends on g (file 6) / c (file 2), rook on f (file 5) / d (file 3) — as in both
    // standard and Chess960 castling, regardless of the pieces' starting files.
    const tryCastle = (right, rookFile, kingDestFile, rookDestFile, side) => {
      if (!this.castling.includes(right) || rookFile < 0) return;
      const rookFrom = home * 8 + rookFile;
      if (this.board[rookFrom] !== R) return;
      const kingTo = home * 8 + kingDestFile, rookTo = home * 8 + rookDestFile;
      // every square the king or rook traverses (incl. destinations) must be empty,
      // except for the king's and rook's own starting squares
      for (const sq of new Set([...span(kingFrom, kingTo), ...span(rookFrom, rookTo)]))
        if (sq !== kingFrom && sq !== rookFrom && this.board[sq]) return;
      // the king may not pass through or land on an attacked square
      for (const sq of span(kingFrom, kingTo)) if (this.isAttacked(sq, opp)) return;
      moves.push({ from: kingFrom, to: kingTo, piece: this.board[i], captured: null, castle: side, rookFrom, rookTo });
    };
    tryCastle(K, this._castleRookFile(color, "K"), 6, 5, "K");
    tryCastle(Q, this._castleRookFile(color, "Q"), 2, 3, "Q");
  }
  legalMoves() {
    const color = this.turn, opp = color === "w" ? "b" : "w", out = [];
    // antichess: the king isn't royal (no check/checkmate), so no king-safety filter —
    // but captures are FORCED (if any capture exists, only captures are legal)
    if (this.variant === "antichess") {
      const pl = this.pseudoLegal(color);
      const caps = pl.filter((m) => m.captured || m.ep);
      return caps.length ? caps : pl;
    }
    if (this.variant === "atomic") {
      for (const m of this.pseudoLegal(color)) {
        const s = this._snap();
        this._applyRaw(m);
        const myK = this.findKing(color), oppK = this.findKing(opp);
        if (myK !== -1) {
          // exploding the enemy king wins outright (even while in check); otherwise the
          // mover's king must be safe. Connected-kings: if the kings are adjacent the king
          // can't be captured (the capture would explode the enemy king too) → never in check.
          if (oppK === -1 || this._adjacent(myK, oppK) || !this.isAttacked(myK, opp, true)) out.push(m);
        }
        this._restore(s);
      }
      return out;
    }
    const racing = this.variant === "racingkings"; // giving check is illegal in racing kings
    const koth = this.variant === "kingofthehill";
    for (const m of this.pseudoLegal(color)) {
      const s = this._snap();
      this._applyRaw(m);
      // king-of-the-hill: reaching a centre square wins immediately, so the move is legal
      // even into an attacked square / out of check
      if (koth) { const km = this.findKing(color); if (km === 27 || km === 28 || km === 35 || km === 36) { out.push(m); this._restore(s); continue; } }
      const k = this.findKing(color);
      let ok = k === -1 || !this.isAttacked(k, opp);
      if (ok && racing) { const ok2 = this.findKing(opp); if (ok2 !== -1 && this.isAttacked(ok2, color)) ok = false; }
      if (ok) out.push(m);
      this._restore(s);
    }
    return out;
  }
  _adjacent(a, b) { return Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7))) <= 1; }
  legalMovesFrom(sq) { return this.legalMoves().filter((m) => m.from === sq); }
  _applyRaw(m) {
    const color = colorOf(m.piece);
    // snapshot the castling-rook home squares BEFORE mutating, so the rights update
    // works for arbitrary (Chess960) rook files, not just the standard corners
    const homeSquares = [];
    if (this.castling !== "-") {
      for (const col of ["w", "b"]) {
        const home = col === "w" ? 7 : 0;
        const kf = this._castleRookFile(col, "K"), qf = this._castleRookFile(col, "Q");
        if (kf >= 0) homeSquares.push([home * 8 + kf, col === "w" ? "K" : "k"]);
        if (qf >= 0) homeSquares.push([home * 8 + qf, col === "w" ? "Q" : "q"]);
      }
    }
    if (m.castle) {
      // clear both origins first, then place — handles 960 cases where the king's
      // destination is the rook's start square (or vice versa)
      const rook = this.board[m.rookFrom];
      this.board[m.from] = null;
      this.board[m.rookFrom] = null;
      this.board[m.to] = m.piece;
      this.board[m.rookTo] = rook;
      this.ep = null;
    } else {
      // CRAZYHOUSE bookkeeping: pocket the captured piece, track promotions/drops
      if (this.variant === "crazyhouse") {
        if (m.captured || m.ep) {
          // a captured promoted piece reverts to a pawn in hand; ep capture is a pawn
          const gained = m.ep ? "P" : (this.promoted.has(m.to) ? "P" : typeOf(m.captured));
          this.pockets[color][gained] = (this.pockets[color][gained] || 0) + 1;
          this.promoted.delete(m.to);
        }
        if (m.drop) {
          this.pockets[color][m.drop]--;
        } else {
          const wasPromoted = this.promoted.has(m.from);
          this.promoted.delete(m.from);
          if (m.promotion || wasPromoted) this.promoted.add(m.to); // new or relocated promoted piece
        }
      }
      this.board[m.to] = m.promotion ? m.promotion : m.piece;
      if (m.from >= 0) this.board[m.from] = null; // drops have no source square
      if (m.ep) this.board[m.epCapSq] = null;
      this.ep = (!m.drop && m.double) ? sqName(((m.from / 8) | 0) + (color === "w" ? -1 : 1), m.from % 8) : null;
      // ATOMIC: a capture detonates — the capturer (now on `to`), the captured piece,
      // and every NON-pawn on the 8 adjacent squares are removed (pawns are immune)
      if (this.variant === "atomic" && (m.captured || m.ep)) {
        this.board[m.to] = null; // capturer + captured both vanish
        const cr = (m.to / 8) | 0, cf = m.to % 8;
        for (const [dr, df] of KING) {
          const rr = cr + dr, ff = cf + df;
          if (rr < 0 || rr > 7 || ff < 0 || ff > 7) continue;
          const sq = rr * 8 + ff, pp = this.board[sq];
          if (pp && typeOf(pp) !== "P") this.board[sq] = null;
        }
      }
    }
    if (this.castling !== "-") {
      let c = this.castling;
      if (typeOf(m.piece) === "K") c = color === "w" ? c.replace(/[KQ]/g, "") : c.replace(/[kq]/g, "");
      for (const [sq, letter] of homeSquares) if (m.from === sq || m.to === sq) c = c.replace(letter, "");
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
    let m = legal.find((x) => x.from === from && x.to === to && (!x.promotion || x.promotion.toUpperCase() === wantPromo));
    // accept "king takes own rook" as castling input (the natural Chess960 gesture,
    // and the only way to express castling when the king's destination == its origin)
    if (!m) m = legal.find((x) => x.castle && x.from === from && x.rookFrom === to);
    if (!m) return null;
    let san = this.sanFor(m, legal);
    const color = this.turn, moveNumber = this.fullmove;
    this._applyRaw(m);
    this._count();
    const next = this.legalMoves(), inCheck = this.inCheck();
    if (this.variant === "threecheck" && inCheck) this.checks[color]++; // `color` = the side that just moved
    if (inCheck && next.length === 0) san += "#";
    else if (inCheck) san += "+";
    const rec = { san, fen: this.fen(), color, moveNumber, from, to, promotion: m.promotion || null, capture: !!m.captured || !!m.ep };
    this.history.push(rec);
    return rec;
  }
  // crazyhouse: drop a piece from hand onto an empty square. SAN uses Lichess form (N@f3).
  drop(type, to) {
    const T = String(type).toUpperCase();
    const m = this.legalMoves().find((x) => x.drop === T && x.to === to);
    if (!m) return null;
    const color = this.turn, moveNumber = this.fullmove;
    this._applyRaw(m);
    this._count();
    const next = this.legalMoves(), inCheck = this.inCheck();
    let san = (T === "P" ? "" : T) + "@" + sqName(to >> 3, to & 7);
    if (inCheck && next.length === 0) san += "#"; else if (inCheck) san += "+";
    const rec = { san, fen: this.fen(), color, moveNumber, from: -1, to, promotion: null, capture: false, drop: T };
    this.history.push(rec);
    return rec;
  }
  // variant win/draw conditions that fire BEFORE standard mate/stalemate. Returns
  // { winner: "w"|"b"|null, reason } or null if the variant rules don't end the game.
  variantStatus() {
    const v = this.variant;
    if (v === "kingofthehill") {
      // king reaching a central square (d4 e4 d5 e5) wins immediately
      for (const sq of [27, 28, 35, 36]) {
        if (this.board[sq] === "K") return { winner: "w", reason: "kingofthehill" };
        if (this.board[sq] === "k") return { winner: "b", reason: "kingofthehill" };
      }
      return null;
    }
    if (v === "threecheck") {
      if (this.checks.w >= 3) return { winner: "w", reason: "threecheck" };
      if (this.checks.b >= 3) return { winner: "b", reason: "threecheck" };
      return null;
    }
    if (v === "racingkings") {
      const kw = this.findKing("w"), kb = this.findKing("b");
      const wOn8 = kw >= 0 && (kw >> 3) === 0, bOn8 = kb >= 0 && (kb >> 3) === 0;
      if (wOn8 && bOn8) return { winner: null, reason: "draw" };
      const canReach8 = () => this.legalMoves().some((m) => typeOf(m.piece) === "K" && (m.to >> 3) === 0);
      // when one king reaches rank 8, the other side gets one move to equalise (→ draw)
      if (wOn8) return this.turn === "b" && canReach8() ? null : { winner: "w", reason: "racingkings" };
      if (bOn8) return this.turn === "w" && canReach8() ? null : { winner: "b", reason: "racingkings" };
      return null;
    }
    if (v === "antichess") {
      let wAny = false, bAny = false;
      for (const p of this.board) { if (!p) continue; if (isWhite(p)) wAny = true; else bAny = true; }
      if (!wAny) return { winner: "w", reason: "antichess" }; // shed all your pieces = you win
      if (!bAny) return { winner: "b", reason: "antichess" };
      if (this.legalMoves().length === 0) return { winner: this.turn, reason: "antichess" }; // no move = you win
      return null;
    }
    if (v === "horde") {
      // white is a kingless horde of pawns; black wins by capturing all of it
      // (white wins by checkmating black — handled by standard mate detection)
      let wAny = false;
      for (const p of this.board) { if (p && isWhite(p)) { wAny = true; break; } }
      if (!wAny) return { winner: "b", reason: "horde" };
      return null;
    }
    if (v === "atomic") {
      // whoever's king was blown up loses
      if (this.findKing("b") === -1) return { winner: "w", reason: "atomic" };
      if (this.findKing("w") === -1) return { winner: "b", reason: "atomic" };
      return null;
    }
    return null;
  }
  inCheck() {
    const k = this.findKing(this.turn);
    if (k === -1) return false;
    const opp = this.turn === "w" ? "b" : "w";
    // atomic: enemy king delivers no check, and if the two kings are adjacent the king
    // can't be captured at all (mutual explosion) → never in check
    if (this.variant === "atomic") {
      const ok = this.findKing(opp);
      if (ok !== -1 && this._adjacent(k, ok)) return false;
      return this.isAttacked(k, opp, true);
    }
    return this.isAttacked(k, opp);
  }
  isCheckmate() { return this.inCheck() && this.legalMoves().length === 0; }
  isStalemate() { return !this.inCheck() && this.legalMoves().length === 0; }
  isThreefold() { return (this.positionCounts[this.posKey()] || 0) >= 3; }
  isFiftyMove() { return this.halfmove >= 100; }
  isInsufficient() {
    const v = this.variant;
    // these variants are never drawn by "insufficient material": crazyhouse pieces in hand
    // can mate; racing kings is a race; antichess/horde have their own win conditions
    if (v === "crazyhouse" || v === "racingkings" || v === "antichess" || v === "horde") return false;
    if (v === "atomic") {
      // only the two bare kings is a draw; with any other material a capture can still
      // explode a king, so it's not a dead position
      for (let i = 0; i < 64; i++) { const p = this.board[i]; if (p && typeOf(p) !== "K") return false; }
      return true;
    }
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

// canonical starting FEN per variant (chess960 → a fresh random position).
// threecheck/kingofthehill/atomic/crazyhouse start from the standard position
// (they keep castling); racing kings / horde / antichess have their own setups.
const VARIANT_START = {
  racingkings: "8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1",
  horde: "rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1",
  antichess: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1",
};
function startFenForVariant(variant) {
  if (variant === "chess960") return randomChess960Fen();
  return VARIANT_START[variant] || START_FEN;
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

export { ChessGame, sqName, FILES, START_FEN, colorOf, typeOf, randomChess960Fen, startFenForVariant };
export default { ChessGame, sqName, FILES, START_FEN, colorOf, typeOf, randomChess960Fen, startFenForVariant };
