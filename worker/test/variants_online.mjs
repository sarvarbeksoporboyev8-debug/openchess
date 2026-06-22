// Variant online-play integration test (Lobby + GameRoom DOs).
// Verifies: variant + agreed start FEN flow through matchmaking → GameRoom →
// snapshot; cross-variant matchmaking isolation; a legal variant move is accepted.
//   node test/variants_online.mjs   (needs the local worker on :8787, RL_OFF=1)
const BASE = process.env.OC_BASE || "http://localhost:8787";
const WS = process.env.OC_WS || "ws://localhost:8787";
const STD = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const post = (p, b, tok) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(BASE + p).then((r) => r.json());
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(url) {
  const ws = new WebSocket(url); const msgs = []; const waiters = [];
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); msgs.push(m); for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } });
  ws.waitFor = (pred, ms = 4000) => new Promise((res, rej) => { const f = msgs.find(pred); if (f) return res(f); const w = { pred, res }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); rej(new Error("timeout")); } }, ms); });
  ws.ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", rej); });
  ws.sendJson = (o) => ws.send(JSON.stringify(o));
  return ws;
}
const reg = async () => { const n = "v_" + rnd(); const r = await post("/api/auth/register", { username: n, email: n + "@t.test", password: "hunter2x" }); return { name: n, tok: r.token }; };

async function main() {
  const A = await reg(), B = await reg();
  ok(A.tok && B.tok, "registered two players");

  // seek a Chess960 game on both sides
  const a = await post("/api/lobby/seek", { tc: "3+2", variant: "chess960" }, A.tok);
  ok(a.matched === false && a.seekId, "A seeks chess960 → waiting");
  const b = await post("/api/lobby/seek", { tc: "3+2", variant: "chess960" }, B.tok);
  ok(b.matched === true && b.gameId, "B seeks chess960 → matched");
  const ap = await get(`/api/lobby/poll/${a.seekId}`);
  ok(ap.matched && ap.gameId === b.gameId, "A polls → same game");

  const W = client(`${WS}/api/game/${b.gameId}/ws?role=white&token=${A.tok}`);
  const Bk = client(`${WS}/api/game/${b.gameId}/ws?role=black&token=${B.tok}`);
  await Promise.all([W.ready, Bk.ready]);
  await W.waitFor((m) => m.type === "init");
  await Bk.waitFor((m) => m.type === "init");
  const started = await W.waitFor((m) => m.status === "active");
  ok(started.variant === "chess960", "snapshot carries variant=chess960 → " + started.variant);
  ok(typeof started.startFen === "string" && started.startFen && started.startFen !== STD, "snapshot carries a non-standard chess960 start FEN");
  ok(Array.isArray(started.moveLog), "snapshot carries moveLog for client reconstruction");

  // a pawn double-step is always legal from any 960 start (rank-2 pawns) → white moves
  const wInit = await W.waitFor((m) => m.type === "init");
  const white = wInit.role === "white" ? W : Bk;
  white.sendJson({ t: "move", from: alg("e2"), to: alg("e4") });
  const mv = await W.waitFor((m) => m.type === "move", 4000).catch(() => null);
  ok(mv && mv.san && mv.fen !== started.fen, "legal variant move accepted + broadcast → " + (mv && mv.san));

  // cross-variant isolation: a standard seeker must NOT pair with an atomic seeker
  const C = await reg(), D = await reg();
  const c = await post("/api/lobby/seek", { tc: "10+0", variant: "standard" }, C.tok);
  const d = await post("/api/lobby/seek", { tc: "10+0", variant: "atomic" }, D.tok);
  ok(c.matched === false && d.matched === false, "standard and atomic seekers do NOT pair (separate buckets)");

  W.close(); Bk.close();
  console.log(`\n${failures === 0 ? "ALL PASS" : failures + " FAILED"}`);
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
