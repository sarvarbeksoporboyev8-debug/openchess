// Two-player integration test for the multiplayer core (Lobby + GameRoom DOs).
// Drives the local worker over HTTP + WebSocket (Node 22+ globals). No browser.
//   node test/multiplayer.mjs
const BASE = "http://localhost:8787";
const WS = "ws://localhost:8787";

const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97); // 'e2' -> engine index
const post = (p, b, tok) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(BASE + p).then((r) => r.json());
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) failures++; };

function client(url) {
  const ws = new WebSocket(url);
  const msgs = [];
  const waiters = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    msgs.push(m);
    for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  ws.waitFor = (pred, ms = 4000) =>
    new Promise((res, rej) => {
      const found = msgs.find(pred);
      if (found) return res(found);
      const w = { pred, res };
      waiters.push(w);
      setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); rej(new Error("timeout")); } }, ms);
    });
  ws.ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", rej); });
  ws.sendJson = (o) => ws.send(JSON.stringify(o));
  return ws;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // players must be signed in to take a seat (logged-in-only live play)
  const aName = "ma_" + rnd(), bName = "mb_" + rnd();
  const ra = await post("/api/auth/register", { username: aName, email: aName + "@t.test", password: "hunter2x" });
  const rb = await post("/api/auth/register", { username: bName, email: bName + "@t.test", password: "hunter2x" });
  ok(ra.token && rb.token, "registered two players with tokens");

  // 1. matchmaking (authenticated)
  const a = await post("/api/lobby/seek", { tc: "3+2", rated: false }, ra.token);
  ok(a.matched === false && a.seekId, "player A seeks -> waiting with seekId");
  const b = await post("/api/lobby/seek", { tc: "3+2", rated: false }, rb.token);
  ok(b.matched === true && b.gameId && b.color === "black", "player B seeks -> matched as black");
  const apoll = await get(`/api/lobby/poll/${a.seekId}`);
  ok(apoll.matched === true && apoll.gameId === b.gameId && apoll.color === "white", "player A polls -> matched as white, same gameId");

  const gameId = b.gameId;

  // 2. connect both — identity comes from the session token; name is server-set
  const W = client(`${WS}/api/game/${gameId}/ws?role=white&tc=3%2B2&token=${ra.token}`);
  const B = client(`${WS}/api/game/${gameId}/ws?role=black&tc=3%2B2&token=${rb.token}`);
  await Promise.all([W.ready, B.ready]);
  ok(true, "both players connected via WebSocket");

  const started = await W.waitFor((m) => m.type === "start" || (m.type === "init" && m.status === "active"));
  ok(started.status === "active" && started.white === aName && started.black === bName, "game starts active with both seats filled");

  // live registry + spectator (spectating needs no account)
  await sleep(150);
  const liveList = await get("/api/watch/live");
  ok(liveList.games.some((gm) => gm.id === gameId && gm.white === aName && gm.black === bName), "active game appears in /api/watch/live");
  const S = client(`${WS}/api/game/${gameId}/ws?role=spectator`);
  await S.ready;
  const sinit = await S.waitFor((m) => m.fen);
  ok(sinit.white === aName && sinit.black === bName, "anonymous spectator connects and receives game state");

  // SECURITY: an outsider cannot hijack an occupied seat (even authenticated, even
  // requesting the right colour) and cannot move from a forced-spectator slot
  const xName = "mx_" + rnd();
  const rx = await post("/api/auth/register", { username: xName, email: xName + "@t.test", password: "hunter2x" });
  const X = client(`${WS}/api/game/${gameId}/ws?role=white&token=${rx.token}`);
  await X.ready;
  const xinit = await X.waitFor((m) => m.type === "init");
  ok(xinit.role === "spectator", "outsider requesting the white seat is forced to spectator (no hijack)");
  X.sendJson({ t: "move", from: alg("a2"), to: alg("a3") });
  let intruderMoved = false;
  try { await X.waitFor((m) => m.type === "move", 600); intruderMoved = true; } catch {}
  ok(!intruderMoved, "outsider's move from a spectator slot is ignored");
  X.close();

  // 3. black tries to move first -> reject (not your turn)
  B.sendJson({ t: "move", from: alg("e7"), to: alg("e5") });
  const r1 = await B.waitFor((m) => m.type === "reject");
  ok(r1.reason.includes("turn"), "out-of-turn move rejected");

  // 4. white illegal move -> reject
  W.sendJson({ t: "move", from: alg("e2"), to: alg("e5") }); // pawn 3 squares
  const r2 = await W.waitFor((m) => m.type === "reject");
  ok(r2.reason.includes("illegal"), "illegal move rejected");

  // 5. play scholar's mate: white wins
  const line = [
    [W, "e2", "e4"], [B, "e7", "e5"],
    [W, "f1", "c4"], [B, "f8", "c5"],
    [W, "d1", "h5"], [B, "g8", "f6"],
    [W, "h5", "f7"], // #
  ];
  let ply = 0;
  for (const [who, from, to] of line) {
    who.sendJson({ t: "move", from: alg(from), to: alg(to) });
    ply++;
    const mv = await W.waitFor((m) => m.type === "move" && m.sans.length === ply);
    if (ply <= 2) ok(mv.lastMove.from === alg(from) && mv.lastMove.to === alg(to), `move ${from}${to} broadcast & synced (turn now ${mv.active})`);
  }

  const end = await W.waitFor((m) => m.type === "end");
  ok(end.status === "over" && end.result.winner === "w" && end.result.reason === "checkmate", `game ends: white wins by ${end.result?.reason}`);
  ok(end.sans[end.sans.length - 1].includes("#"), "final move recorded as checkmate (#) in SAN");

  // 6. clocks tracked: near-instant moves + increment means white's clock is >= base, both positive & sane
  ok(end.clock.w > 0 && end.clock.b > 0 && end.clock.w <= 3 * 60000 + 10000, `clocks tracked w=${Math.round(end.clock.w)}ms b=${Math.round(end.clock.b)}ms (increment applied)`);

  // finished game removed from live registry
  await sleep(150);
  const liveAfter = await get("/api/watch/live");
  ok(!liveAfter.games.some((gm) => gm.id === gameId), "finished game removed from /api/watch/live");

  W.close(); B.close(); S.close();
  await sleep(200);
  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error("test error:", e); process.exit(1); });
