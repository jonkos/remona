#!/usr/bin/env bash
# Verify a private/offline Remona appliance: builds, browser, ffmpeg, local models
# and a writable data directory. Exits non-zero only for required prerequisites.
set -euo pipefail
cd "$(dirname "$0")/.."
export REMONA_OFFLINE="${REMONA_OFFLINE:-on}"
exec node scripts/self-check.mjs --offline --appliance "$@"
