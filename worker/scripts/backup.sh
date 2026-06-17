#!/usr/bin/env bash
# Disaster-recovery export of the production D1 database.
#
#   ./scripts/backup.sh            # writes a timestamped snapshot under backups/
#   ./scripts/backup.sh latest     # also refresh backups/openchess-backup.sql
#
# Restore (into a fresh/empty D1):
#   npx wrangler d1 execute openchess --remote --file=backups/<snapshot>.sql
#
# backups/ is gitignored — these contain user data; store snapshots off-box
# (R2, a private bucket, encrypted disk), never in the repo.
set -euo pipefail
cd "$(dirname "$0")/.."

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="backups/openchess-${stamp}.sql"
mkdir -p backups

echo "Exporting production D1 -> ${out}"
npx wrangler d1 export openchess --remote --output="${out}"

if [ "${1:-}" = "latest" ]; then
  cp "${out}" backups/openchess-backup.sql
  echo "Refreshed backups/openchess-backup.sql"
fi

echo "Done. Rows snapshot kept at ${out}"
