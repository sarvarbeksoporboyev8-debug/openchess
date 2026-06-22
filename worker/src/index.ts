// OpenChess API — Hono on Cloudflare Workers. D1 for data, R2 for assets.
// Phase 2: accounts, sessions, ratings (Glicko-2), game persistence, puzzles.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { hashPassword, verifyPassword, newSessionToken, SESSION_TTL_MS } from "./auth";
import { CATEGORIES, applyRatings } from "./ratings";
import { inflateRD } from "./glicko";
import { ChessGame } from "../../src/engine/chess.js";
import { decodeTcn } from "./tcn";
import { verifySocialToken, OAuthError } from "./oauth";
import type { SocialIdentity } from "./oauth";

export interface Env {
  DB: D1Database;
  R2?: R2Bucket; // optional until the API token has R2 perms
  GAME_ROOM: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
  RATE_LIMITER: DurableObjectNamespace;
  ARENA: DurableObjectNamespace;
  RL_OFF?: string; // "1" disables rate limiting (dev/CI only)
  // social sign-in (public OAuth client IDs — the accepted ID-token audiences)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_IDS?: string; // optional comma-separated extra audiences (native apps)
  APPLE_CLIENT_ID?: string;
  APPLE_CLIENT_IDS?: string;
}

type Vars = { userId: number | null };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const now = () => Date.now();

// CORS allowlist: prod Pages origin, its preview deploys, and localhost dev. Any
// other origin gets no credentialed-CORS grant.
function allowedOrigin(o: string | undefined): string {
  if (!o) return "";
  if (o === "https://openchess.pages.dev") return o;
  if (/^https:\/\/[a-z0-9-]+\.openchess\.pages\.dev$/.test(o)) return o; // preview deployments
  if (/^http:\/\/localhost:\d+$/.test(o)) return o; // dev
  return "";
}
app.use("*", cors({ origin: (o) => allowedOrigin(o), credentials: true }));

// Security headers on every response. The API only ever returns JSON or opaque
// binary (avatars), so a deny-by-default CSP + hard anti-framing is safe here and
// shuts down clickjacking / MIME-sniffing / referrer leakage. The WebSocket
// upgrade (101) response is left untouched.
app.use("*", async (c, next) => {
  await next();
  if (c.res.status === 101) return;
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  // per-user/credentialed JSON must not be cached by any shared intermediary;
  // the avatar route keeps its own long cache-control (per-response header wins).
  if (!c.req.path.startsWith("/api/avatars/")) c.header("Cache-Control", "no-store");
});

// sliding-window rate limit. Keyed on the ACCOUNT for authenticated calls (so IP
// rotation can't multiply the limit), falling back to IP for anonymous callers.
async function rateOk(c: any, bucket: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    if (c.env.RL_OFF === "1") return true; // dev/CI bypass; never set in prod
    const uid = c.get("userId");
    const key = uid != null ? `u${uid}` : (c.req.header("cf-connecting-ip") || "local");
    const stub = c.env.RATE_LIMITER.get(c.env.RATE_LIMITER.idFromName(`${bucket}:${key}`));
    const res = await stub.fetch("https://rl/", { method: "POST", body: JSON.stringify({ limit, windowMs }) });
    const { allowed } = await res.json();
    return allowed !== false;
  } catch {
    // auth buckets fail CLOSED — a limiter outage must not silently disable
    // brute-force protection; convenience buckets fail open for availability
    return !(bucket === "login" || bucket === "register");
  }
}
const tooMany = (c: any) => c.json({ error: "too many requests — slow down" }, 429);
// finite-integer coercion: junk/NaN/negative never reaches a D1 bind or a SQL LIMIT
const clampInt = (v: any, lo: number, hi: number, def: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
// true if `winner` cannot possibly deliver mate from this FEN (lone K, or K+single
// minor) — a flag-fall against such material is a draw, not a win (FIDE)
function winnerCannotMate(fen: string, winner: "w" | "b"): boolean {
  const board = (fen || "").split(" ")[0];
  const pieces = board.match(winner === "w" ? /[PNBRQ]/g : /[pnbrq]/g) || [];
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && /[NBnb]/.test(pieces[0])) return true;
  return false;
}

// --- session resolution ---
app.use("*", async (c, next) => {
  c.set("userId", null);
  // accept the session token from a Bearer header (works cross-origin) or cookie (same-origin dev)
  const auth = c.req.header("authorization");
  const token = (auth && auth.startsWith("Bearer ") ? auth.slice(7) : null) || getCookie(c, "oc_session");
  if (token) {
    const row = await c.env.DB.prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?").bind(token).first<{ user_id: number; expires_at: number }>();
    if (row && row.expires_at > now()) c.set("userId", row.user_id);
  }
  await next();
});

async function publicUser(env: Env, id: number) {
  // NOTE: never select is_admin here — this serializer feeds the PUBLIC, unauth
  // GET /api/users/:username, and leaking the admin roster aids targeted attacks.
  const u = await env.DB.prepare("SELECT id, username, country, title, avatar_key, created_at FROM users WHERE id = ?").bind(id).first<any>();
  if (!u) return null;
  const ratings = await env.DB.prepare("SELECT category, rating, rd, games FROM ratings WHERE user_id = ?").bind(id).all();
  const r: Record<string, { rating: number; rd: number; games: number }> = {};
  for (const row of ratings.results as any[]) r[row.category] = { rating: Math.round(row.rating), rd: Math.round(row.rd), games: row.games };
  return { ...u, ratings: r };
}

// self serializer — publicUser + the account email (for register/login/social/me so
// Settings shows the real email immediately, before any /api/me refresh)
async function selfUser(env: Env, id: number) {
  const u = await publicUser(env, id);
  if (!u) return null;
  const e = await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(id).first<{ email: string }>();
  return { ...u, email: e?.email };
}

// --- health ---
app.get("/api/health", (c) => c.json({ ok: true, ts: now() }));

// --- site stats (real, for the homepage — no fabricated counters) ---
app.get("/api/stats", async (c) => {
  const members = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  const live = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM games_live WHERE started_at > ?").bind(now() - 6 * 3600000).first<{ n: number }>();
  return c.json({ members: members?.n || 0, gamesInPlay: live?.n || 0 });
});

// --- auth ---
app.post("/api/auth/register", async (c) => {
  if (!(await rateOk(c, "register", 10, 600000))) return tooMany(c); // 10 / 10min / IP
  const { username, email, password } = await c.req.json().catch(() => ({}));
  if (!username || !email || !password) return c.json({ error: "username, email, password required" }, 400);
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return c.json({ error: "username must be 3-20 chars (letters, digits, underscore)" }, 400);
  if (String(password).length < 8) return c.json({ error: "password must be at least 8 characters" }, 400);
  if (String(password).length > 200) return c.json({ error: "password too long" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email)) || String(email).length > 254) return c.json({ error: "valid email required" }, 400);

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE").bind(username, email).first();
  if (exists) return c.json({ error: "username or email already taken" }, 409);

  const { hash, salt } = await hashPassword(password);
  const ts = now();
  const res = await c.env.DB.prepare("INSERT INTO users (username, email, pw_hash, pw_salt, created_at, last_seen) VALUES (?,?,?,?,?,?)").bind(username, email, hash, salt, ts, ts).run();
  const userId = res.meta.last_row_id as number;

  // seed default ratings
  const stmts = CATEGORIES.map((cat) => c.env.DB.prepare("INSERT INTO ratings (user_id, category, updated_at) VALUES (?,?,?)").bind(userId, cat, ts));
  await c.env.DB.batch(stmts);

  const token = await startSession(c, userId);
  return c.json({ user: await selfUser(c.env, userId), token }, 201);
});

app.post("/api/auth/login", async (c) => {
  if (!(await rateOk(c, "login", 15, 600000))) return tooMany(c); // 15 / 10min / IP
  const { usernameOrEmail, password } = await c.req.json().catch(() => ({}));
  if (!usernameOrEmail || !password) return c.json({ error: "usernameOrEmail and password required" }, 400);
  const u = await c.env.DB.prepare("SELECT id, pw_hash, pw_salt FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE").bind(usernameOrEmail, usernameOrEmail).first<{ id: number; pw_hash: string; pw_salt: string }>();
  // run the PBKDF2 verify even when the user is missing, so login latency can't be
  // used as a username/email-existence oracle (constant work on both paths)
  if (!u) { await verifyPassword(password, "0".repeat(64), "0".repeat(32)); return c.json({ error: "invalid credentials" }, 401); }
  if (!(await verifyPassword(password, u.pw_hash, u.pw_salt))) return c.json({ error: "invalid credentials" }, 401);
  await c.env.DB.prepare("UPDATE users SET last_seen = ? WHERE id = ?").bind(now(), u.id).run();
  const token = await startSession(c, u.id);
  return c.json({ user: await selfUser(c.env, u.id), token });
});

app.post("/api/auth/logout", async (c) => {
  // revoke the session by whichever transport carried it — cross-origin clients
  // authenticate with the Bearer token, so a cookie-only logout never revoked them
  const auth = c.req.header("authorization");
  const token = (auth && auth.startsWith("Bearer ") ? auth.slice(7) : null) || getCookie(c, "oc_session");
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
  deleteCookie(c, "oc_session", { path: "/" });
  return c.json({ ok: true });
});

