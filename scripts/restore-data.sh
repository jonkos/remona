#!/usr/bin/env bash
# Restore a Remona data archive. Stop the server first.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
ARCHIVE="${1:-}"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Usage: scripts/restore-data.sh <remona-data-*.tar.gz>" >&2
  exit 1
fi
if ! tar -tzf "$ARCHIVE" >/dev/null 2>&1; then
  echo "Not a valid tar.gz archive: $ARCHIVE" >&2
  exit 1
fi
DATA_PARENT="$(cd "$(dirname "$DATA_DIR")" && pwd)"
DATA_BASE="$(basename "$DATA_DIR")"
if [ -d "$DATA_DIR" ]; then
  STAMP="$(date +%Y%m%d-%H%M%S)"
  mv "$DATA_DIR" "$DATA_DIR.before-restore-$STAMP"
  echo "Existing data moved to $DATA_DIR.before-restore-$STAMP"
fi
tar -xzf "$ARCHIVE" -C "$DATA_PARENT"
echo "Restored $ARCHIVE into $DATA_DIR"
