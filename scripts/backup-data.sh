#!/usr/bin/env bash
# Back up Remona data (db.json, images, audio cache, voices, recordings, videos).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-10}"

if [ ! -d "$DATA_DIR" ]; then
  echo "Data directory not found: $DATA_DIR" >&2
  exit 1
fi
DATA_PARENT="$(cd "$(dirname "$DATA_DIR")" && pwd)"
DATA_BASE="$(basename "$DATA_DIR")"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/remona-data-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$DATA_PARENT" "$DATA_BASE"
tar -tzf "$ARCHIVE" >/dev/null
echo "Backup written: $ARCHIVE"
ls -lh "$ARCHIVE"
if [ -n "$BACKUP_KEEP" ] && [ "$BACKUP_KEEP" -gt 0 ]; then
  ls -1t "$BACKUP_DIR"/remona-data-*.tar.gz 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | while IFS= read -r old; do
    rm -f -- "$old"
    echo "Pruned old backup: $old"
  done
fi