// revoke every session for the account ("sign out everywhere") — the recourse for
// a suspected-leaked token, since there is no password-change flow yet
app.post("/api/auth/logout-all", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(uid).run();
  deleteCookie(c, "oc_session", { path: "/" });
  return c.json({ ok: true });
});

app.get("/api/me", async (c) => {
  const id = c.get("userId");
  if (!id) return c.json({ user: null });
  const u = await publicUser(c.env, id);
  // include the email ONLY on this authenticated self endpoint (never on the public
  // profile serializer) so Settings can show the real address
  const e = await c.env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(id).first<{ email: string }>();
  return c.json({ user: u ? { ...u, email: e?.email } : null });
});

async function startSession(c: any, userId: number): Promise<string> {
  const token = newSessionToken();
  const ts = now();
  await c.env.DB.prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)").bind(token, userId, ts, ts + SESSION_TTL_MS).run();
  // cookie for same-origin (dev); the token is also returned for cross-origin Bearer auth
  setCookie(c, "oc_session", token, { path: "/", httpOnly: true, sameSite: "None", secure: true, maxAge: SESSION_TTL_MS / 1000 });
  return token;
}

// --- social sign-in (Google + Apple) ---
// which providers the client can show (public client IDs; null = not configured)
app.get("/api/auth/social/config", (c) =>
  c.json({ google: c.env.GOOGLE_CLIENT_ID || null, apple: c.env.APPLE_CLIENT_ID || null }));

// a unique, valid OpenChess username derived from a social identity
async function uniqueUsername(env: Env, identity: SocialIdentity, displayName: string): Promise<string> {
  let base = (identity.email ? identity.email.split("@")[0] : "") || displayName || "player";
  base = base.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 16);
  if (base.length < 3) base = "player";
  for (let i = 0; i < 12; i++) {
    const cand = i === 0 ? base : base.slice(0, 14) + Math.floor(1000 + Math.random() * 9000);
    const taken = await env.DB.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE").bind(cand).first();
    if (!taken) return cand;
  }
  return base.slice(0, 9) + Date.now().toString().slice(-7);
}

// resolve the user row for a verified identity, linking or creating as needed
async function resolveOrCreateSocialUser(env: Env, identity: SocialIdentity, displayName: string): Promise<number> {
  const db = env.DB;
  // 1. primary: the provider identity itself
  const byOauth = await db.prepare("SELECT id FROM users WHERE oauth_provider = ? AND oauth_subject = ?").bind(identity.provider, identity.sub).first<{ id: number }>();
  if (byOauth) return byOauth.id;
  // 2. link a pre-existing account by VERIFIED email (password→social migration / cross-provider)
  if (identity.email && identity.emailVerified) {
    const byEmail = await db.prepare("SELECT id, oauth_provider FROM users WHERE email = ? COLLATE NOCASE").bind(identity.email).first<{ id: number; oauth_provider: string | null }>();
    if (byEmail) {
      if (byEmail.oauth_provider == null) await db.prepare("UPDATE users SET oauth_provider = ?, oauth_subject = ? WHERE id = ?").bind(identity.provider, identity.sub, byEmail.id).run();
      return byEmail.id;
    }
  }
  // 3. create. pw_hash/pw_salt are NOT NULL but unused for social users → '';
  // synthesize a stable unique email when the provider withheld one (Apple "Hide My Email").
  const email = identity.email || `${identity.provider}_${identity.sub}@social.openchess`;
  const username = await uniqueUsername(env, identity, displayName);
  const ts = now();
  try {
    const res = await db.prepare("INSERT INTO users (username, email, pw_hash, pw_salt, created_at, last_seen, oauth_provider, oauth_subject) VALUES (?,?,?,?,?,?,?,?)").bind(username, email, "", "", ts, ts, identity.provider, identity.sub).run();
    const userId = res.meta.last_row_id as number;
    await db.batch(CATEGORIES.map((cat) => db.prepare("INSERT INTO ratings (user_id, category, updated_at) VALUES (?,?,?)").bind(userId, cat, ts)));
    return userId;
  } catch (e: any) {
    // concurrent first-sign-in race (UNIQUE on oauth pair or email) → re-resolve
    const raced = await db.prepare("SELECT id FROM users WHERE oauth_provider = ? AND oauth_subject = ?").bind(identity.provider, identity.sub).first<{ id: number }>();
    if (raced) return raced.id;
    const racedEmail = await db.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE").bind(email).first<{ id: number }>();
    if (racedEmail) return racedEmail.id;
    throw e;
  }
}

app.post("/api/auth/social", async (c) => {
  if (!(await rateOk(c, "social", 30, 600000))) return tooMany(c); // 30 / 10min / IP
  const { provider, idToken, id_token, name } = await c.req.json().catch(() => ({}));
  const prov = String(provider || "").toLowerCase();
  const tok = String(idToken || id_token || "");
  if (prov !== "google" && prov !== "apple") return c.json({ error: "unsupported provider" }, 422);
  if (!tok || tok.length > 8192) return c.json({ error: "invalid identity token" }, 401);
  let identity: SocialIdentity;
  try { identity = await verifySocialToken(c.env, prov, tok); }
  catch (e) { if (e instanceof OAuthError) return c.json({ error: e.code }, e.status as any); throw e; }
  const displayName = String(identity.name || name || "").slice(0, 80);
  const userId = await resolveOrCreateSocialUser(c.env, identity, displayName);
  await c.env.DB.prepare("UPDATE users SET last_seen = ? WHERE id = ?").bind(now(), userId).run();
  const token = await startSession(c, userId);
  return c.json({ user: await selfUser(c.env, userId), token });
});

// --- profiles ---
app.get("/api/users/:username", async (c) => {
  const u = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").bind(c.req.param("username")).first<{ id: number }>();
  if (!u) return c.json({ error: "not found" }, 404);
  const profile = await publicUser(c.env, u.id);
  const games = await c.env.DB.prepare("SELECT id, white_id, black_id, white_name, black_name, result, category, time_control, created_at FROM games WHERE white_id = ? OR black_id = ? ORDER BY created_at DESC LIMIT 20").bind(u.id, u.id).all();
  const followers = await c.env.DB.prepare("SELECT COUNT(*) n FROM follows WHERE followee_id = ?").bind(u.id).first<{ n: number }>();
  const following = await c.env.DB.prepare("SELECT COUNT(*) n FROM follows WHERE follower_id = ?").bind(u.id).first<{ n: number }>();
  const viewer = c.get("userId");
  const isFollowing = viewer ? !!(await c.env.DB.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?").bind(viewer, u.id).first()) : false;
  return c.json({ ...profile, recentGames: games.results, followers: followers?.n || 0, following: following?.n || 0, isFollowing });
});

// --- community: forum ---
const requireUser = (c: any) => c.get("userId") as number | null;

app.get("/api/forum/threads", async (c) => {
  const cat = c.req.query("category");
  const limit = clampInt(c.req.query("limit"), 1, 50, 30); // negative LIMIT in SQLite = unbounded
  const q = cat
    ? c.env.DB.prepare("SELECT id, author_name, category, title, replies, created_at, last_at FROM forum_threads WHERE category = ? ORDER BY last_at DESC LIMIT ?").bind(cat, limit)
    : c.env.DB.prepare("SELECT id, author_name, category, title, replies, created_at, last_at FROM forum_threads ORDER BY last_at DESC LIMIT ?").bind(limit);
  const rows = await q.all();
  return c.json({ threads: rows.results });
});

// players directory (real users, searchable) — for Community → Players
app.get("/api/players", async (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 40);
  const limit = clampInt(c.req.query("limit"), 1, 50, 40);
  const sql = "SELECT u.username, u.country, r.rating FROM users u LEFT JOIN ratings r ON r.user_id = u.id AND r.category = 'blitz'";
  const rows = q
    ? await c.env.DB.prepare(sql + " WHERE u.username LIKE ? COLLATE NOCASE ORDER BY r.rating DESC LIMIT ?").bind("%" + q.replace(/[%_]/g, "") + "%", limit).all()
    : await c.env.DB.prepare(sql + " ORDER BY r.rating DESC LIMIT ?").bind(limit).all();
  return c.json({ players: rows.results });
});

// real per-category thread counts (for the forum category list)
app.get("/api/forum/categories", async (c) => {
  const rows = await c.env.DB.prepare("SELECT category, COUNT(*) AS n FROM forum_threads GROUP BY category").all();
  return c.json({ categories: rows.results });
});

