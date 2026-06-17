#!/usr/bin/env bash
# Runs every integration suite against a worker already listening on :8787.
# (CI / local: start `wrangler dev --local --port 8787 --var RL_OFF:1` first.)
set -e
cd "$(dirname "$0")/.."
fail=0
for t in security integrity multiplayer durable community studies arena corr corr2 broadcasts; do
  echo "──────── $t ────────"
  node "test/$t.mjs" || fail=1
done
exit $fail
