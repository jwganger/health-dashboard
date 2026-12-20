#!/usr/bin/env bash
# Rebuild the live DB from a OneDrive backup. No arg = restore the latest.
#   ./scripts/restore.sh                       # latest
#   ./scripts/restore.sh /path/to/health-YYYYMMDD-HHMM.db
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f config/.env ] && . config/.env; set +a
npx tsx app/backend/restore.ts "${1:-}"
