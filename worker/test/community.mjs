// E1 Community backend: forum threads/posts + follows.  node test/community.mjs
const BASE = "http://localhost:8787";
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const J = (p, opt = {}, tok) => fetch(BASE + p, { ...opt, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(opt.headers || {}) } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

async function main() {
  const aN = "ca_" + rnd(), bN = "cb_" + rnd();
  const A = (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: aN, email: aN + "@t.test", password: "hunter2x" }) })).body;
  const B = (await J("/api/auth/register", { method: "POST", body: JSON.stringify({ username: bN, email: bN + "@t.test", password: "hunter2x" }) })).body;
  ok(A.token && B.token, "two users registered");

  // create a thread
  const created = await J("/api/forum/threads", { method: "POST", body: JSON.stringify({ category: "general", title: "Best response to 1.e4?", body: "Curious what people play." }) }, A.token);
  ok(created.status === 201 && created.body.id, "A creates a thread");
  const tid = created.body.id;

  // unauth create blocked
  const noauth = await J("/api/forum/threads", { method: "POST", body: JSON.stringify({ category: "general", title: "x", body: "y" }) });
  ok(noauth.status === 401, "unauthenticated thread create → 401");

  // list
  const list = await J("/api/forum/threads?category=general");
  ok(list.body.threads.some((t) => t.id === tid && t.author_name === aN && t.replies === 0), "thread appears in category listing");

  // reply
  const reply = await J(`/api/forum/threads/${tid}/posts`, { method: "POST", body: JSON.stringify({ body: "I like the Sicilian." }) }, B.token);
  ok(reply.status === 201, "B replies to the thread");

  const detail = await J(`/api/forum/threads/${tid}`);
  ok(detail.body.thread.replies === 1 && detail.body.posts.length === 1 && detail.body.posts[0].author_name === bN, "thread shows reply count + post");

  // follows
  const f = await J(`/api/follow/${aN}`, { method: "POST" }, B.token);
  ok(f.body.following === true, "B follows A");
  const profAsB = await J(`/api/users/${aN}`, {}, B.token);
  ok(profAsB.body.followers === 1 && profAsB.body.isFollowing === true, "A has 1 follower; B sees isFollowing=true");

  const self = await J(`/api/follow/${bN}`, { method: "POST" }, B.token);
  ok(self.status === 400, "cannot follow yourself → 400");

  const uf = await J(`/api/follow/${aN}`, { method: "DELETE" }, B.token);
  ok(uf.body.following === false, "B unfollows A");
  const profAfter = await J(`/api/users/${aN}`, {}, B.token);
  ok(profAfter.body.followers === 0 && profAfter.body.isFollowing === false, "follower count back to 0");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
