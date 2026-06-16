# OpenChess → Production Roadmap

Status: **deployed MVP** (client https://openchess.pages.dev, API https://openchess-api.sarvarbeksoporboyev8.workers.dev). Core engine, multiplayer, and API are test-verified; UI is unverified in a real browser. This doc sequences the work to make it safe to open to real users. Do milestones in order — each makes the app safer to expose than the last. Check items off as we go.

Legend: 🔴 blocker · 🟡 important · 🟢 polish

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