app.post("/api/forum/threads", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to post" }, 401);
  if (!(await rateOk(c, "forum", 8, 600000))) return tooMany(c);
  const { category, title, body } = await c.req.json().catch(() => ({}));
  if (!category || !title || !body) return c.json({ error: "category, title, body required" }, 400);
  if (String(title).length > 140 || String(body).length > 8000) return c.json({ error: "title/body too long" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const ts = now();
  const res = await c.env.DB.prepare("INSERT INTO forum_threads (author_id, author_name, category, title, body, created_at, last_at) VALUES (?,?,?,?,?,?,?)").bind(uid, u!.username, String(category).slice(0, 40), title, body, ts, ts).run();
  return c.json({ id: res.meta.last_row_id }, 201);
});

app.get("/api/forum/threads/:id", async (c) => {
  const id = c.req.param("id");
  const thread = await c.env.DB.prepare("SELECT id, author_name, category, title, body, replies, created_at FROM forum_threads WHERE id = ?").bind(id).first();
  if (!thread) return c.json({ error: "not found" }, 404);
  const posts = await c.env.DB.prepare("SELECT id, author_name, body, created_at FROM forum_posts WHERE thread_id = ? ORDER BY created_at ASC LIMIT 200").bind(id).all();
  return c.json({ thread, posts: posts.results });
});

app.post("/api/forum/threads/:id/posts", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to reply" }, 401);
  if (!(await rateOk(c, "forum", 20, 600000))) return tooMany(c);
  const id = c.req.param("id");
  const { body } = await c.req.json().catch(() => ({}));
  if (!body || String(body).length > 8000) return c.json({ error: "body required (max 8000)" }, 400);
  const thread = await c.env.DB.prepare("SELECT id FROM forum_threads WHERE id = ?").bind(id).first();
  if (!thread) return c.json({ error: "thread not found" }, 404);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const ts = now();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO forum_posts (thread_id, author_id, author_name, body, created_at) VALUES (?,?,?,?,?)").bind(id, uid, u!.username, body, ts),
    c.env.DB.prepare("UPDATE forum_threads SET replies = replies + 1, last_at = ? WHERE id = ?").bind(ts, id),
  ]);
  return c.json({ ok: true }, 201);
});

// --- community: follows ---
app.post("/api/follow/:username", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to follow" }, 401);
  if (!(await rateOk(c, "follow", 60, 600000))) return tooMany(c);
  const target = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").bind(c.req.param("username")).first<{ id: number }>();
  if (!target) return c.json({ error: "not found" }, 404);
  if (target.id === uid) return c.json({ error: "cannot follow yourself" }, 400);
  await c.env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?,?,?)").bind(uid, target.id, now()).run();
  return c.json({ following: true });
});
app.delete("/api/follow/:username", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "follow", 60, 600000))) return tooMany(c);
  const target = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").bind(c.req.param("username")).first<{ id: number }>();
  if (!target) return c.json({ error: "not found" }, 404);
  await c.env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?").bind(uid, target.id).run();
  return c.json({ following: false });
});

// --- community: teams (clubs) ---
app.get("/api/teams", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT t.id, t.name, t.description, t.leader_id, lu.username AS leader_name, " +
    "(SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) AS members " +
    "FROM teams t LEFT JOIN users lu ON lu.id = t.leader_id " +
    "ORDER BY members DESC, t.created_at DESC LIMIT 100"
  ).all();
  return c.json({ teams: rows.results });
});

app.post("/api/teams", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to create a team" }, 401);
  if (!(await rateOk(c, "team", 5, 600000))) return tooMany(c);
  const { name, description } = await c.req.json().catch(() => ({}));
  if (!name || !String(name).trim()) return c.json({ error: "name required" }, 400);
  if (String(name).length > 60 || String(description || "").length > 2000) return c.json({ error: "name/description too long" }, 400);
  const ts = now();
  const res = await c.env.DB.prepare("INSERT INTO teams (name, description, leader_id, created_at) VALUES (?,?,?,?)").bind(String(name).trim(), String(description || "").trim(), uid, ts).run();
  const id = res.meta.last_row_id as number;
  await c.env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?,?,?)").bind(id, uid, "leader", ts).run();
  return c.json({ id }, 201);
});

app.get("/api/teams/:id", async (c) => {
  const id = c.req.param("id");
  const team = await c.env.DB.prepare(
    "SELECT t.id, t.name, t.description, t.leader_id, lu.username AS leader_name, t.created_at FROM teams t LEFT JOIN users lu ON lu.id = t.leader_id WHERE t.id = ?"
  ).bind(id).first();
  if (!team) return c.json({ error: "not found" }, 404);
  const members = await c.env.DB.prepare(
    "SELECT u.username, tm.role, tm.joined_at, r.rating FROM team_members tm " +
    "JOIN users u ON u.id = tm.user_id " +
    "LEFT JOIN ratings r ON r.user_id = u.id AND r.category = 'blitz' " +
    "WHERE tm.team_id = ? ORDER BY tm.role = 'leader' DESC, r.rating DESC LIMIT 200"
  ).bind(id).all();
  const viewer = c.get("userId");
  const isMember = viewer ? !!(await c.env.DB.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?").bind(id, viewer).first()) : false;
  return c.json({ team, members: members.results, isMember });
});

app.post("/api/teams/:id/join", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to join" }, 401);
  if (!(await rateOk(c, "teammembership", 40, 600000))) return tooMany(c);
  const id = c.req.param("id");
  const team = await c.env.DB.prepare("SELECT id FROM teams WHERE id = ?").bind(id).first();
  if (!team) return c.json({ error: "not found" }, 404);
  await c.env.DB.prepare("INSERT OR IGNORE INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?,?,?)").bind(id, uid, "member", now()).run();
  return c.json({ joined: true });
});

app.post("/api/teams/:id/leave", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "teammembership", 40, 600000))) return tooMany(c);
  const id = c.req.param("id");
  // the leader can't abandon the team (would orphan it) — delete or hand off first
  const team = await c.env.DB.prepare("SELECT leader_id FROM teams WHERE id = ?").bind(id).first<{ leader_id: number }>();
  if (!team) return c.json({ error: "not found" }, 404);
  if (team.leader_id === uid) return c.json({ error: "the team leader cannot leave their own team" }, 400);
  await c.env.DB.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").bind(id, uid).run();
  return c.json({ joined: false });
});

// --- community: direct messages (Inbox) ---
app.get("/api/messages", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  // one row per conversation partner: their username + the latest message + unread count
  const rows = await c.env.DB.prepare(
    "WITH conv AS (" +
    "  SELECT CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END AS other_id, body, created_at, recipient_id, read_at" +
    "  FROM messages WHERE sender_id = ?1 OR recipient_id = ?1" +
    ") " +
    "SELECT conv.other_id, u.username, u.country, MAX(conv.created_at) AS last_at, " +
    "  (SELECT body FROM conv c2 WHERE c2.other_id = conv.other_id ORDER BY c2.created_at DESC LIMIT 1) AS last_body, " +
    "  SUM(CASE WHEN conv.recipient_id = ?1 AND conv.read_at IS NULL THEN 1 ELSE 0 END) AS unread " +
    "FROM conv JOIN users u ON u.id = conv.other_id " +
    "GROUP BY conv.other_id, u.username, u.country ORDER BY last_at DESC LIMIT 100"
  ).bind(uid).all();
  return c.json({ conversations: rows.results });
});

app.get("/api/messages/:username", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  const other = await c.env.DB.prepare("SELECT id, username, country FROM users WHERE username = ? COLLATE NOCASE").bind(c.req.param("username")).first<{ id: number; username: string; country: string | null }>();
  if (!other) return c.json({ error: "not found" }, 404);
  const msgs = await c.env.DB.prepare(
    "SELECT id, sender_id, body, created_at FROM messages " +
    "WHERE (sender_id = ?1 AND recipient_id = ?2) OR (sender_id = ?2 AND recipient_id = ?1) " +
    "ORDER BY created_at ASC LIMIT 300"
  ).bind(uid, other.id).all();
  // mark messages they sent us as read
  await c.env.DB.prepare("UPDATE messages SET read_at = ? WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL").bind(now(), uid, other.id).run();
  return c.json({ partner: { username: other.username, country: other.country }, messages: msgs.results, me: uid });
});

app.post("/api/messages/:username", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to message" }, 401);
  if (!(await rateOk(c, "message", 60, 600000))) return tooMany(c);
  const { body } = await c.req.json().catch(() => ({}));
  if (!body || !String(body).trim()) return c.json({ error: "message body required" }, 400);
  if (String(body).length > 4000) return c.json({ error: "message too long" }, 400);
  const other = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").bind(c.req.param("username")).first<{ id: number }>();
  if (!other) return c.json({ error: "not found" }, 404);
  if (other.id === uid) return c.json({ error: "cannot message yourself" }, 400);
  const res = await c.env.DB.prepare("INSERT INTO messages (sender_id, recipient_id, body, created_at) VALUES (?,?,?,?)").bind(uid, other.id, String(body).trim(), now()).run();
  return c.json({ id: res.meta.last_row_id }, 201);
});

// --- studies ---
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

