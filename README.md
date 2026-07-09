# OpenChess

OpenChess is a full-stack chess platform built with React, Vite, TypeScript, Cloudflare Workers, Durable Objects, and D1.

## Highlights

- Play against a local Stockfish WASM engine.
- Real-time online games backed by Cloudflare Durable Objects.
- Correspondence games, puzzles, studies, tournaments, broadcasts, and community pages.
- Server-authoritative ratings and game settlement.
- Worker-side auth, rate limiting, CORS allowlist, security headers, and migrations.
- Unit, integration, and Playwright e2e coverage.

## Tech Stack

- React + Vite + TypeScript
- Cloudflare Workers + Durable Objects + D1
- Vitest and Playwright
- Stockfish WASM

## Local Development

```bash
npm install
npm run dev
```

For backend development, configure Cloudflare bindings in `worker/wrangler.toml` and set local worker secrets through `.dev.vars`.

## Useful Commands

```bash
npm run build
npm run test
npm run test:e2e
```

## Notes

Production deployment details and hardening notes are documented in `PRODUCTION.md`.
