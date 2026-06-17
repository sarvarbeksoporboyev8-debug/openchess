# OpenChess → Production Roadmap

Status: **deployed MVP** (client https://openchess.pages.dev, API https://openchess-api.sarvarbeksoporboyev8.workers.dev). Core engine, multiplayer, and API are test-verified; UI is unverified in a real browser. This doc sequences the work to make it safe to open to real users. Do milestones in order — each makes the app safer to expose than the last. Check items off as we go.

Legend: 🔴 blocker · 🟡 important · 🟢 polish

---

## Security & production hardening pass — 2026-06-16

A focused audit + hardening pass. Verified the existing core is sound (PBKDF2 auth,
locked CORS allowlist, parameterized D1, server-authoritative move/rating logic,
full frontend CSP via `public/_headers`). Fixes applied in this pass:

- **Realtime seat integrity (was the one real cheat hole).** Live-game seats are now
  bound to the worker-verified session `uid`, not a client-supplied name. Guests can
  only spectate; nobody can take a seat another account holds; one account can't sit
  on both sides (anti self-play). The worker now passes a trusted username to the
  `GameRoom` (`index.ts` ws route) and strips any client-supplied identity.
  *Regression-tested:* `multiplayer.mjs` proves an outsider requesting an occupied
  seat is forced to spectator and their moves are ignored; `durable.mjs` proves
  reconnect resumes by uid.
- **API security headers.** Every API response now sends HSTS, `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a deny-by-default
  CSP with `frame-ancestors 'none'` (WebSocket upgrades untouched).
- **WS DoS guards.** `GameRoom` drops frames >2 KB before parsing and rate-limits each
  socket to ≤40 msgs/5 s.
- **`POST /api/games` hardened.** Now requires auth, can only attach the caller's own
  id (no injecting games into other users' histories), is always unrated, and bounds
  all fields (PGN ≤20 KB). It already could not move ratings.
- **Input floors.** Password min 8 (was 6) + max length; email format validated.
- **Avatar upload** restricted to raster types (no `image/svg+xml` script vector) with
  a Content-Length pre-check.
- **Frontend:** auto-logout on `401` (stale token cleared + `oc:unauthorized` event);
  production source maps disabled.
- **Tests:** new `security.mjs` suite (headers, CORS allowlist, auth gates, input
  floors); `vitest` scoped to unit tests so it no longer fails on the Playwright spec.
- **DR:** refreshed the prod D1 backup (now includes migration 0009) and added
  `worker/scripts/backup.sh` for repeatable timestamped exports.
- **CI/CD:** added a gated `deploy` job (manual `workflow_dispatch` from `main`, runs
  only after the full test job passes).

### Residual actions that require you (not code)

- [ ] 🔴 **Add the `CLOUDFLARE_API_TOKEN` GitHub secret** (Workers + Pages + D1 edit) to
  activate the gated deploy job. To make it auto-deploy on every push to `main`, add
  `push` to the `deploy` job's `if` in `.github/workflows/ci.yml`.
- [ ] 🟡 **Schedule backups.** Run `worker/scripts/backup.sh latest` on a cron (or the
  `/schedule` agent) and store snapshots off-box (R2/encrypted). `worker/backups/` is
  gitignored — never commit user data. Verify a restore once:
  `npx wrangler d1 execute openchess --remote --file=backups/<snapshot>.sql` into a scratch DB.
- [ ] 🟡 **Uptime + alerting.** Add an external uptime monitor on `/api/health` and a CF
  Logpush/notification on error spikes (`error_log` table + `/api/admin/errors`).
- [ ] 🟡 **Staging env.** Create a staging D1 + Worker and add `[env.staging]` to
  `worker/wrangler.toml` so migrations/deploys can be rehearsed before prod:
  `npx wrangler d1 create openchess-staging` then point an `env.staging` binding at it.
- [ ] 🟡 **Bootstrap an admin** to reach `/api/admin/errors`:
  `npx wrangler d1 execute openchess --remote --command "UPDATE users SET is_admin=1 WHERE username='<you>'"`.
- [ ] 🟢 **Anti-cheat for rated GA** (engine-correlation signals) — fine to defer for
  closed beta, blocker before opening *rated* play widely (see F3).

---

## Deep review + hardening pass 2 — 2026-06-17 (DEPLOYED)

A multi-agent deep review (41 confirmed findings, adversarially verified) drove a
second hardening batch, now live in prod (worker + pages, verified by the suite +
a prod end-to-end smoke). Shipped:

- **CRITICAL — client-controlled `rated`/`tid`/seat trust → authoritative pairing.**
  The Lobby/Arena now bind each game DO->DO at pairing time (`/init`: players, tc,
  rated, tid); the GameRoom no longer reads any of these from the client WS query
  and seats only the matchmaker-authorized uid per colour. Closes rated-farming,
  arena point-farming, and open-seat hijacking in one change. Game starts only when
  both authorized seats are connected.
- **HIGH** — logout now revokes Bearer sessions (not just the cookie); guest live
  play required-auth (closes the seat-binding regression that hung guest games);
  `isInsufficient()` is square-colour aware (no longer auto-draws K+2-opposite-bishop
  forced wins / KB-vs-KB opposite); Arena pair/poll handshake persisted to DO
  storage (survives eviction); `award()` gated on the tournament window + actual
  membership (no post-buzzer points, no crediting non-members). Lobby handshake
  persisted too.
- **MEDIUM/LOW** — login timing-oracle closed (constant-cost verify on missing
  user); study-like counter derived from row count (race-proof); correspondence
  accept made atomic (`WHERE status='open'` + changes check); correspondence game
  read gated to participants (IDOR); forum category clipped; broadcast result
  enum-validated; puzzle attempt rate-limited + `ms` clamped + existence-checked;
  correspondence `/move` + `/accept` rate-limited; promotion defaults to queen;
  WS client reconnect uses exponential backoff + jitter (no reconnect storm) and
  catches constructor throws; top-level React **ErrorBoundary** (no blank-screen on
  stale-chunk after deploy); `.gitignore` env patterns. Engine unit tests added for
  the insufficient-material + promotion fixes.

### Batch 3 — every remaining confirmed finding (DEPLOYED 2026-06-17)

- [x] 🟡 **`scheduled()` cron handler** (`[triggers] crons = ["17 * * * *"]`):
  `error_log` 30-day retention, `games_live` 6h orphan cleanup, expired-session
  deletion, + Glicko RD inflation. (`handleScheduled` in index.ts.)
- [x] 🟡 **Glicko-2 RD inflation** for players idle ≥1 rating period (`inflateRD` in
  glicko.ts, run from the cron) — returning players are uncertain again, killing
  low-RD sandbagging/lock-in.
- [x] 🟡 **Rating lost-update fixed** — each player's update applies independently
  against the opponent's game-time snapshot with optimistic-concurrency retry on
  `updated_at` (`applyOne` in ratings.ts); concurrent rated games can't clobber.
- [x] 🟡 **Case-insensitive username/email** — `COLLATE NOCASE` unique indexes
  (migration 0010) + NOCASE lookups; verified live (case-variant register → 409).
- [x] 🟢 **Leaderboard index** `(category, rating DESC)` + `error_log(kind, ts)`
  (migration 0010); **`decodeTcn`** out-of-board square guard; **import-fetch**
  `redirect:'manual'` + 8s timeout; **"sign out everywhere"** (`/api/auth/logout-all`).

### Two findings intentionally NOT changed (with rationale, not skips)

- **corr `/move` O(1)-from-fen**: rejected — loading from stored FEN would lose the
  repetition history `isThreefold()` needs, trading a correctness bug for a perf win.
  The DoS is instead mitigated by the rate limit added in batch 2 (60/10min).
- **Session sliding-window rotation**: the load-bearing gap (revoke a leaked token)
  is covered by Bearer-aware logout + `logout-all` + cron pruning of expired rows.
  Full rotation is a product/UX choice, deferred deliberately, not a security hole.

---

## Second deep audit + batch 4 — 2026-06-17 (DEPLOYED)

A second, deeper multi-agent audit (47 confirmed; 9 were regressions in batch 2/3)
focused on the shipped hardening diff, cross-DO concurrency, Glicko math, economic
abuse, and IDOR/PII. All confirmed findings fixed + deployed (worker `b36fd31a`,
migrations 0010+0011, 10 test suites + prod smoke green). Highlights:

- **DO lifecycle / cost (HIGH):** cap 500 sockets/room + per-IP rate limit on
  `/ws`+`/state`; never-paired gameIds 404 instead of minting permanent DO storage;
  spectator connects no longer write storage; rooms self-clean storage 1h after end;
  paired-but-no-show games abort after 60s (waiting-phase alarm).
- **Correspondence completeness (HIGH):** cron timeout/forfeit settlement (a player
  who stops moving now flags); `/resign` + `/cancel` routes; per-account open-game
  cap; 600-ply ceiling; cron reaps stale open challenges + long-finished tournaments.
- **Regressions fixed:** cron RD-inflation was an unbounded per-row loop → now
  LIMIT-bounded + batched + indexed; `applyOne` no longer silently drops a result
  (logs CAS exhaustion, dead NULL branch removed); 401 auto-logout no longer fires
  on a wrong-password login; both-players-disconnect ends as a draw (was crediting
  the last to leave); seated-player-demoted-to-spectator now honoured client-side
  (OnlineGame reads the server role, not the URL).
- **Integrity / anti-farming:** instant (<2-ply) resigns abort UNRATED; Arena
  anti-rematch (prefer a fresh opponent); coin-flip colour (no always-White-to-waiter);
  leaderboard requires ≥5 games (no provisional #1); `end()`/persist awaited (rating
  + arena writes are eviction-safe).
- **Info/authz/validation:** `is_admin` no longer leaked on the public profile;
  study-like gated on visibility (IDOR); open-list exposes `mine` not `creator_id`;
  `POST /api/games` forces the caller's real name on their own side; finite-int
  coercion everywhere (no NaN→D1 / negative-LIMIT); `Cache-Control: no-store` on API.

### Intentionally NOT changed (rationale, not skips)

- **corr `/move` O(1)-from-fen:** keeps full replay — needed for threefold; bounded
  now by the 600-ply cap + rate limit.
- **Rating CAS version column (ABA on same-ms double-write):** timestamp CAS retained;
  the same-millisecond two-games-per-player race is vanishingly rare and self-logs.
- **Full collusion/Sybil resistance (two consenting accounts farming rating):**
  friction is now high (ply-abort, anti-rematch, ≥5-game leaderboard, per-account
  caps) but complete resistance requires the engine-correlation anti-cheat (F3) — a
  documented GA-gate, not closeable with a few lines.
- **avatar CSP img-src / style-src 'unsafe-inline' / GET-poll-consumes:** latent or
  inherent to the current architecture; documented, no live impact.

---

## Third deep audit + batch 5 — 2026-06-17 (DEPLOYED)

A third multi-agent audit (38 confirmed; **10 were regressions in batch 4**, proving each
large batch needs its own re-audit). **Engine verified correct via perft at depth**
(start d5=4,865,609; Kiwipete d4=4,085,603; endgame d4=43,238; castling/en-passant/
promotion/FEN all correct) — no move-legality cheat vector. All confirmed fixed +
deployed (worker `87928ca5`, 10 suites + unit + prod smoke green).

Batch-4 regressions fixed:
- the one missed `await this.end()` (inline flag-fall on a move) — now awaited.
- corr `/move` lacked the `AND status='active'` CAS guard → could resurrect a finished
  game and double-rate it; now CAS-guarded + rating gated on rows-changed.
- abort floor only caught decisive <2-ply results → instant *draws* still rated/scored;
  now aborts any <2-ply result (kills instant-draw arena farming).
- unrated lobby `/poll` + `/cancel` (hit the global Lobby DO) → rate-limited.
- Arena queue/pending/lastOpp leaked on navigate-away (batch-4 persistence made it
  durable) → added a DELETE pair-cancel route + client cancel-on-unmount + a 15-min
  TTL sweep alarm.

Other confirmed fixes:
- `ai.ts` cached a rejected Stockfish promise forever (one transient load failure killed
  the engine for the session) → resets on failure + retries, 15s timeout, worker terminated.
- finished correspondence games never wrote a `games` row (invisible in history) → now
  recorded on move/resign/timeout.
- correspondence timeout was always decisive → now a draw when the winner has insufficient
  mating material (FIDE).
- rate-limit gaps closed (`tpair`/`tpoll`/avatar) and `rateOk` now **fails closed** for
  login/register; avatar upload deletes the prior R2 object (no orphan growth).
- finite-int clamp completed on all GET `limit` params (`?limit=-1` no longer dumps the
  table), broadcast round/boardNo, tournament tc/variant.
- Analysis page: bulk pass snapshots mover colours + `try/finally` (no permanent button
  wedge) + cancel-on-unmount; eval debounce cleared on unmount.
- corr `/resign` + `/cancel` wired into the UI (Resign button, Cancel for own challenges)
  with error toasts; dead `stockfish`/`stockfish.js` deps removed; dead client `isAdmin`
  field removed.

### Intentionally NOT changed (rationale)

- **wrangler 3.x bundled CVEs (undici/ws/esbuild):** dev/CI-only (never in the deployed
  Workers runtime); `npm audit --omit=dev` is clean. Fixing needs the breaking wrangler 4
  upgrade — a separate maintenance task, not a blind `audit fix --force`.
- **compatibility_date (2024-09-23):** conservative forward-pin; bump on a maintenance
  pass with preview testing, not blind.
- **Mass account creation (no CAPTCHA / email verification):** register is rate-limited
  per IP; full Sybil resistance = the anti-cheat/abuse track (F3), a product decision.
- **migration 0009 ADD COLUMN not idempotent standalone:** harmless — `d1_migrations`
  tracking prevents re-run.

---

## Milestone A — Integrity & safety (must do before any public exposure)
Goal: no one can cheat ratings, no abuse vectors, locked-down surface.

- [ ] 🔴 **A1. Rated-rating integrity.** Ratings must be updated ONLY by the authoritative `GameRoom` on game end — never by a client `POST /api/games`. Change `/api/games` to persist client-reported games as **unrated only** (vs-bot/casual). Move rated Glicko updates into `GameRoom.end()` (wire the `rated` flag through matchmaking → room). *Verify:* a client POST with `rated:true` does not move ratings; an online rated game does, via the room.
- [ ] 🔴 **A2. Lock CORS.** Replace origin-reflect-any with an allowlist (`https://openchess.pages.dev` + localhost dev). *Verify:* a curl with a foreign `Origin` is not granted `Access-Control-Allow-Credentials`.
- [ ] 🔴 **A3. Rate limiting.** Per-IP limits on `register`/`login` (brute-force) and `lobby/seek` (spam) via a small `RateLimiter` DO or KV counters. *Verify:* N rapid requests → 429.
- [ ] 🔴 **A4. Rotate deploy secret.** The pasted API token is in shell history — rotate it; store as `wrangler secret` / CI secret; never inline again.
- [ ] 🟡 **A5. Input hardening.** Validate/escape all endpoint inputs (lengths, types, enums); cap chat length (done) and message rates.

## Milestone B — Browser verification & UX correctness
Goal: confirm every screen actually works for a human; lock it with automated e2e.

- [ ] 🔴 **B1. Manual click-through** (you, or a connected browser MCP): all 15 pages render; play vs computer to mate; solve a puzzle (each mode); run an analysis (eval bar/arrow/PGN import); online play in two tabs (matchmake → moves → resign); spectate from Watch. I fix everything found.
- [ ] 🟡 **B2. Playwright e2e** across all routes + key flows (login, vs-computer mate, puzzle solve, online matchmake+play, spectate). Runs headless in CI.
- [ ] 🟢 **B3. Mobile/responsive pass** at real viewport widths; touch drag on boards.

## Milestone C — Real-time robustness & durability
Goal: live games survive infrastructure events and bad actors.

- [ ] 🔴 **C1. Durable game state.** Persist `GameRoom` state to DO storage so eviction/restart doesn't lose a game; rehydrate on wake. Client auto-reconnects the WebSocket and re-syncs.
- [ ] 🟡 **C2. Disconnect / abandonment.** Grace timer + resign-on-timeout when a player drops; clean up stale `games_live` rows and orphaned seeks (alarm-based sweep).
- [ ] 🟡 **C3. Rated online games end-to-end** (depends on A1): rated flag → matchmaking → room → Glicko on end → rating-delta shown to both players; persisted game is rated.
- [ ] 🟡 **C4. Matchmaking quality.** Rating-band pairing, cancel/timeout, all advertised time controls, "X in pool" real counts.

## Milestone D — Engine strength (Stockfish)
Goal: real engine for vs-computer levels and analysis.

- [ ] 🟡 **D1. Wire Stockfish WASM** behind the existing `ai.ts` `bestMove/evaluate` API (no page changes). Plan: SF single build hosted on Pages + the NNUE net on **R2** (needs R2 perms — see F-avatars), lazy-loaded and cached; fall back to negamax if it fails to load. Map difficulty levels to skill/depth. *Verify:* analysis eval matches a known position; vs-computer plays meaningfully stronger at high levels.

## Milestone E — Social features (make the mock pages real)
Goal: Tournaments/Studies/Broadcasts/Community/Correspondence are functional, not sample data.

- [ ] 🟡 **E1. Community** — D1 forum (threads/posts), follows; wire the ported UI.
- [ ] 🟡 **E2. Studies** — D1 + R2 PGN chapters, create/edit/share, visibility.
- [ ] 🟡 **E3. Tournaments** — `Arena` DO (pairing + live standings), join/berserk, persist results + rating.
- [ ] 🟢 **E4. Broadcasts** — PGN relay ingestion + multi-board viewer.
- [ ] 🟡 **E5. Correspondence** — turn-based D1-backed games + "your move" inbox + email nudges.

## Milestone F — Accounts & trust
Goal: real account lifecycle and anti-abuse.

- [ ] 🟡 **F1. Email flows** — verification + password reset via Resend (provider you already use). Needs a verified sender domain.
- [ ] 🟡 **F2. R2 + avatars + server-side settings.** Add R2 perms to the token, create the bucket, enable avatar upload; persist Settings to the server (currently localStorage).
- [ ] 🟡 **F3. Anti-cheat / moderation** — basic engine-correlation signals on rated games, report/flag, account-age gates on rated play, ban tooling.

## Milestone G — Production hardening & ops
Goal: observability, performance, CI/CD, legal, scale.

- [ ] 🟡 **G1. Code-split** routes (lazy load) — fix the 507 KB single-chunk warning; perf budget.
- [ ] 🟡 **G2. Observability** — structured logs, error tracking (Sentry or CF), uptime check on `/api/health`.
- [ ] 🟡 **G3. CI/CD** — run engine + multiplayer + Playwright tests on push; gated auto-deploy using stored secrets; preview deploys per PR.
- [ ] 🟢 **G4. Custom domain** + TLS, security headers (CSP), HSTS; review cookie/secret handling.
- [ ] 🟡 **G5. Data** — D1 backups, retention policy; review DO/Workers limits; decide if Workers **Paid** plan is needed for DO durability/scale.
- [ ] 🟢 **G6. Legal** — Terms, Privacy, content/conduct policy; cookie/consent if EU traffic.
- [ ] 🟢 **G7. Load/soak test** concurrent rooms + matchmaking.

## Milestone H — Launch
- [ ] 🟢 **H1. Closed beta** (invite list) → triage feedback → fix.
- [ ] 🟢 **H2. GA** — open registration, announce, monitor.

---

### Suggested execution order
A (all 🔴) → B1 (your click-through, in parallel) → C1–C3 → D1 → E1/E2/E5 → F → G → H.
A + B + C are the real "safe to open it up" line. D/E/F/G deepen it; H ships it.