app.get("/api/studies", async (c) => {
  const uid = requireUser(c);
  const cat = c.req.query("category");
  const mine = c.req.query("mine") === "1";
  const limit = clampInt(c.req.query("limit"), 1, 50, 30); // negative LIMIT in SQLite = unbounded
  let q;
  if (mine && uid) q = c.env.DB.prepare("SELECT id, owner_name, title, category, visibility, likes, chapters, updated_at FROM studies WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?").bind(uid, limit);
  else if (cat) q = c.env.DB.prepare("SELECT id, owner_name, title, category, visibility, likes, chapters, updated_at FROM studies WHERE visibility = 'public' AND category = ? ORDER BY updated_at DESC LIMIT ?").bind(cat, limit);
  else q = c.env.DB.prepare("SELECT id, owner_name, title, category, visibility, likes, chapters, updated_at FROM studies WHERE visibility = 'public' ORDER BY updated_at DESC LIMIT ?").bind(limit);
  const rows = await q.all();
  return c.json({ studies: rows.results });
});

app.post("/api/studies", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to create a study" }, 401);
  if (!(await rateOk(c, "study", 20, 600000))) return tooMany(c);
  const { title, category = "general", visibility = "public", chapters = [] } = await c.req.json().catch(() => ({}));
  if (!title || !Array.isArray(chapters) || chapters.length === 0) return c.json({ error: "title and at least one chapter required" }, 400);
  if (chapters.length > 64) return c.json({ error: "too many chapters" }, 400);
  const vis = ["public", "unlisted", "private"].includes(visibility) ? visibility : "public";
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const ts = now();
  const res = await c.env.DB.prepare("INSERT INTO studies (owner_id, owner_name, title, category, visibility, chapters, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(uid, u!.username, String(title).slice(0, 140), category, vis, chapters.length, ts, ts).run();
  const studyId = res.meta.last_row_id as number;
  await c.env.DB.batch(chapters.map((ch: any, i: number) =>
    c.env.DB.prepare("INSERT INTO study_chapters (study_id, name, start_fen, pgn, idx) VALUES (?,?,?,?,?)").bind(studyId, String(ch.name || `Chapter ${i + 1}`).slice(0, 100), ch.startFen || START_FEN, String(ch.pgn || "").slice(0, 20000), i)
  ));
  return c.json({ id: studyId }, 201);
});

app.get("/api/studies/:id", async (c) => {
  const uid = requireUser(c);
  const study = await c.env.DB.prepare("SELECT id, owner_id, owner_name, title, category, visibility, likes, chapters, created_at FROM studies WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!study) return c.json({ error: "not found" }, 404);
  if (study.visibility === "private" && study.owner_id !== uid) return c.json({ error: "private study" }, 403);
  const chapters = await c.env.DB.prepare("SELECT id, name, start_fen, pgn, idx FROM study_chapters WHERE study_id = ? ORDER BY idx ASC").bind(study.id).all();
  const liked = uid ? !!(await c.env.DB.prepare("SELECT 1 FROM study_likes WHERE study_id = ? AND user_id = ?").bind(study.id, uid).first()) : false;
  return c.json({ study, chapters: chapters.results, liked });
});

app.post("/api/studies/:id/like", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  const id = c.req.param("id");
  // gate on visibility like the GET route — don't let non-owners like (or confirm
  // the existence of) a private study by enumerating ids
  const study = await c.env.DB.prepare("SELECT owner_id, visibility FROM studies WHERE id = ?").bind(id).first<any>();
  if (!study) return c.json({ error: "not found" }, 404);
  if (study.visibility === "private" && study.owner_id !== uid) return c.json({ error: "private study" }, 403);
  const exists = await c.env.DB.prepare("SELECT 1 FROM study_likes WHERE study_id = ? AND user_id = ?").bind(id, uid).first();
  if (exists) await c.env.DB.prepare("DELETE FROM study_likes WHERE study_id = ? AND user_id = ?").bind(id, uid).run();
  else await c.env.DB.prepare("INSERT OR IGNORE INTO study_likes (study_id, user_id) VALUES (?,?)").bind(id, uid).run();
  // derive the counter from the actual like rows so concurrent toggles can't drift it
  await c.env.DB.prepare("UPDATE studies SET likes = (SELECT COUNT(*) FROM study_likes WHERE study_id = ?) WHERE id = ?").bind(id, id).run();
  const s = await c.env.DB.prepare("SELECT likes FROM studies WHERE id = ?").bind(id).first<{ likes: number }>();
  return c.json({ liked: !exists, likes: s?.likes || 0 });
});

app.delete("/api/studies/:id", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  const s = await c.env.DB.prepare("SELECT owner_id FROM studies WHERE id = ?").bind(c.req.param("id")).first<{ owner_id: number }>();
  if (!s) return c.json({ error: "not found" }, 404);
  if (s.owner_id !== uid) return c.json({ error: "not your study" }, 403);
  await c.env.DB.prepare("DELETE FROM studies WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// study discussion comments
app.get("/api/studies/:id/comments", async (c) => {
  const uid = requireUser(c);
  const study = await c.env.DB.prepare("SELECT owner_id, visibility FROM studies WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!study) return c.json({ error: "not found" }, 404);
  if (study.visibility === "private" && study.owner_id !== uid) return c.json({ error: "private study" }, 403);
  const rows = await c.env.DB.prepare("SELECT id, author_name, body, created_at FROM study_comments WHERE study_id = ? ORDER BY created_at ASC LIMIT 200").bind(c.req.param("id")).all();
  return c.json({ comments: rows.results });
});

app.post("/api/studies/:id/comments", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to comment" }, 401);
  if (!(await rateOk(c, "studycomment", 30, 600000))) return tooMany(c);
  const id = c.req.param("id");
  const { body } = await c.req.json().catch(() => ({}));
  if (!body || !String(body).trim()) return c.json({ error: "comment body required" }, 400);
  if (String(body).length > 2000) return c.json({ error: "comment too long" }, 400);
  const study = await c.env.DB.prepare("SELECT owner_id, visibility FROM studies WHERE id = ?").bind(id).first<any>();
  if (!study) return c.json({ error: "not found" }, 404);
  if (study.visibility === "private" && study.owner_id !== uid) return c.json({ error: "private study" }, 403);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const ts = now();
  const res = await c.env.DB.prepare("INSERT INTO study_comments (study_id, author_id, author_name, body, created_at) VALUES (?,?,?,?,?)").bind(id, uid, u!.username, String(body).trim(), ts).run();
  return c.json({ id: res.meta.last_row_id, author_name: u!.username, body: String(body).trim(), created_at: ts }, 201);
});

// --- leaderboard ---
app.get("/api/leaderboard", async (c) => {
  const cat = c.req.query("category") || "blitz";
  const limit = clampInt(c.req.query("limit"), 1, 100, 50); // negative LIMIT in SQLite = unbounded
  const rows = await c.env.DB.prepare(
    // require >=5 games so a single provisional (high-RD) win can't top the board
    "SELECT u.username, u.country, u.title, r.rating, r.games FROM ratings r JOIN users u ON u.id = r.user_id WHERE r.category = ? AND r.games >= 5 ORDER BY r.rating DESC LIMIT ?"
  ).bind(cat, limit).all();
  return c.json({ category: cat, players: (rows.results as any[]).map((p, i) => ({ rank: i + 1, ...p, rating: Math.round(p.rating) })) });
});

// --- game persistence ---
// NOTE: client-posted games (e.g. vs-computer) are ALWAYS stored unrated. Rated
// updates happen ONLY inside the authoritative GameRoom (see do/GameRoom.ts) — a
// client can never move ratings by posting a result here.
app.post("/api/games", async (c) => {
  // Saving a game to a library requires sign-in. These rows are always unrated
  // (rated games are written authoritatively by the GameRoom DO, never here), and
  // an account can only ever attach its OWN id — never inject games into another
  // user's history — so player ids are clamped to the caller's uid.
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to save games" }, 401);
  if (!(await rateOk(c, "savegame", 60, 600000))) return tooMany(c); // 60 / 10min / IP
  const b = await c.req.json().catch(() => ({}));
  let { whiteId = null, blackId = null } = b;
  const { whiteName, blackName, result, termination = null, category = null, timeControl = null, pgn = null, fenFinal = null, ply = 0 } = b;
  if (!whiteName || !blackName || !["1-0", "0-1", "1/2-1/2"].includes(result)) return c.json({ error: "whiteName, blackName, valid result required" }, 400);
  // normalize each side to exactly the caller's uid or null (can't attach another id)
  whiteId = whiteId != null && Number(whiteId) === uid ? uid : null;
  blackId = blackId != null && Number(blackId) === uid ? uid : null;
  const clip = (s: any, n: number) => (s == null ? null : String(s).slice(0, n));
  // the caller's own side must carry their real username (no impersonating a famous
  // name on your own id); the OTHER side stays free-form (e.g. "Stockfish")
  const me = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const wName = whiteId === uid ? me!.username : clip(whiteName, 40);
  const bName = blackId === uid ? me!.username : clip(blackName, 40);

  const res = await c.env.DB.prepare(
    "INSERT INTO games (white_id, black_id, white_name, black_name, result, termination, category, time_control, rated, pgn, fen_final, ply, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)"
  ).bind(whiteId, blackId, wName, bName, result, clip(termination, 40), clip(category, 20), clip(timeControl, 20), clip(pgn, 20000), clip(fenFinal, 120), clampInt(ply, 0, 2000, 0), now()).run();

  return c.json({ id: res.meta.last_row_id, ratingDelta: null }, 201);
});

// --- puzzles ---
app.get("/api/puzzles/next", async (c) => {
  if (!(await rateOk(c, "puzzlenext", 120, 600000))) return tooMany(c);
  const target = clampInt(c.req.query("rating"), 400, 3500, 1200);
  // nearest by rating, light randomization among the closest few
  const rows = await c.env.DB.prepare("SELECT id, fen, moves, rating, themes FROM puzzles ORDER BY ABS(rating - ?) ASC LIMIT 8").bind(target).all();
  const list = rows.results as any[];
  if (!list.length) return c.json({ error: "no puzzles" }, 404);
  const pick = list[Math.floor(Math.random() * Math.min(4, list.length))];
  return c.json({ puzzle: { ...pick, themes: (pick.themes || "").split(" ").filter(Boolean) } });
});

// a randomized queue around a rating — for Storm/Racer/Streak rapid-fire modes
app.get("/api/puzzles/batch", async (c) => {
  if (!(await rateOk(c, "puzzlenext", 120, 600000))) return tooMany(c);
  const target = clampInt(c.req.query("rating"), 400, 3500, 1200);
  const n = clampInt(c.req.query("n"), 1, 60, 30);
  // random sample within a rating window so each session sees a fresh mix
  let rows = await c.env.DB.prepare("SELECT id, fen, moves, rating, themes FROM puzzles WHERE rating BETWEEN ? AND ? ORDER BY RANDOM() LIMIT ?").bind(target - 350, target + 350, n).all();
  // widen to the whole set if the band is too thin to fill the queue
  if ((rows.results as any[]).length < n) rows = await c.env.DB.prepare("SELECT id, fen, moves, rating, themes FROM puzzles ORDER BY RANDOM() LIMIT ?").bind(n).all();
  const puzzles = (rows.results as any[]).map((p) => ({ ...p, themes: (p.themes || "").split(" ").filter(Boolean) }));
  return c.json({ puzzles });
});

// the authed user's real puzzle stats (solved/accuracy + by-theme) — for the dashboard
app.get("/api/puzzles/stats", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ solved: 0, attempts: 0, byTheme: [] });
  const tot = await c.env.DB.prepare("SELECT COUNT(*) AS attempts, COALESCE(SUM(solved),0) AS solved FROM puzzle_attempts WHERE user_id = ?").bind(uid).first<any>();
  const rows = await c.env.DB.prepare("SELECT p.themes, a.solved FROM puzzle_attempts a JOIN puzzles p ON p.id = a.puzzle_id WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 2000").bind(uid).all();
  const tally: Record<string, { solved: number; total: number }> = {};
  for (const r of rows.results as any[]) {
    for (const th of String(r.themes || "").split(" ").filter(Boolean)) {
      const t = (tally[th] ||= { solved: 0, total: 0 });
      t.total++; if (r.solved) t.solved++;
    }
  }
  const byTheme = Object.entries(tally).map(([theme, v]) => ({ theme, solved: v.solved, total: v.total })).sort((a, b) => b.total - a.total).slice(0, 12);
  return c.json({ solved: tot?.solved || 0, attempts: tot?.attempts || 0, byTheme });
});

