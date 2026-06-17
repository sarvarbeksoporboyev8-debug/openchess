// A1 integrity test: rated games move ratings ONLY via the authoritative GameRoom,
// and a forged POST /api/games can never move ratings.  node test/integrity.mjs
const BASE = "http://localhost:8787";
const WS = "ws://localhost:8787";
const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const post = (p, b, tok) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p, tok) => fetch(BASE + p, { headers: tok ? { authorization: `Bearer ${tok}` } : {} }).then((r) => r.json());

function client(url) {
  const ws = new WebSocket(url);
  const msgs = [], waiters = [];
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); msgs.push(m); for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } });
  ws.waitFor = (pred, ms = 4000) => new Promise((res, rej) => { const f = msgs.find(pred); if (f) return res(f); const w = { pred, res }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); rej(new Error("timeout")); } }, ms); });
  ws.ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", rej); });
  ws.sendJson = (o) => ws.send(JSON.stringify(o));
  return ws;
}

async function main() {
  const aName = "ra_" + rnd(), bName = "rb_" + rnd();
  const A = await post("/api/auth/register", { username: aName, email: aName + "@t.test", password: "hunter2x" });
  const B = await post("/api/auth/register", { username: bName, email: bName + "@t.test", password: "hunter2x" });
  ok(A.token && B.token, "registered two users with tokens");

  // rated matchmaking (authenticated)
  const sa = await post("/api/lobby/seek", { tc: "3+2", rated: true }, A.token);
  const sb = await post("/api/lobby/seek", { tc: "3+2", rated: true }, B.token);
  ok(sb.matched && sb.gameId, "rated seek pairs the two users");
  const pa = await get(`/api/lobby/poll/${sa.seekId}`);
  const gameId = sb.gameId;

  const W = client(`${WS}/api/game/${gameId}/ws?token=${A.token}`);
  const Bk = client(`${WS}/api/game/${gameId}/ws?token=${B.token}`);
  await Promise.all([W.ready, Bk.ready]);
  // colour is server-assigned (coin-flip); white wins scholar's mate
  const wi = await W.waitFor((m) => m.type === "init");
  const white = wi.role === "white" ? W : Bk;
  const black = wi.role === "white" ? Bk : W;
  const winnerName = wi.role === "white" ? aName : bName;
  const loserName = wi.role === "white" ? bName : aName;
  await W.waitFor((m) => m.type === "start" || (m.type === "init" && m.status === "active"));
  void pa;

  // play scholar's mate — white wins
  const line = [[white, "e2", "e4"], [black, "e7", "e5"], [white, "f1", "c4"], [black, "f8", "c5"], [white, "d1", "h5"], [black, "g8", "f6"], [white, "h5", "f7"]];
  let ply = 0;
  for (const [who, from, to] of line) { who.sendJson({ t: "move", from: alg(from), to: alg(to) }); ply++; await W.waitFor((m) => m.type === "move" && m.sans.length === ply); }

  const rating = await W.waitFor((m) => m.type === "rating");
  ok(rating.delta.white > 0 && rating.delta.black < 0, `room emitted rating delta white=${rating.delta.white} black=${rating.delta.black}`);
  ok(rating.category === "blitz", "rated under the correct category (3+2 = blitz)");

  await sleep(200);
  const profW = await get(`/api/users/${winnerName}`);
  const profL = await get(`/api/users/${loserName}`);
  ok(profW.ratings.blitz.games === 1 && profW.ratings.blitz.rating > 1500, `winner rating moved up via room: ${profW.ratings.blitz.rating}`);
  ok(profL.ratings.blitz.rating < 1500, `loser rating moved down: ${profL.ratings.blitz.rating}`);

  // FORGERY: a client POSTs a fake rated result — must NOT move ratings
  const beforeForge = (await get(`/api/users/${aName}`)).ratings.blitz;
  const forge = await post("/api/games", { whiteId: A.user.id, blackId: B.user.id, whiteName: aName, blackName: bName, result: "1-0", rated: true, category: "blitz", timeControl: "3+2" }, A.token);
  ok(forge.ratingDelta === null, "POST /api/games returns no ratingDelta (cannot rate)");
  await sleep(150);
  const afterForge = (await get(`/api/users/${aName}`)).ratings.blitz;
  ok(afterForge.rating === beforeForge.rating && afterForge.games === beforeForge.games, "forged result did NOT change rating or game count");

  W.close(); Bk.close();
  await sleep(150);
  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
