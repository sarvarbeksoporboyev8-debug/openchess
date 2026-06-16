// E4 Broadcasts: create → push games (relay) → view → update → authz.  node test/broadcasts.mjs
const BASE = "http://localhost:8787";
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const reg = async (n) => (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: n, email: n + "@t.test", password: "hunter2x" }) })).body;

async function main() {
  const A = await reg("bra_" + rnd()), B = await reg("brb_" + rnd());
  ok(A.token && B.token, "two users registered");

  const created = await J("/api/broadcasts", { method: "POST", body: JSON.stringify({ name: "City Open 2026", description: "Round 1 live" }) }, A.token);
  ok(created.status === 201 && created.body.id, "A creates a broadcast");
  const id = created.body.id;

  ok((await J("/api/broadcasts")).body.broadcasts.some((b) => b.id === id), "broadcast appears in list");

  // relay push two boards
  ok((await J(`/api/broadcasts/${id}/games`, { method: "POST", body: JSON.stringify({ round: 1, boardNo: 1, white: "Carlsen", black: "Nakamura", result: "*", pgn: "1. e4 e5 2. Nf3" }) }, A.token)).body.ok, "push board 1");
  ok((await J(`/api/broadcasts/${id}/games`, { method: "POST", body: JSON.stringify({ round: 1, boardNo: 2, white: "Ding", black: "Nepo", result: "*", pgn: "1. d4 d5" }) }, A.token)).body.ok, "push board 2");

  let view = await J(`/api/broadcasts/${id}`);
  ok(view.body.games.length === 2, "viewer sees 2 boards");
  ok(view.body.games.find((g) => g.board_no === 1).pgn.includes("Nf3"), "board 1 PGN relayed");

  // relay update (same board) — upsert, not duplicate
  ok((await J(`/api/broadcasts/${id}/games`, { method: "POST", body: JSON.stringify({ round: 1, boardNo: 1, white: "Carlsen", black: "Nakamura", result: "1-0", pgn: "1. e4 e5 2. Nf3 Nc6 3. Bb5" }) }, A.token)).body.ok, "relay update board 1");
  view = await J(`/api/broadcasts/${id}`);
  ok(view.body.games.length === 2, "still 2 boards (upsert, no dup)");
  const b1 = view.body.games.find((g) => g.board_no === 1);
  ok(b1.pgn.includes("Bb5") && b1.result === "1-0", "board 1 updated with new PGN + result");

  // authz: non-owner cannot push
  ok((await J(`/api/broadcasts/${id}/games`, { method: "POST", body: JSON.stringify({ round: 1, boardNo: 3, white: "x", black: "y", pgn: "1. c4" }) }, B.token)).status === 403, "non-owner push → 403");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
