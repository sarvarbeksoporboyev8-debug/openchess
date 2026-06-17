// Security-hardening regression suite: response headers, CORS allowlist, auth
// gates, and input-validation floors.  node test/security.mjs
const BASE = "http://localhost:8787";
const rnd = () => Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) failures++; };
const post = (p, b, tok) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) });

async function main() {
  // 1. security headers on every response
  const h = await fetch(BASE + "/api/health");
  ok(h.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options: nosniff");
  ok(h.headers.get("x-frame-options") === "DENY", "X-Frame-Options: DENY");
  ok(/frame-ancestors 'none'/.test(h.headers.get("content-security-policy") || ""), "CSP locks frame-ancestors");
  ok((h.headers.get("strict-transport-security") || "").includes("max-age="), "HSTS present");
  ok(!!h.headers.get("referrer-policy"), "Referrer-Policy present");

  // 2. CORS allowlist: foreign origin is not granted credentialed CORS
  const evil = await fetch(BASE + "/api/health", { headers: { origin: "https://evil.example" } });
  ok(evil.headers.get("access-control-allow-origin") !== "https://evil.example", "foreign Origin not echoed back");
  const good = await fetch(BASE + "/api/health", { headers: { origin: "https://openchess.pages.dev" } });
  ok(good.headers.get("access-control-allow-origin") === "https://openchess.pages.dev", "prod Origin is allowed");

  // 3. saving a game requires auth (and never forges ratings — see integrity.mjs)
  const noauth = await post("/api/games", { whiteName: "x", blackName: "y", result: "1-0" });
  ok(noauth.status === 401, "POST /api/games without a session → 401");

  // 4. registration input floors
  const u = "sec_" + rnd();
  const weak = await post("/api/auth/register", { username: u, email: u + "@t.test", password: "short1" });
  ok(weak.status === 400, "password < 8 chars rejected");
  const bademail = await post("/api/auth/register", { username: u, email: "not-an-email", password: "longenough1" });
  ok(bademail.status === 400, "malformed email rejected");
  const good2 = await post("/api/auth/register", { username: u, email: u + "@t.test", password: "longenough1" });
  ok(good2.status === 201, "valid registration accepted");

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => { console.error("test error:", e); process.exit(1); });
