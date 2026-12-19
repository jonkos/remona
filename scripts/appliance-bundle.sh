#!/usr/bin/env bash
# Build a self-contained Remona appliance tarball for a private/offline host.
#
#   bash scripts/appliance-bundle.sh                  # app + node_modules + models (if present)
#   bash scripts/appliance-bundle.sh --no-models      # skip models (download/copy separately)
#   bash scripts/appliance-bundle.sh --with-wheels    # also cache Python TTS wheels (needs network now)
#   bash scripts/appliance-bundle.sh --out DIR
#
# The tarball is written to DIR (default: dist-appliance). Extract it on the
# target host, set /etc/remona/remona.env from deploy/remona.env.example, then:
#   sudo systemctl enable --now remona
# or run:  REMONA_OFFLINE=on bash scripts/local-ai.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${APPLIANCE_OUT_DIR:-$ROOT/dist-appliance}"
WITH_MODELS=1
WITH_NODE_MODULES=1
WITH_WHEELS=0

while [ $# -gt 0 ]; do
  case "$1" in
    --no-models) WITH_MODELS=0 ;;
    --no-node-modules) WITH_NODE_MODULES=0 ;;
    --with-wheels) WITH_WHEELS=1 ;;
    --out)
      shift
      OUT="${1:?--out needs a directory}"
      ;;
    -h|--help)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
  shift
done

VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo 0.0.0)"
NAME="remona-appliance-$VERSION"
STAGE="$OUT/$NAME"
TARBALL="$OUT/$NAME.tar.gz"

echo "Building Remona..."
(cd "$ROOT" && pnpm build)

rm -rf "$STAGE"
mkdir -p "$STAGE/scripts" "$STAGE/docs" "$STAGE/deploy" "$STAGE/extension" "$STAGE/showcase" "$STAGE/web"

cp -a "$ROOT/dist" "$STAGE/dist"
cp -a "$ROOT/web/dist" "$STAGE/web/dist"
for f in package.json pnpm-lock.yaml pnpm-workspace.yaml LICENSE README.md .env.example; do
  [ -e "$ROOT/$f" ] && cp -a "$ROOT/$f" "$STAGE/$f"
done
for f in local-ai.sh setup-tts.sh kokoro_tts.py tts_worker.py self-check.mjs appliance-check.sh appliance-bundle.sh backup-data.sh restore-data.sh; do
  [ -e "$ROOT/scripts/$f" ] && cp -a "$ROOT/scripts/$f" "$STAGE/scripts/$f"
done
cp -a "$ROOT/docs/." "$STAGE/docs/"
cp -a "$ROOT/deploy/." "$STAGE/deploy/"
[ -d "$ROOT/extension" ] && cp -a "$ROOT/extension/." "$STAGE/extension/"
[ -d "$ROOT/showcase" ] && cp -a "$ROOT/showcase/." "$STAGE/showcase/"

if [ "$WITH_NODE_MODULES" = "1" ]; then
  echo "Copying node_modules..."
  cp -a "$ROOT/node_modules" "$STAGE/node_modules"
fi

if [ "$WITH_MODELS" = "1" ] && [ -d "$ROOT/models" ]; then
  echo "Copying local models (Kokoro/Piper/ZipVoice if present)..."
  cp -a "$ROOT/models" "$STAGE/models"
fi

if [ "$WITH_WHEELS" = "1" ]; then
  echo "Caching Python TTS wheels (this needs network on the build machine)..."
  mkdir -p "$STAGE/wheels"
  python3 -m pip download -d "$STAGE/wheels" piper-tts kokoro-onnx soundfile
fi

cat > "$STAGE/APPLIANCE-README.txt" <<'EOF'
Remona private appliance bundle
================================
1. Copy this directory to the target host (recommended: /opt/remona).
2. Install Node.js 22+, Chromium, ffmpeg and (optional) qrencode.
3. Copy deploy/remona.env.example to /etc/remona/remona.env and edit paths/URLs.
4. If models/ is missing, copy Kokoro/Piper/Whisper/GGUF files into models/ or set env paths.
   If wheels/ is included: python3 -m venv .venv-tts && .venv-tts/bin/pip install --no-index --find-links wheels piper-tts kokoro-onnx soundfile
5. Install deploy/remona.service into /etc/systemd/system/ and run:
      sudo systemctl daemon-reload && sudo systemctl enable --now remona
   Or run directly: REMONA_OFFLINE=on bash scripts/local-ai.sh
6. Verify: bash scripts/appliance-check.sh
   The service/tool reads REMONA_OFFLINE=on and never calls cloud LLM, TTS, CRM, email or billing APIs.
EOF

( cd "$STAGE" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )

{
  echo "name=$NAME"
  echo "version=$VERSION"
  echo "built_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "includes_models=$WITH_MODELS"
  echo "includes_node_modules=$WITH_NODE_MODULES"
  echo "includes_tts_wheels=$WITH_WHEELS"
  echo "node=$(node --version 2>/dev/null || echo unknown)"
  echo "files=$(find "$STAGE" -type f | wc -l | tr -d ' ')"
  echo "checksums=SHA256SUMS"
} > "$STAGE/MANIFEST.txt"

mkdir -p "$OUT"
echo "Packing $TARBALL..."
tar -czf "$TARBALL" -C "$OUT" "$NAME"
echo "Bundle ready: $TARBALL"
echo "Extract on the target with: tar -xzf $(basename "$TARBALL") -C /opt"
echo "Then follow APPLIANCE-README.txt inside."
