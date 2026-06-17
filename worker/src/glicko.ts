// Glicko-2 rating update for a single game (one opponent).
// Reference: Glickman's "Example of the Glicko-2 system". Scale factor 173.7178.

const SCALE = 173.7178;
const TAU = 0.5; // system constant (volatility change constraint)

export interface Glicko { rating: number; rd: number; vol: number }

/**
 * Pre-rating-period RD increase for an INACTIVE player (Glicko-2 step 6, applied
 * `periods` times): phi* = sqrt(phi^2 + periods*sigma^2). Capped at the initial RD
 * (350). Run from the scheduled handler so returning players are treated as
 * appropriately uncertain again (prevents low-RD sandbagging / lock-in).
 */
export function inflateRD(p: Glicko, periods: number): Glicko {
  if (periods <= 0) return p;
  const phi = p.rd / SCALE;
  const newPhi = Math.sqrt(phi * phi + periods * p.vol * p.vol);
  return { ...p, rd: Math.min(350, SCALE * newPhi) };
}

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muj: number, phij: number) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)));

/**
 * Update `player` after a single game vs `opp`.
 * score: 1 = win, 0.5 = draw, 0 = loss (from player's perspective).
 */
export function updateGlicko(player: Glicko, opp: Glicko, score: number): Glicko {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const muj = (opp.rating - 1500) / SCALE;
  const phij = opp.rd / SCALE;

  const gj = g(phij);
  const Ej = E(mu, muj, phij);
  const v = 1 / (gj * gj * Ej * (1 - Ej));
  const delta = v * gj * (score - Ej);

  // iterate volatility
  const a = Math.log(player.vol * player.vol);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const num = ex * (delta * delta - phi * phi - v - ex);
    const den = 2 * (phi * phi + v + ex) * (phi * phi + v + ex);
    return num / den - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else { fA = fA / 2; }
    B = C; fB = fC;
  }
  const newVol = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newVol * newVol);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * gj * (score - Ej);

  return {
    rating: SCALE * newMu + 1500,
    rd: SCALE * newPhi,
    vol: newVol,
  };
}
