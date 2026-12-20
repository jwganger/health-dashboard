#!/usr/bin/env bash
# Nightly: snapshot the live DB into the OneDrive backup folder (BUILD_SPEC §1.3).
# Cron example (2:15am daily):  15 2 * * *  /home/piuser/health-dashboard/scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f config/.env ] && . config/.env; set +a
npx tsx app/backend/backup.ts
