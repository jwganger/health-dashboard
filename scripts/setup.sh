#!/usr/bin/env bash
# setup.sh — stand up one install on a fresh Pi (one-command goal).
# BUILD_SPEC §8.1 / §8.4 slice 2+. Reads config/.env, installs deps, builds the
# app, creates the empty SQLite DB in DATA_DIR, and starts the service on PORT.
#
# STATUS: STUB. Not yet implemented — implementation lands after the Pi is
# confirmed reachable (SETUP_GUIDE gate). Per BUILD_SPEC §0, a stub must not
# pretend to succeed.
set -euo pipefail

echo "setup.sh is not implemented yet (BUILD_SPEC §8.4 slice 2)." >&2
echo "Complete docs/SETUP_GUIDE.md first, then build the skeleton slice." >&2
exit 1