app.post("/api/puzzles/:id/attempt", async (c) => {
  if (!(await rateOk(c, "puzzle", 120, 600000))) return tooMany(c);
  const userId = c.get("userId");
  const puzzleId = c.req.param("id");
  const { solved, ms = null } = await c.req.json().catch(() => ({}));
  const cleanMs = ms == null ? null : Math.max(0, Math.min(3_600_000, Number(ms) || 0));
  const upd = await c.env.DB.prepare("UPDATE puzzles SET plays = plays + 1 WHERE id = ?").bind(puzzleId).run();
  if (userId && upd.meta.changes) {
    await c.env.DB.prepare("INSERT INTO puzzle_attempts (user_id, puzzle_id, solved, ms, created_at) VALUES (?,?,?,?,?)").bind(userId, puzzleId, solved ? 1 : 0, cleanMs, now()).run();
  }
  return c.json({ ok: true });
});

// --- avatars (R2) ---
app.put("/api/me/avatar", async (c) => {
  if (!c.env.R2) return c.json({ error: "avatar storage not enabled" }, 501);
  const userId = c.get("userId");
  if (!userId) return c.json({ error: "not authenticated" }, 401);
  if (!(await rateOk(c, "avatar", 10, 600000))) return tooMany(c);
  const ct = c.req.header("content-type") || "application/octet-stream";
  // raster only — SVG can carry script and would XSS when an avatar URL is opened directly
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(ct)) return c.json({ error: "avatar must be a JPEG, PNG, WebP or GIF image" }, 400);
  const declared = Number(c.req.header("content-length") || 0);
  if (declared > 1_000_000) return c.json({ error: "avatar too large (max 1MB)" }, 413);
  const body = await c.req.arrayBuffer();
  if (body.byteLength > 1_000_000) return c.json({ error: "avatar too large (max 1MB)" }, 413);
  const prev = await c.env.DB.prepare("SELECT avatar_key FROM users WHERE id = ?").bind(userId).first<{ avatar_key: string | null }>();
  const key = `avatars/${userId}-${Date.now()}`;
  await c.env.R2.put(key, body, { httpMetadata: { contentType: ct } });
  await c.env.DB.prepare("UPDATE users SET avatar_key = ? WHERE id = ?").bind(key, userId).run();
  // delete the prior object so repeated uploads don't orphan unbounded R2 storage
  if (prev?.avatar_key && prev.avatar_key !== key) { try { await c.env.R2.delete(prev.avatar_key); } catch {} }
  return c.json({ avatar_key: key });
});

app.get("/api/avatars/:id{.+}", async (c) => {
  if (!c.env.R2) return c.json({ error: "not found" }, 404);
  const obj = await c.env.R2.get(`avatars/${c.req.param("id")}`);
  if (!obj) return c.json({ error: "not found" }, 404);
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "image/png", "cache-control": "public, max-age=86400" } });
});

// --- matchmaking (Lobby DO) ---
function lobby(env: Env) {
  return env.LOBBY.get(env.LOBBY.idFromName("global"));
}
async function displayName(env: Env, userId: number | null): Promise<{ name: string; userId: number | null }> {
  if (userId) {
    const u = await env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(userId).first<{ username: string }>();
    if (u) return { name: u.username, userId };
  }
  return { name: "Guest-" + Math.random().toString(36).slice(2, 6), userId: null };
}

app.post("/api/lobby/seek", async (c) => {
  // live play is logged-in-only: seats are bound to the account, so a guest seek
  // would pair into a room it can never be seated in. Require auth here.
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to play online" }, 401);
  if (!(await rateOk(c, "seek", 30, 60000))) return tooMany(c); // 30 / min / IP
  const b = await c.req.json().catch(() => ({} as any));
  const { name, userId } = await displayName(c.env, uid);
  const res = await lobby(c.env).fetch("https://lobby/", { method: "POST", body: JSON.stringify({ action: "seek", tc: b.tc || "5+3", rated: !!b.rated, variant: typeof b.variant === "string" ? b.variant : "standard", name, userId }) });
  return new Response(res.body, { headers: { "content-type": "application/json" } });
});
app.get("/api/lobby/poll/:seekId", async (c) => {
  if (!(await rateOk(c, "lobbypoll", 120, 60000))) return tooMany(c); // every hit touches the one global Lobby DO
  const res = await lobby(c.env).fetch("https://lobby/", { method: "POST", body: JSON.stringify({ action: "poll", seekId: c.req.param("seekId") }) });
  return new Response(res.body, { headers: { "content-type": "application/json" } });
});
app.post("/api/lobby/cancel", async (c) => {
  if (!(await rateOk(c, "lobbycancel", 60, 60000))) return tooMany(c); // cancel always writes the global Lobby DO
  const b = await c.req.json().catch(() => ({} as any));
  await lobby(c.env).fetch("https://lobby/", { method: "POST", body: JSON.stringify({ action: "cancel", seekId: b.seekId }) });
  return c.json({ ok: true });
});

// --- import & analyze an external game (chess.com / lichess) ---
const algIdx = (a: string) => (8 - +a[1]) * 8 + (a.charCodeAt(0) - 97);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

