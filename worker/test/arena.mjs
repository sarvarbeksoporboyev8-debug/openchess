// E3 Tournaments: join → arena pair → play a real game → result reported by the
// GameRoom (server-side) → standings scored.  node test/arena.mjs
const BASE = "http://localhost:8787";
const WS = "ws://localhost:8787";
const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
function client(url) {
  const ws = new WebSocket(url); const msgs = [], waiters = [];
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); msgs.push(m); for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } });
  ws.waitFor = (pred, ms = 4000) => new Promise((res, rej) => { const f = msgs.find(pred); if (f) return res(f); const w = { pred, res }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); rej(new Error("timeout")); } }, ms); });
  ws.ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", rej); });
  ws.sendJson = (o) => ws.send(JSON.stringify(o)); return ws;
}
const reg = async (n) => (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: n, email: n + "@t.test", password: "hunter2x" }) })).body;

async function main() {
  const cN = "tc_" + rnd(), aN = "ta_" + rnd(), bN = "tb_" + rnd();
  const C = await reg(cN), A = await reg(aN), B = await reg(bN);
  ok(C.token && A.token && B.token, "registered creator + two players");

  // active-now tournament
  const created = await J("/api/tournaments", { method: "POST", body: JSON.stringify({ name: "Test Blitz Arena", tc: "3+2", rated: true, startsInMin: 0, durationMin: 60 }) }, C.token);
  ok(created.status === 201 && created.body.id, "tournament created");
  const tid = created.body.id;

  const det = await J(`/api/tournaments/${tid}`);
  ok(det.body.tournament.status === "active", "tournament is active now");

  ok((await J(`/api/tournaments/${tid}/join`, { method: "POST" }, A.token)).body.joined === true, "A joins");
  ok((await J(`/api/tournaments/${tid}/join`, { method: "POST" }, B.token)).body.joined === true, "B joins");

  // arena pairing
  const pa = await J(`/api/tournaments/${tid}/pair`, { method: "POST" }, A.token);
  ok(pa.body.matched === false && pa.body.seekId, "A pairs → waiting");
  const pb = await J(`/api/tournaments/${tid}/pair`, { method: "POST" }, B.token);
  ok(pb.body.matched === true && pb.body.gameId && pb.body.color === "black", "B pairs → matched (black)");
  const poll = await J(`/api/tournaments/${tid}/pair/${pa.body.seekId}`);
  ok(poll.body.matched === true && poll.body.gameId === pb.body.gameId, "A polls → same game, white");
  const gameId = pb.body.gameId;

  // play the arena game (white = A wins)
  const W = client(`${WS}/api/game/${gameId}/ws?role=white&name=${aN}&tc=3%2B2&rated=1&tid=${tid}&token=${A.token}`);
  const Bk = client(`${WS}/api/game/${gameId}/ws?role=black&name=${bN}&tc=3%2B2&rated=1&tid=${tid}&token=${B.token}`);
  await Promise.all([W.ready, Bk.ready]);
  await W.waitFor((m) => m.type === "start" || (m.type === "init" && m.status === "active"));
  const line = [[W, "e2", "e4"], [Bk, "e7", "e5"], [W, "f1", "c4"], [Bk, "f8", "c5"], [W, "d1", "h5"], [Bk, "g8", "f6"], [W, "h5", "f7"]];
  let ply = 0;
  for (const [who, from, to] of line) { who.sendJson({ t: "move", from: alg(from), to: alg(to) }); ply++; await W.waitFor((m) => m.type === "move" && m.sans.length === ply); }
  await W.waitFor((m) => m.type === "end");
  W.close(); Bk.close();

  // arena scoring is reported DO->DO; give it a moment
  await sleep(400);
  const final = await J(`/api/tournaments/${tid}`);
  const rows = final.body.standings;
  const a = rows.find((r) => r.name === aN), b = rows.find((r) => r.name === bN);
  ok(a && a.score === 2 && a.games === 1, `winner scored 2 arena points (got ${a?.score})`);
  ok(b && b.score === 0 && b.games === 1, `loser scored 0 (got ${b?.score})`);
  ok(rows[0].name === aN, "winner tops the standings");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
