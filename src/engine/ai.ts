// AI engine: real (classical) Stockfish WASM for vs-computer play, with the
// built-in negamax worker as an automatic fallback (and for `evaluate`).
// Stockfish runs as a classic Web Worker from /engine/ (served by Pages); no
// external NNUE net, so it fits Pages' asset limits and needs no R2.

type BestMove = { from: number; to: number; promotion?: string; drop?: string } | null;
const sq = (s: string) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const parseUci = (uci: string): BestMove => (!uci || uci === "(none)" ? null : { from: sq(uci.slice(0, 2)), to: sq(uci.slice(2, 4)), promotion: uci[4] ? uci[4].toUpperCase() : undefined });

// ---------- negamax fallback worker (offline, always available) ----------
let nmWorker: Worker | null = null;
let nmSeq = 0;
const nmPending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
function nm(): Worker {
  if (nmWorker) return nmWorker;
  nmWorker = new Worker(new URL("./ai.worker.ts", import.meta.url), { type: "module" });
  nmWorker.onmessage = (e: MessageEvent) => {
    const { id, ok, error, ...rest } = e.data || {};
    const p = nmPending.get(id);
    if (!p) return;
    nmPending.delete(id);
    ok ? p.resolve(rest) : p.reject(new Error(error));
  };
  return nmWorker;
}
function nmCall(type: string, payload: Record<string, unknown>): Promise<any> {
  const w = nm();
  const id = ++nmSeq;
  return new Promise((resolve, reject) => { nmPending.set(id, { resolve, reject }); w.postMessage({ id, type, ...payload }); });
}

// ---------- Stockfish ----------
let sf: Worker | null = null;
let sfReady: Promise<Worker> | null = null;
let sfQueue: Promise<unknown> = Promise.resolve();

function ensureSf(): Promise<Worker> {
  if (sfReady) return sfReady;
  sfReady = new Promise<Worker>((resolve, reject) => {
    let w: Worker | null = null;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // On ANY failure, reset the memo so a later call retries a fresh worker —
    // otherwise one transient load timeout permanently degrades the whole session.
    const fail = (e: Error) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try { w?.terminate(); } catch {}
      sf = null;
      sfReady = null;
      reject(e);
    };
    try {
      w = new Worker("/engine/stockfish.wasm.js");
      const onMsg = (e: MessageEvent) => {
        if (String(e.data || "").includes("uciok")) {
          done = true;
          if (timer) clearTimeout(timer);
          w!.removeEventListener("message", onMsg);
          // Contempt biases eval toward the side-to-move; left on, the eval flips
          // sign every ply and full-game analysis flags every move. Turn it off.
          w!.postMessage("setoption name Contempt value 0");
          w!.postMessage("setoption name Skill Level value 20");
          sf = w;
          resolve(w!);
        }
      };
      w.addEventListener("message", onMsg);
      w.addEventListener("error", () => fail(new Error("stockfish failed to load")));
      w.postMessage("uci");
      timer = setTimeout(() => fail(new Error("stockfish load timeout")), 15000);
    } catch (e) { fail(e as Error); }
  });
  return sfReady;
}

function sfBestMove(fen: string, level: number): Promise<BestMove> {
  return new Promise(async (resolve, reject) => {
    let w: Worker;
    try { w = await ensureSf(); } catch (e) { return reject(e); }
    const skill = Math.max(0, Math.min(20, (level - 1) * 3));       // 0..20
    const depth = level <= 2 ? 6 : level <= 4 ? 10 : level <= 6 ? 14 : 18;
    const onMsg = (e: MessageEvent) => {
      const line = String(e.data || "");
      if (line.startsWith("bestmove")) { w.removeEventListener("message", onMsg); clearTimeout(t); resolve(parseUci(line.split(/\s+/)[1])); }
    };
    const t = setTimeout(() => { w.removeEventListener("message", onMsg); reject(new Error("stockfish move timeout")); }, 15000);
    w.addEventListener("message", onMsg);
    w.postMessage("setoption name Skill Level value " + skill);
    w.postMessage("position fen " + fen);
    w.postMessage("go depth " + depth);
  });
}

/** Best move for the side to move. Stockfish (level 1..8 → skill+depth); negamax on failure.
 *  Non-standard variants route to the built-in negamax engine, which shares the
 *  variant-aware move generator (Stockfish only knows standard chess). */
export async function bestMove(fen: string, level = 5, variant = "standard"): Promise<BestMove> {
  if (variant && variant !== "standard") {
    const { move } = await nmCall("bestmove", { fen, level, variant });
    return move ?? null;
  }
  const run = sfQueue.then(() => sfBestMove(fen, level)); // serialize Stockfish requests
  sfQueue = run.catch(() => {});
  try {
    return await run;
  } catch {
    const { move } = await nmCall("bestmove", { fen, level });
    return move ?? null;
  }
}

/** Static evaluation in centipawns (negamax). */
export async function evaluate(fen: string): Promise<number> {
  const { cp } = await nmCall("evaluate", { fen });
  return cp;
}

// ---------- Stockfish analysis (eval bar / PV / best move) ----------
export interface Analysis { cp: number; mateIn: number | null; best: BestMove; pvUci: string[] }

export interface Limit { depth?: number; movetime?: number }

function sfAnalyze(fen: string, limit: Limit): Promise<Analysis> {
  return new Promise(async (resolve, reject) => {
    let w: Worker;
    try { w = await ensureSf(); } catch (e) { return reject(e); }
    const turnBlack = fen.split(" ")[1] === "b";
    let cp = 0, mate: number | null = null, pv: string[] = [];
    const onMsg = (e: MessageEvent) => {
      const line = String(e.data || "");
      if (line.startsWith("info") && line.includes(" pv ")) {
        const t = line.split(/\s+/);
        const si = t.indexOf("score");
        if (si >= 0) { if (t[si + 1] === "cp") { cp = parseInt(t[si + 2], 10); mate = null; } else if (t[si + 1] === "mate") { mate = parseInt(t[si + 2], 10); } }
        const pi = t.indexOf("pv");
        if (pi >= 0) pv = t.slice(pi + 1);
      } else if (line.startsWith("bestmove")) {
        w.removeEventListener("message", onMsg); clearTimeout(to);
        resolve({ cp: turnBlack ? -cp : cp, mateIn: mate == null ? null : turnBlack ? -mate : mate, best: parseUci(line.split(/\s+/)[1]), pvUci: pv });
      }
    };
    // bounded so complex positions can't stall the queue
    const go = limit.movetime ? "movetime " + limit.movetime : "depth " + (limit.depth || 14);
    const cap = (limit.movetime || 6000) + 6000;
    const to = setTimeout(() => { w.removeEventListener("message", onMsg); reject(new Error("analyze timeout")); }, cap);
    w.addEventListener("message", onMsg);
    w.postMessage("setoption name Skill Level value 20"); // full strength for analysis
    w.postMessage("position fen " + fen);
    w.postMessage("go " + go);
  });
}

/** Stockfish analysis of a position: White-POV centipawns, mate distance, best move, PV (UCI). */
export async function analyze(fen: string, limit: Limit = { movetime: 400 }): Promise<Analysis> {
  const run = sfQueue.then(() => sfAnalyze(fen, limit));
  sfQueue = run.catch(() => {});
  try {
    return await run;
  } catch {
    const cp = await evaluate(fen); // negamax fallback
    return { cp, mateIn: null, best: null, pvUci: [] };
  }
}
