// C1/C2: a live game survives a dropped connection — state is persisted and a
// reconnecting player resumes mid-game; disconnect is detected for abandonment.
//   node test/durable.mjs
const WS = process.env.OC_WS || "ws://localhost:8787";
const BASE = WS.replace(/^ws/, "http");
const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const rnd = () => Math.random().toString(36).slice(2, 8);
const register = (u) => fetch(BASE + "/api/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, email: u + "@t.test", password: "hunter2x" }) }).then((r) => r.json());
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const aName = "da_" + rnd(), bName = "db_" + rnd();
  const ra = await register(aName), rb = await register(bName);
  ok(ra.token && rb.token, "registered two players with tokens");
  // matchmake through the lobby so the room is authoritatively paired (white=A, black=B);
  // the GameRoom no longer trusts client-supplied identity/params
  const post = (p, b, tok) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
  await post("/api/lobby/seek", { tc: "3+2", rated: false }, ra.token);
  const sb = await post("/api/lobby/seek", { tc: "3+2", rated: false }, rb.token);
  const gameId = sb.gameId;
  ok(!!gameId, "paired via lobby, got gameId");
  const cA = client(`${WS}/api/game/${gameId}/ws?token=${ra.token}`);
  const cB = client(`${WS}/api/game/${gameId}/ws?token=${rb.token}`);
  await Promise.all([cA.ready, cB.ready]);
  const aInit = await cA.waitFor((m) => m.type === "init");
  // colour is server-assigned (coin-flip); drive the test by actual seats
  const whiteTok = aInit.role === "white" ? ra.token : rb.token;
  const white = aInit.role === "white" ? cA : cB;
  const black = aInit.role === "white" ? cB : cA;
  await white.waitFor((m) => m.type === "start" || (m.type === "init" && m.status === "active"));
  ok(true, "game started");

  // play 2 moves
  white.sendJson({ t: "move", from: alg("e2"), to: alg("e4") });
  await white.waitFor((m) => m.type === "move" && m.sans.length === 1);
  black.sendJson({ t: "move", from: alg("e7"), to: alg("e5") });
  await white.waitFor((m) => m.type === "move" && m.sans.length === 2);
  ok(true, "two moves played (e4 e5)");

  // white drops — black should see a disconnect signal (drives abandonment)
  white.close();
  const pres = await black.waitFor((m) => m.type === "presence" && m.disconnected === "w", 5000);
  ok(pres.disconnected === "w", "opponent disconnect detected (abandonment timer armed)");

  // white reconnects with a fresh socket + the SAME session → resumes by uid
  const W2 = client(`${WS}/api/game/${gameId}/ws?token=${whiteTok}`);
  await W2.ready;
  const resumed = await W2.waitFor((m) => Array.isArray(m.sans));
  ok(resumed.status === "active" && [resumed.white, resumed.black].sort().join("|") === [aName, bName].sort().join("|"), "reconnected into the same active game");
  ok(resumed.sans.length === 2 && resumed.sans[0] === "e4" && resumed.sans[1] === "e5", "full move history preserved across reconnect");

  // and can keep playing — it's white's move
  W2.sendJson({ t: "move", from: alg("g1"), to: alg("f3") });
  const mv = await W2.waitFor((m) => m.type === "move" && m.sans.length === 3);
  ok(mv.sans[2] === "Nf3", "resumed player can continue (Nf3 accepted)");

  W2.close(); black.close();
  await sleep(150);
  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
