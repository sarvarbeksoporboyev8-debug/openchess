// E2 Studies backend: create/list/get/like/delete + visibility.  node test/studies.mjs
const BASE = "http://localhost:8787";
const SF = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

async function main() {
  const aN = "sa_" + rnd(), bN = "sb_" + rnd();
  const A = (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: aN, email: aN + "@t.test", password: "hunter2x" }) })).body;
  const B = (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: bN, email: bN + "@t.test", password: "hunter2x" }) })).body;
  ok(A.token && B.token, "two users registered");

  // create a public study with 2 chapters
  const created = await J("/api/studies", { method: "POST", body: JSON.stringify({ title: "Italian Game ideas", category: "opening", visibility: "public", chapters: [{ name: "Main line", startFen: SF, pgn: "1. e4 e5 2. Nf3 Nc6 3. Bc4" }, { name: "Sideline", startFen: SF, pgn: "1. e4 e5 2. Nf3 Nf6" }] }) }, A.token);
  ok(created.status === 201 && created.body.id, "A creates a study with 2 chapters");
  const sid = created.body.id;

  ok((await J("/api/studies", { method: "POST", body: JSON.stringify({ title: "x", chapters: [{ name: "c", startFen: SF }] }) })).status === 401, "unauth create → 401");

  const list = await J("/api/studies?category=opening");
  ok(list.body.studies.some((s) => s.id === sid && s.chapters === 2 && s.owner_name === aN), "study appears in public listing");

  const detail = await J(`/api/studies/${sid}`, {}, B.token);
  ok(detail.body.chapters.length === 2 && detail.body.chapters[0].pgn.includes("Bc4"), "study detail returns chapters with PGN");
  ok(detail.body.liked === false, "not liked yet");

  const like1 = await J(`/api/studies/${sid}/like`, { method: "POST" }, B.token);
  ok(like1.body.liked === true && like1.body.likes === 1, "B likes → likes=1");
  const like2 = await J(`/api/studies/${sid}/like`, { method: "POST" }, B.token);
  ok(like2.body.liked === false && like2.body.likes === 0, "B unlikes (toggle) → likes=0");

  // private study not visible to others
  const priv = await J("/api/studies", { method: "POST", body: JSON.stringify({ title: "secret prep", visibility: "private", chapters: [{ name: "c", startFen: SF, pgn: "1. d4" }] }) }, A.token);
  ok((await J(`/api/studies/${priv.body.id}`, {}, B.token)).status === 403, "private study → 403 for non-owner");
  ok((await J(`/api/studies/${priv.body.id}`, {}, A.token)).status === 200, "private study → owner can view");

  // delete authz
  ok((await J(`/api/studies/${sid}`, { method: "DELETE" }, B.token)).status === 403, "non-owner delete → 403");
  ok((await J(`/api/studies/${sid}`, { method: "DELETE" }, A.token)).status === 200, "owner deletes study");
  ok((await J(`/api/studies/${sid}`)).status === 404, "deleted study → 404");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
