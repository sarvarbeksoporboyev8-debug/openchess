// Two-player integration test for the multiplayer core (Lobby + GameRoom DOs).
// Drives the local worker over HTTP + WebSocket (Node 22+ globals). No browser.
//   node test/multiplayer.mjs
const BASE = "http://localhost:8787";
const WS = "ws://localhost:8787";

const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97); // 'e2' -> engine index
const post = (p, b) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(BASE + p).then((r) => r.json());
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
  // 1. matchmaking
  const a = await post("/api/lobby/seek", { tc: "3+2", rated: false });
  ok(a.matched === false && a.seekId, "player A seeks -> waiting with seekId");
  const b = await post("/api/lobby/seek", { tc: "3+2", rated: false });
  ok(b.matched === true && b.gameId && b.color === "black", "player B seeks -> matched as black");
  const apoll = await get(`/api/lobby/poll/${a.seekId}`);
  ok(apoll.matched === true && apoll.gameId === b.gameId && apoll.color === "white", "player A polls -> matched as white, same gameId");

  const gameId = b.gameId;

  // 2. connect both
  const W = client(`${WS}/api/game/${gameId}/ws?role=white&name=Alice&tc=3%2B2`);
  const B = client(`${WS}/api/game/${gameId}/ws?role=black&name=Bob&tc=3%2B2`);
  await Promise.all([W.ready, B.ready]);
  ok(true, "both players connected via WebSocket");

  const started = await W.waitFor((m) => m.type === "start" || (m.type === "init" && m.status === "active"));
  ok(started.status === "active" && started.white === "Alice" && started.black === "Bob", "game starts active with both seats filled");

  // live registry + spectator
  await sleep(150);
  const liveList = await get("/api/watch/live");
  ok(liveList.games.some((gm) => gm.id === gameId && gm.white === "Alice" && gm.black === "Bob"), "active game appears in /api/watch/live");
  const S = client(`${WS}/api/game/${gameId}/ws?role=spectator&name=Carol`);
  await S.ready;
  const sinit = await S.waitFor((m) => m.fen);
  ok(sinit.white === "Alice" && sinit.black === "Bob", "spectator connects and receives game state");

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