app.get("/api/import/game", async (c) => {
  if (!(await rateOk(c, "import", 30, 600000))) return tooMany(c);
  const raw = (c.req.query("url") || "").trim();
  if (!raw) return c.json({ error: "url required" }, 400);

  try {
    // chess.com — fetch the callback, decode TCN, replay to a clean PGN
    const cc = raw.match(/chess\.com\/(?:[a-z]+\/)*(live|daily)\/(\d+)/i) || raw.match(/chess\.com\/.*?\/(\d{6,})/);
    if (raw.includes("chess.com")) {
      const type = cc && cc[1] && /live|daily/i.test(cc[1]) ? cc[1].toLowerCase() : "live";
      const id = cc ? cc[cc.length - 1] : raw.match(/(\d{6,})/)?.[1];
      if (!id) return c.json({ error: "could not find a game id in that chess.com link" }, 400);
      const res = await fetch(`https://www.chess.com/callback/${type}/game/${id}`, { headers: { "User-Agent": UA, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(8000) });
      if (!res.ok) return c.json({ error: `chess.com returned ${res.status}` }, 502);
      const data: any = await res.json();
      const g = data.game || {};
      const moves = decodeTcn(g.moveList || "");
      if (!moves.length) return c.json({ error: "no moves found for that game" }, 404);
      const game = new ChessGame();
      const sans: string[] = [];
      for (const m of moves) {
        const rec = game.move(algIdx(m.from), algIdx(m.to), m.promotion ? m.promotion.toUpperCase() : null);
        if (!rec) break;
        sans.push(rec.san);
      }
      const pgn = sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${s}` : s)).join(" ");
      const h = g.pgnHeaders || {};
      return c.json({ pgn, white: h.White || "White", black: h.Black || "Black", result: h.Result || "*", date: h.Date || "", site: "chess.com", url: raw, ply: sans.length });
    }

    // lichess — has a public PGN export
    const lc = raw.match(/lichess\.org\/(\w{8})/);
    if (lc) {
      const res = await fetch(`https://lichess.org/game/export/${lc[1]}?clocks=false&evals=false&literate=false`, { headers: { Accept: "application/x-chess-pgn", "User-Agent": UA }, redirect: "manual", signal: AbortSignal.timeout(8000) });
      if (!res.ok) return c.json({ error: `lichess returned ${res.status}` }, 502);
      const pgn = await res.text();
      const head = (k: string) => pgn.match(new RegExp(`\\[${k} "([^"]*)"`))?.[1] || "";
      return c.json({ pgn, white: head("White") || "White", black: head("Black") || "Black", result: head("Result") || "*", date: head("Date"), site: "lichess", url: raw });
    }

    return c.json({ error: "unsupported link — paste a chess.com or lichess game URL" }, 400);
  } catch (e: any) {
    return c.json({ error: "could not fetch that game" }, 502);
  }
});

// --- watch: list in-progress live games ---
app.get("/api/watch/live", async (c) => {
  // ignore stale rows from rooms that were evicted without a clean finish
  const cutoff = now() - 6 * 60 * 60 * 1000;
  const rows = await c.env.DB.prepare("SELECT id, white, black, tc, started_at FROM games_live WHERE started_at > ? ORDER BY started_at DESC LIMIT 50").bind(cutoff).all();
  return c.json({ games: rows.results });
});

// --- broadcasts (PGN relay) ---
app.get("/api/broadcasts", async (c) => {
  const rows = await c.env.DB.prepare("SELECT b.id, b.name, b.description, b.owner_name, b.created_at, (SELECT COUNT(*) FROM broadcast_games g WHERE g.broadcast_id = b.id) AS games FROM broadcasts b ORDER BY b.created_at DESC LIMIT 40").all();
  return c.json({ broadcasts: rows.results });
});

app.post("/api/broadcasts", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "broadcast", 10, 600000))) return tooMany(c);
  const { name, description = "" } = await c.req.json().catch(() => ({}));
  if (!name) return c.json({ error: "name required" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const res = await c.env.DB.prepare("INSERT INTO broadcasts (name, description, owner_id, owner_name, created_at) VALUES (?,?,?,?,?)").bind(String(name).slice(0, 120), String(description).slice(0, 2000), uid, u!.username, now()).run();
  return c.json({ id: res.meta.last_row_id }, 201);
});

app.get("/api/broadcasts/:id", async (c) => {
  const b = await c.env.DB.prepare("SELECT id, name, description, owner_id, owner_name, created_at FROM broadcasts WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!b) return c.json({ error: "not found" }, 404);
  const games = await c.env.DB.prepare("SELECT round, board_no, white, black, result, pgn, updated_at FROM broadcast_games WHERE broadcast_id = ? ORDER BY round ASC, board_no ASC").bind(b.id).all();
  return c.json({ broadcast: b, games: games.results });
});

// relay push: owner upserts a board's PGN
app.post("/api/broadcasts/:id/games", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  const b = await c.env.DB.prepare("SELECT owner_id FROM broadcasts WHERE id = ?").bind(c.req.param("id")).first<{ owner_id: number }>();
  if (!b) return c.json({ error: "not found" }, 404);
  if (b.owner_id !== uid) return c.json({ error: "not your broadcast" }, 403);
  const { round = 1, boardNo = 1, white = "?", black = "?", result = "*", pgn = "" } = await c.req.json().catch(() => ({}));
  const cleanResult = ["1-0", "0-1", "1/2-1/2", "*"].includes(result) ? result : "*";
  await c.env.DB.prepare(
    "INSERT INTO broadcast_games (broadcast_id, round, board_no, white, black, result, pgn, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(broadcast_id, round, board_no) DO UPDATE SET white=excluded.white, black=excluded.black, result=excluded.result, pgn=excluded.pgn, updated_at=excluded.updated_at"
  ).bind(c.req.param("id"), clampInt(round, 1, 1000, 1), clampInt(boardNo, 1, 1000, 1), String(white).slice(0, 60), String(black).slice(0, 60), cleanResult, String(pgn).slice(0, 20000), now()).run();
  return c.json({ ok: true });
});

// --- tournaments (arena) ---
function tStatus(t: { starts_at: number; duration_min: number }): "upcoming" | "active" | "finished" {
  const n = now();
  if (n < t.starts_at) return "upcoming";
  if (n < t.starts_at + t.duration_min * 60000) return "active";
  return "finished";
}
const arena = (env: Env, id: number | string) => env.ARENA.get(env.ARENA.idFromName("t:" + id));

app.get("/api/tournaments", async (c) => {
  const rows = await c.env.DB.prepare("SELECT id, name, creator_name, tc, variant, rated, starts_at, duration_min FROM tournaments ORDER BY starts_at DESC LIMIT 40").all();
  const tournaments = (rows.results as any[]).map((t) => ({ ...t, status: tStatus(t) }));
  return c.json({ tournaments });
});

