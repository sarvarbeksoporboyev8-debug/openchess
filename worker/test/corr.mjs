// E5 Correspondence: create → accept → alternating server-validated moves → mate.
//   node test/corr.mjs
const BASE = "http://localhost:8787";
const alg = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const reg = async (n) => (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: n, email: n + "@t.test", password: "hunter2x" }) })).body;
const mv = (id, from, to, tok) => J(`/api/correspondence/${id}/move`, { method: "POST", body: JSON.stringify({ from: alg(from), to: alg(to) }) }, tok);

async function main() {
  const aN = "xa_" + rnd(), bN = "xb_" + rnd();
  const A = await reg(aN), B = await reg(bN);
  ok(A.token && B.token, "two users registered");

  // A creates as white; B accepts
  const created = await J("/api/correspondence/new", { method: "POST", body: JSON.stringify({ daysPerMove: 3, color: "white" }) }, A.token);
  ok(created.status === 201 && created.body.id, "A creates a correspondence game (white)");
  const id = created.body.id;
  const open = await J("/api/correspondence/open");
  ok(open.body.games.some((g) => g.id === id), "game appears in open challenges");
  ok((await J(`/api/correspondence/${id}/accept`, { method: "POST" }, B.token)).body.id === id, "B accepts → active");

  const asA = await J(`/api/correspondence/${id}`, {}, A.token);
  ok(asA.body.game.myColor === "w" && asA.body.game.yourTurn === true, "A is white and it's A's turn");
  const asB = await J(`/api/correspondence/${id}`, {}, B.token);
  ok(asB.body.game.myColor === "b" && asB.body.game.yourTurn === false, "B is black, not B's turn");

  // B can't move out of turn; A can't make an illegal move
  ok((await mv(id, "e7", "e5", B.token)).status === 400, "out-of-turn move rejected");
  ok((await mv(id, "e2", "e5", A.token)).status === 400, "illegal move rejected");

  // scholar's mate
  ok((await mv(id, "e2", "e4", A.token)).body.ok, "1. e4");
  ok((await mv(id, "e7", "e5", B.token)).body.ok, "1... e5");
  ok((await mv(id, "f1", "c4", A.token)).body.ok, "2. Bc4");
  ok((await mv(id, "f8", "c5", B.token)).body.ok, "2... Bc5");
  ok((await mv(id, "d1", "h5", A.token)).body.ok, "3. Qh5");
  ok((await mv(id, "g8", "f6", B.token)).body.ok, "3... Nf6");
  const mate = await mv(id, "h5", "f7", A.token);
  ok(mate.body.status === "finished" && mate.body.result === "1-0", `4. Qxf7# → finished 1-0 (${mate.body.san})`);

  // shows in both players' game lists, finished
  const myGames = await J("/api/correspondence", {}, A.token);
  ok(myGames.body.games.some((g) => g.id === id && g.status === "finished"), "finished game appears in A's correspondence list");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
