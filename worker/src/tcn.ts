// Decode chess.com's TCN move encoding → {from,to,promotion} (algebraic squares).
// TCN packs each move into 2 chars of a 64+ symbol alphabet. Square index: 0=a1.
const T = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=";
const PROMO = "qnrbkp";
const sqName = (sq: number) => "abcdefgh"[sq % 8] + (Math.floor(sq / 8) + 1);

export interface TcnMove { from: string; to: string; promotion?: string }

export function decodeTcn(tcn: string): TcnMove[] {
  const out: TcnMove[] = [];
  for (let i = 0; i + 1 < tcn.length; i += 2) {
    const c1 = T.indexOf(tcn[i]);
    let c2 = T.indexOf(tcn[i + 1]);
    if (c1 < 0 || c2 < 0) break;
    let promotion: string | undefined;
    if (c2 > 63) {
      promotion = PROMO.charAt(Math.floor((c2 - 64) / 3));
      c2 = c1 + (c1 < 16 ? -8 : 8) + ((c2 - 64) % 3) - 1;
    }
    // standard-chess squares only: skip crazyhouse drops and any out-of-board index
    // (a malformed promotion recompute could otherwise produce a bogus square)
    if (c1 < 0 || c1 > 63 || c2 < 0 || c2 > 63) continue;
    out.push({ from: sqName(c1), to: sqName(c2), promotion });
  }
  return out;
}