app.post("/api/tournaments", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to create a tournament" }, 401);
  if (!(await rateOk(c, "tournament", 6, 600000))) return tooMany(c);
  const { name, tc = "3+2", variant = "standard", rated = true, startsInMin = 5, durationMin = 60 } = await c.req.json().catch(() => ({}));
  if (!name) return c.json({ error: "name required" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const starts = now() + clampInt(startsInMin, 0, 10080, 5) * 60000;
  const res = await c.env.DB.prepare("INSERT INTO tournaments (name, creator_id, creator_name, tc, variant, rated, starts_at, duration_min, created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(String(name).slice(0, 80), uid, u!.username, String(tc).slice(0, 12), ["standard"].includes(variant) ? variant : "standard", rated ? 1 : 0, starts, clampInt(durationMin, 5, 360, 60), now()).run();
  return c.json({ id: res.meta.last_row_id }, 201);
});

app.get("/api/tournaments/:id", async (c) => {
  const t = await c.env.DB.prepare("SELECT id, name, creator_name, tc, variant, rated, starts_at, duration_min FROM tournaments WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!t) return c.json({ error: "not found" }, 404);
  const players = await c.env.DB.prepare("SELECT name, score, games, streak FROM tournament_players WHERE tournament_id = ? ORDER BY score DESC, games ASC LIMIT 100").bind(t.id).all();
  const standings = (players.results as any[]).map((p, i) => ({ rank: i + 1, ...p }));
  return c.json({ tournament: { ...t, status: tStatus(t) }, standings });
});

app.post("/api/tournaments/:id/join", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in to join" }, 401);
  if (!(await rateOk(c, "tjoin", 30, 600000))) return tooMany(c);
  const id = c.req.param("id");
  const t = await c.env.DB.prepare("SELECT id, starts_at, duration_min FROM tournaments WHERE id = ?").bind(id).first<any>();
  if (!t) return c.json({ error: "not found" }, 404);
  if (tStatus(t) === "finished") return c.json({ error: "tournament has ended" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  await c.env.DB.prepare("INSERT OR IGNORE INTO tournament_players (tournament_id, user_id, name, joined_at) VALUES (?,?,?,?)").bind(id, uid, u!.username, now()).run();
  return c.json({ joined: true });
});

app.post("/api/tournaments/:id/pair", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "tpair", 30, 60000))) return tooMany(c); // 30 / min / account — cap repeated Arena mutations + D1 reads
  const id = c.req.param("id");
  const t = await c.env.DB.prepare("SELECT id, starts_at, duration_min, tc, rated FROM tournaments WHERE id = ?").bind(id).first<any>();
  if (!t || tStatus(t) !== "active") return c.json({ error: "tournament is not running" }, 400);
  const joined = await c.env.DB.prepare("SELECT 1 FROM tournament_players WHERE tournament_id = ? AND user_id = ?").bind(id, uid).first();
  if (!joined) return c.json({ error: "join the tournament first" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  // pass the tournament's authoritative tc/rated so the Arena can bind them into the room
  const res = await arena(c.env, id).fetch("https://arena/", { method: "POST", body: JSON.stringify({ action: "pair", tid: +id, uid, name: u!.username, tc: t.tc, rated: !!t.rated }) });
  return new Response(res.body, { headers: { "content-type": "application/json" } });
});

app.get("/api/tournaments/:id/pair/:seekId", async (c) => {
  if (!(await rateOk(c, "tpoll", 120, 60000))) return tooMany(c);
  const res = await arena(c.env, c.req.param("id")).fetch("https://arena/", { method: "POST", body: JSON.stringify({ action: "poll", seekId: c.req.param("seekId") }) });
  return new Response(res.body, { headers: { "content-type": "application/json" } });
});
// withdraw a tournament pairing seek (client calls on unmount) so the Arena queue
// doesn't leak entries for players who navigated away while "searching"
app.delete("/api/tournaments/:id/pair/:seekId", async (c) => {
  await arena(c.env, c.req.param("id")).fetch("https://arena/", { method: "POST", body: JSON.stringify({ action: "cancel", seekId: c.req.param("seekId") }) });
  return c.json({ ok: true });
});

// --- correspondence (async turn-based) ---
// Mirror a finished correspondence game into the `games` table so it shows in
// profile history (live games persist via the GameRoom DO; corr otherwise wouldn't).
async function recordCorrGame(db: D1Database, g: any, result: string, termination: string) {
  try {
    const moves = JSON.parse(g.moves || "[]");
    const gm = new ChessGame();
    for (const m of moves) gm.move(m.from, m.to, m.promo ? m.promo.toUpperCase() : null);
    const pgn = gm.history.map((h: any, i: number) => (i % 2 === 0 ? `${i / 2 + 1}. ${h.san}` : h.san)).join(" ");
    await db.prepare(
      "INSERT INTO games (white_id, black_id, white_name, black_name, result, termination, category, time_control, rated, pgn, fen_final, ply, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(g.white_id, g.black_id, g.white_name, g.black_name, result, termination, "classical", `${g.days_per_move}d`, g.rated ? 1 : 0, pgn, gm.fen(), moves.length, now()).run();
  } catch {}
}
const corrView = (g: any, uid: number | null) => {
  const myColor = g.white_id === uid ? "w" : g.black_id === uid ? "b" : null;
  return {
    id: g.id, white: g.white_name, black: g.black_name, fen: g.fen, turn: g.turn, status: g.status, result: g.result,
    daysPerMove: g.days_per_move, rated: !!g.rated, lastMoveAt: g.last_move_at, myColor, yourTurn: !!myColor && g.status === "active" && g.turn === myColor,
  };
};

app.post("/api/correspondence/new", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "corr", 20, 600000))) return tooMany(c);
  // cap concurrent open challenges per account so the table can't be flooded
  const open = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM corr_games WHERE creator_id = ? AND status = 'open'").bind(uid).first<{ n: number }>();
  if ((open?.n || 0) >= 10) return c.json({ error: "too many open challenges — accept or cancel one first" }, 429);
  const { daysPerMove = 3, rated = false, color = "random" } = await c.req.json().catch(() => ({}));
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const asWhite = color === "white" ? true : color === "black" ? false : Math.random() < 0.5;
  const ts = now();
  const res = await c.env.DB.prepare(
    "INSERT INTO corr_games (white_id, white_name, black_id, black_name, creator_id, fen, moves, turn, status, days_per_move, rated, last_move_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(asWhite ? uid : null, asWhite ? u!.username : null, asWhite ? null : uid, asWhite ? null : u!.username, uid, new ChessGame().fen(), "[]", "w", "open", clampInt(daysPerMove, 1, 14, 3), rated ? 1 : 0, ts, ts).run();
  return c.json({ id: res.meta.last_row_id }, 201);
});

app.get("/api/correspondence/open", async (c) => {
  const uid = requireUser(c);
  const rows = await c.env.DB.prepare("SELECT id, white_name, black_name, creator_id, days_per_move, rated, created_at FROM corr_games WHERE status = 'open' ORDER BY created_at DESC LIMIT 40").all();
  // expose a server-computed `mine` flag instead of the creator's internal id
  const games = (rows.results as any[]).map(({ creator_id, ...g }) => ({ ...g, mine: creator_id === uid }));
  return c.json({ games });
});

app.post("/api/correspondence/:id/accept", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "corr", 20, 600000))) return tooMany(c);
  const g = await c.env.DB.prepare("SELECT * FROM corr_games WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!g) return c.json({ error: "not found" }, 404);
  if (g.status !== "open") return c.json({ error: "already started" }, 400);
  if (g.creator_id === uid) return c.json({ error: "cannot accept your own challenge" }, 400);
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(uid).first<{ username: string }>();
  const fillWhite = g.white_id == null;
  // claim atomically: only the first acceptor of a still-open game wins the seat
  const res = await c.env.DB.prepare(`UPDATE corr_games SET ${fillWhite ? "white_id = ?, white_name = ?" : "black_id = ?, black_name = ?"}, status = 'active', last_move_at = ? WHERE id = ? AND status = 'open'`).bind(uid, u!.username, now(), g.id).run();
  if (!res.meta.changes) return c.json({ error: "already started" }, 409);
  return c.json({ id: g.id });
});

app.get("/api/correspondence", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ games: [] });
  const rows = await c.env.DB.prepare("SELECT * FROM corr_games WHERE (white_id = ? OR black_id = ?) AND status != 'open' ORDER BY last_move_at DESC LIMIT 60").bind(uid, uid).all();
  return c.json({ games: (rows.results as any[]).map((g) => corrView(g, uid)) });
});

app.get("/api/correspondence/:id", async (c) => {
  const uid = requireUser(c);
  const g = await c.env.DB.prepare("SELECT * FROM corr_games WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!g) return c.json({ error: "not found" }, 404);
  // open challenges are public; an in-progress/finished game's moves are visible
  // only to its two participants (otherwise a third party could engine-feed a player)
  if (g.status !== "open" && uid !== g.white_id && uid !== g.black_id) return c.json({ error: "not found" }, 404);
  return c.json({ game: corrView(g, uid), moves: JSON.parse(g.moves || "[]") });
});

app.post("/api/correspondence/:id/move", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "corr_move", 60, 600000))) return tooMany(c);
  const { from, to, promo = null } = await c.req.json().catch(() => ({}));
  const g = await c.env.DB.prepare("SELECT * FROM corr_games WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!g) return c.json({ error: "not found" }, 404);
  if (g.status !== "active") return c.json({ error: "game not active" }, 400);
  const myColor = g.white_id === uid ? "w" : g.black_id === uid ? "b" : null;
  if (!myColor) return c.json({ error: "not your game" }, 403);
  if (g.turn !== myColor) return c.json({ error: "not your turn" }, 400);

  // rebuild authoritative position from the stored move list and validate the move
  const moves = JSON.parse(g.moves || "[]");
  const game = new ChessGame();
  for (const m of moves) game.move(m.from, m.to, m.promo ? m.promo.toUpperCase() : null);
  const rec = game.move(from, to, promo ? String(promo).toUpperCase() : null);
  if (!rec) return c.json({ error: "illegal move" }, 400);
  moves.push({ from, to, promo: promo || null });

  let status = "active", result: string | null = null, termination: string | null = null;
  if (game.isCheckmate()) { status = "finished"; result = myColor === "w" ? "1-0" : "0-1"; termination = "checkmate"; }
  else if (game.isStalemate() || game.isInsufficient() || game.isThreefold() || game.isFiftyMove()) { status = "finished"; result = "1/2-1/2"; termination = "draw"; }
  // hard ply ceiling bounds the per-move O(n) replay cost (no real game reaches it)
  else if (moves.length >= 600) { status = "finished"; result = "1/2-1/2"; termination = "maxmoves"; }

  // CAS on status='active' so a move that lost the race to /resign or the cron
  // timeout settlement can't resurrect a finished game or double-apply its rating
  const upd = await c.env.DB.prepare("UPDATE corr_games SET fen = ?, moves = ?, turn = ?, status = ?, result = ?, termination = ?, last_move_at = ? WHERE id = ? AND status = 'active'")
    .bind(game.fen(), JSON.stringify(moves), game.turn, status, result, termination, now(), g.id).run();
  if (!upd.meta.changes) return c.json({ error: "game not active" }, 409);

  // on finish: record a games-table row (so it shows in history) and, if rated,
  // settle the rating under 'classical' — only this request, which provably flipped
  // the row, runs this
  let ratingDelta = null;
  if (status === "finished") {
    await recordCorrGame(c.env.DB, g, result!, termination!);
    if (g.rated && g.white_id && g.black_id) {
      try { ratingDelta = await applyRatings(c.env.DB, g.white_id, g.black_id, "classical", result!); } catch {}
    }
  }
  return c.json({ ok: true, san: rec.san, fen: game.fen(), status, result, ratingDelta });
});

