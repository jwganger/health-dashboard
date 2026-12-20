#!/usr/bin/env bash
# Deploy from a Unix shell (macOS/Linux/WSL). Windows: use docs/DEPLOY.md instead.
#   ./scripts/deploy.sh piuser@<pi-lan-ip>
set -euo pipefail
HOST="${1:?usage: deploy.sh user@pi-host}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
echo ">> copying repo to ${HOST}:~/health-dashboard"
rsync -az --delete --exclude node_modules --exclude 'data/live/*.db*' "$HERE/" "$HOST:~/health-dashboard/"
echo ">> installing + testing on the Pi"
ssh "$HOST" 'cd ~/health-dashboard && npm install && npm test'
echo ">> done. start it:  ssh '"$HOST"' \"cd ~/health-dashboard && npm run dev\""
