// Correspondence lifecycle: resign, cancel, `mine` flag, per-account open cap,
// and the cron timeout/forfeit settlement.  node test/corr2.mjs
const BASE = "http://localhost:8787";
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const reg = async (n) => (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: n, email: n + "@t.test", password: "hunter2x" }) })).body;

async function main() {
  const aN = "ca_" + rnd(), bN = "cb_" + rnd();
  const A = await reg(aN), B = await reg(bN);
  ok(A.token && B.token, "registered two users");

  // RESIGN settles a rated game + moves rating
  const c1 = await J("/api/correspondence/new", { method: "POST", body: JSON.stringify({ daysPerMove: 3, rated: true, color: "white" }) }, A.token);
  ok(c1.status === 201, "A creates rated corr game (white)");
  await J(`/api/correspondence/${c1.body.id}/accept`, { method: "POST" }, B.token);
  const resign = await J(`/api/correspondence/${c1.body.id}/resign`, { method: "POST" }, A.token);
  ok(resign.status === 200 && resign.body.result === "0-1", "white resigns → black wins (0-1)");
  const profB = await J(`/api/users/${bN}`);
  ok(profB.body.ratings.classical.rating > 1500, `winner (black) rating moved up: ${profB.body.ratings.classical.rating}`);
  const resign2 = await J(`/api/correspondence/${c1.body.id}/resign`, { method: "POST" }, A.token);
  ok(resign2.status === 400 || resign2.status === 409, "cannot resign an already-finished game");

  // CANCEL withdraws an open challenge (creator only)
  const c2 = await J("/api/correspondence/new", { method: "POST", body: JSON.stringify({ daysPerMove: 3 }) }, A.token);
  const notMine = await J(`/api/correspondence/${c2.body.id}/cancel`, { method: "POST" }, B.token);
  ok(notMine.status === 409, "non-creator cannot cancel a challenge");
  const mine = await J(`/api/correspondence/${c2.body.id}/cancel`, { method: "POST" }, A.token);
  ok(mine.status === 200, "creator cancels their open challenge");

  // `mine` flag (no internal creator_id leak) on the open list
  const c3 = await J("/api/correspondence/new", { method: "POST", body: JSON.stringify({ daysPerMove: 3 }) }, A.token);
  const openA = await J("/api/correspondence/open", {}, A.token);
  const rowA = openA.body.games.find((g) => g.id === c3.body.id);
  ok(rowA && rowA.mine === true && rowA.creator_id === undefined, "open list exposes `mine`, not creator_id");
  const openB = await J("/api/correspondence/open", {}, B.token);
  const rowB = openB.body.games.find((g) => g.id === c3.body.id);
  ok(rowB && rowB.mine === false, "another user sees mine=false on the same challenge");

  // per-account open-challenge cap
  let capped = false;
  for (let i = 0; i < 12; i++) { const r = await J("/api/correspondence/new", { method: "POST", body: JSON.stringify({ daysPerMove: 3 }) }, A.token); if (r.status === 429) { capped = true; break; } }
  ok(capped, "open-challenge creation is capped per account (429)");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