// concede an active correspondence game (records the loss + settles rating)
app.post("/api/correspondence/:id/resign", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  if (!(await rateOk(c, "corr", 20, 600000))) return tooMany(c);
  const g = await c.env.DB.prepare("SELECT * FROM corr_games WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!g) return c.json({ error: "not found" }, 404);
  if (g.status !== "active") return c.json({ error: "game not active" }, 400);
  const myColor = g.white_id === uid ? "w" : g.black_id === uid ? "b" : null;
  if (!myColor) return c.json({ error: "not your game" }, 403);
  const result = myColor === "w" ? "0-1" : "1-0";
  const r = await c.env.DB.prepare("UPDATE corr_games SET status='finished', result=?, termination='resign', last_move_at=? WHERE id=? AND status='active'").bind(result, now(), g.id).run();
  if (!r.meta.changes) return c.json({ error: "game not active" }, 409);
  await recordCorrGame(c.env.DB, g, result, "resign");
  let ratingDelta = null;
  if (g.rated && g.white_id && g.black_id) { try { ratingDelta = await applyRatings(c.env.DB, g.white_id, g.black_id, "classical", result); } catch {} }
  return c.json({ ok: true, result, ratingDelta });
});

// withdraw an open challenge you created (before anyone accepts)
app.post("/api/correspondence/:id/cancel", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "sign in" }, 401);
  const r = await c.env.DB.prepare("DELETE FROM corr_games WHERE id = ? AND status = 'open' AND creator_id = ?").bind(c.req.param("id"), uid).run();
  if (!r.meta.changes) return c.json({ error: "cannot cancel (already accepted or not yours)" }, 409);
  return c.json({ ok: true });
});

// --- live game socket (GameRoom DO) ---
app.get("/api/game/:id/ws", async (c) => {
  if (!(await rateOk(c, "gamews", 60, 60000))) return tooMany(c); // bound connection churn / DO-spawn spray
  const url = new URL(c.req.url);
  // verify the session token (passed as a query param — browser WebSocket can't set headers)
  // and hand the GameRoom a TRUSTED uid the client cannot forge.
  const token = url.searchParams.get("token");
  let uid: number | null = null;
  if (token) {
    const row = await c.env.DB.prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?").bind(token).first<{ user_id: number; expires_at: number }>();
    if (row && row.expires_at > now()) uid = row.user_id;
  }
  // identity reaches the GameRoom ONLY as the verified uid; seats are bound to the
  // matchmaker's pairing record, so client-supplied role/name/rated/tid are ignored.
  url.searchParams.delete("token");
  url.searchParams.set("uid", uid != null ? String(uid) : "");
  const stub = c.env.GAME_ROOM.get(c.env.GAME_ROOM.idFromName(c.req.param("id")));
  return stub.fetch(new Request(url.toString(), c.req.raw));
});
app.get("/api/game/:id/state", async (c) => {
  if (!(await rateOk(c, "gamestate", 120, 60000))) return tooMany(c);
  const stub = c.env.GAME_ROOM.get(c.env.GAME_ROOM.idFromName(c.req.param("id")));
  return stub.fetch(new Request(`https://room/api/game/${c.req.param("id")}/state`));
});

// --- self-hosted observability ---
app.post("/api/clientlog", async (c) => {
  if (!(await rateOk(c, "clientlog", 40, 600000))) return c.json({ ok: true }); // drop if spammy
  const { message = "", stack = "", path = "" } = await c.req.json().catch(() => ({}));
  if (!message) return c.json({ ok: true });
  try {
    await c.env.DB.prepare("INSERT INTO error_log (ts, kind, message, stack, path, ua, user_id) VALUES (?,?,?,?,?,?,?)")
      .bind(now(), "client", String(message).slice(0, 500), String(stack).slice(0, 4000), String(path).slice(0, 200), (c.req.header("user-agent") || "").slice(0, 200), c.get("userId")).run();
  } catch {}
  return c.json({ ok: true });
});

app.get("/api/admin/errors", async (c) => {
  const uid = requireUser(c);
  if (!uid) return c.json({ error: "unauthorized" }, 401);
  const u = await c.env.DB.prepare("SELECT is_admin FROM users WHERE id = ?").bind(uid).first<{ is_admin: number }>();
  if (!u?.is_admin) return c.json({ error: "forbidden" }, 403);
  const kind = c.req.query("kind");
  const rows = await (kind
    ? c.env.DB.prepare("SELECT id, ts, kind, message, stack, path, method, ua, user_id FROM error_log WHERE kind = ? ORDER BY ts DESC LIMIT 200").bind(kind)
    : c.env.DB.prepare("SELECT id, ts, kind, message, stack, path, method, ua, user_id FROM error_log ORDER BY ts DESC LIMIT 200")).all();
  return c.json({ errors: rows.results });
});

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((err: any, c) => {
  console.error(err); // surfaces in `wrangler tail` + dashboard logs
  try {
    c.executionCtx.waitUntil(
      c.env.DB.prepare("INSERT INTO error_log (ts, kind, message, stack, path, method) VALUES (?,?,?,?,?,?)")
        .bind(now(), "server", String(err?.message || err).slice(0, 500), String(err?.stack || "").slice(0, 4000), new URL(c.req.url).pathname, c.req.method).run()
    );
  } catch {}
  return c.json({ error: "internal error" }, 500);
});

// --- scheduled maintenance (cron — see [triggers] in wrangler.toml) ---
async function handleScheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext) {
  const t = now();
  const DAY = 86400000;
  // each maintenance step is isolated so one failing query can't skip the rest of the tick
  const step = async (label: string, fn: () => Promise<void>) => {
    try { await fn(); }
    catch (e: any) { try { await env.DB.prepare("INSERT INTO error_log (kind, message, stack, path, ts) VALUES ('cron', ?, ?, ?, ?)").bind(String(e?.message || e).slice(0, 500), "", label, t).run(); } catch {} }
  };

  // retention + orphan cleanup — these tables only ever grow otherwise
  await step("cron:retention", async () => {
    await env.DB.prepare("DELETE FROM error_log WHERE ts < ?").bind(t - 30 * DAY).run();        // 30-day error-log retention
    await env.DB.prepare("DELETE FROM games_live WHERE started_at < ?").bind(t - 6 * 3600000).run(); // live rows orphaned by DO eviction
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(t).run();             // expired session rows
    await env.DB.prepare("DELETE FROM corr_games WHERE status = 'open' AND created_at < ?").bind(t - 14 * DAY).run(); // stale open challenges
    await env.DB.prepare("DELETE FROM tournaments WHERE starts_at + duration_min * 60000 < ?").bind(t - 30 * DAY).run(); // long-finished tournaments (players cascade)
  });

  // Correspondence timeout/forfeit: a player who stops moving past their per-move
  // window flags — the side to move loses. (Bounded per run; the rest settle next tick.)
  await step("cron:corr-timeout", async () => {
  const overdue = await env.DB.prepare(
    "SELECT * FROM corr_games WHERE status = 'active' AND last_move_at + days_per_move * 86400000 < ? LIMIT 200"
  ).bind(t).all();
  for (const g of (overdue.results as any[])) {
    const winner = g.turn === "w" ? "b" : "w"; // side on move ran out of time
    // FIDE: a flag is a DRAW if the opponent has insufficient material to mate
    const draw = winnerCannotMate(g.fen, winner);
    const result = draw ? "1/2-1/2" : winner === "w" ? "1-0" : "0-1";
    const termination = draw ? "timeout-insufficient" : "timeout";
    const r = await env.DB.prepare("UPDATE corr_games SET status='finished', result=?, termination=?, last_move_at=? WHERE id=? AND status='active'").bind(result, termination, t, g.id).run();
    if (r.meta.changes) {
      await recordCorrGame(env.DB, g, result, termination);
      if (g.rated && g.white_id && g.black_id) { try { await applyRatings(env.DB, g.white_id, g.black_id, "classical", result); } catch {} }
    }
  }
  });

  // Glicko-2 RD inflation for players idle >= 1 rating period (1 day): a returning
  // player should be treated as uncertain again (prevents low-RD sandbagging/lock-in).
  // Bounded (LIMIT) + batched so a large idle population can't exhaust the cron's
  // subrequest budget; the unprocessed tail (oldest first) settles on later ticks.
  await step("cron:rd-inflation", async () => {
  const stale = await env.DB.prepare(
    "SELECT user_id, category, rating, rd, vol, updated_at FROM ratings WHERE games > 0 AND rd < 350 AND updated_at < ? ORDER BY updated_at ASC LIMIT 500"
  ).bind(t - DAY).all();
  const updates = [];
  for (const r of (stale.results as any[])) {
    const periods = Math.floor((t - r.updated_at) / DAY);
    const inflated = inflateRD({ rating: r.rating, rd: r.rd, vol: r.vol }, periods);
    if (inflated.rd <= r.rd) continue;
    // guard on updated_at so a game finishing concurrently isn't clobbered
    updates.push(env.DB.prepare("UPDATE ratings SET rd = ?, updated_at = ? WHERE user_id = ? AND category = ? AND updated_at = ?").bind(inflated.rd, t, r.user_id, r.category, r.updated_at));
  }
  for (let i = 0; i < updates.length; i += 50) await env.DB.batch(updates.slice(i, i + 50));
  });
}

export { GameRoom } from "./do/GameRoom";
export { Lobby } from "./do/Lobby";
export { RateLimiter } from "./do/RateLimiter";
export { Arena } from "./do/Arena";
export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => app.fetch(req, env, ctx),
  scheduled: handleScheduled,
};
