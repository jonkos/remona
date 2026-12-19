#!/usr/bin/env bash
# Installs the local open-source neural voices used by Remona.
# No API keys, no cloud. Audio stays on this machine.
#   English: Kokoro-82M (Apache-2.0, ONNX) — default / recommended voice
#   Serbian: Piper sr_RS-serbski_institut-medium (fallback; better Serbian cloning via ZipVoice planned)
set -euo pipefail
cd "$(dirname "$0")/.."

OFFLINE=0
if [ "${1:-}" = "--offline" ]; then OFFLINE=1; fi
if [ "${REMONA_OFFLINE:-}" = "1" ] || [ "${REMONA_OFFLINE:-}" = "true" ] || [ "${REMONA_OFFLINE:-}" = "on" ] || [ "${REMONA_OFFLINE:-}" = "yes" ]; then OFFLINE=1; fi

fetch() {
  url="$1"
  dest="$2"
  if [ "$OFFLINE" = "1" ]; then
    echo "Offline mode: missing $dest and network downloads are disabled. Copy the model file into place (or bundle it with models/)." >&2
    exit 1
  fi
  curl -fL --retry 2 -o "$dest" "$url"
}

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required" >&2
  exit 1
fi
if ! command -v espeak-ng >/dev/null 2>&1 && ! command -v espeak >/dev/null 2>&1; then
  echo "Warning: espeak-ng not found. Install it (e.g. sudo apt-get install espeak-ng)." >&2
fi

if [ ! -x .venv-tts/bin/python ]; then
  python3 -m venv .venv-tts
  .venv-tts/bin/pip install --upgrade pip >/dev/null
fi

# Piper (Serbian) + Kokoro ONNX (English)
if [ ! -x .venv-tts/bin/piper ] || ! .venv-tts/bin/python -c 'import kokoro_onnx, soundfile' >/dev/null 2>&1; then
  if [ "$OFFLINE" = "1" ]; then
    if [ -d wheels ]; then
      .venv-tts/bin/pip install --no-index --find-links wheels piper-tts kokoro-onnx soundfile
    else
      echo "Offline mode: local TTS runtime is missing. Bundle wheels/ (scripts/appliance-bundle.sh --with-wheels) or install piper-tts kokoro-onnx soundfile in .venv-tts." >&2
      exit 1
    fi
  else
    .venv-tts/bin/pip install piper-tts kokoro-onnx soundfile
  fi
fi

mkdir -p models/piper models/kokoro

# Serbian Piper voice
SR_MODEL=models/piper/sr_RS-serbski_institut-medium.onnx
if [ ! -f "$SR_MODEL" ]; then
  echo "Downloading Serbian Piper voice (rhasspy/piper-voices, ~77 MB; voice dataset is CC-BY-NC-SA 4.0 — see THIRD_PARTY_NOTICES.md)…"
  fetch 'https://huggingface.co/rhasspy/piper-voices/resolve/main/sr/sr_RS/serbski_institut/medium/sr_RS-serbski_institut-medium.onnx' "$SR_MODEL"
  if [ "$OFFLINE" = "1" ] && [ ! -f "$SR_MODEL.json" ]; then
    echo "Offline mode: missing $SR_MODEL.json" >&2
    exit 1
  fi
  fetch 'https://huggingface.co/rhasspy/piper-voices/resolve/main/sr/sr_RS/serbski_institut/medium/sr_RS-serbski_institut-medium.onnx.json' "$SR_MODEL.json"
else
  echo "Serbian Piper voice already present."
fi

# English Kokoro voice (Apache-2.0). af_heart is a natural female English voice.
KOKORO_MODEL=models/kokoro/kokoro-v1.0.onnx
KOKORO_VOICES=models/kokoro/voices-v1.0.bin
if [ ! -f "$KOKORO_MODEL" ]; then
  echo "Downloading Kokoro-82M English model (Apache-2.0, ~310 MB)…"
  fetch 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx' "$KOKORO_MODEL"
fi
if [ ! -f "$KOKORO_VOICES" ]; then
  echo "Downloading Kokoro voices (~27 MB)…"
  fetch 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin' "$KOKORO_VOICES"
fi

echo "Local TTS ready."
echo "  English (Kokoro): $(pwd)/$KOKORO_MODEL (voice TTS_ENGLISH_VOICE=af_heart)"
echo "  Serbian (Piper):  $(pwd)/$SR_MODEL"
echo "  Python venv:      $(pwd)/.venv-tts"
