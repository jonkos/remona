#!/usr/bin/env bash
# Start the local Remona stack: llama.cpp (LLM), whisper.cpp (STT) and Remona
# (which serves Kokoro/Piper TTS itself; setup-tts.sh is run automatically if
# the local voices are missing).
#
# Env:
#   LLAMA_CPP_DIR     default $HOME/projekti/llama.cpp
#   LLM_MODEL_PATH    default $LLAMA_CPP_DIR/models/Qwen2.5-3B-Instruct-Q4_K_M.gguf
#   LOCAL_LLM_PORT    default 8093
#   LOCAL_LLM_THREADS default 8
#   LLM_MODEL         default qwen2.5-3b-instruct (served alias)
#   WHISPER_BIN       default $HOME/src/whisper.cpp/build/bin/whisper-server
#   WHISPER_MODEL     default $HOME/.local/share/sveska/models/ggml-small-q5_1.bin
#   WHISPER_PORT      default 8087
#   WHISPER_THREADS   default 8
#   REMONA_STACK_AUTO_SETUP_TTS  default on (run scripts/setup-tts.sh when voices are missing)
#   REMONA_PORT / OPENDEMO_PORT  default 8787
#   plus any Remona env (DATA_DIR, PUBLIC_URL, TTS_ENGLISH_VOICE, ...)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LLAMA_DIR="${LLAMA_CPP_DIR:-$HOME/projekti/llama.cpp}"
MODEL_PATH="${LLM_MODEL_PATH:-$LLAMA_DIR/models/Qwen2.5-3B-Instruct-Q4_K_M.gguf}"
LLM_PORT="${LOCAL_LLM_PORT:-8093}"
LLM_MODEL="${LLM_MODEL:-qwen2.5-3b-instruct}"
THREADS="${LOCAL_LLM_THREADS:-8}"
WHISPER_BIN="${WHISPER_BIN:-$HOME/src/whisper.cpp/build/bin/whisper-server}"
WHISPER_MODEL="${WHISPER_MODEL:-$HOME/.local/share/sveska/models/ggml-small-q5_1.bin}"
WHISPER_PORT="${WHISPER_PORT:-8087}"
WHISPER_THREADS="${WHISPER_THREADS:-8}"
PORT="${REMONA_PORT:-${OPENDEMO_PORT:-8787}}"

# Private appliance mode by default: no cloud LLM/TTS/CRM/email/billing egress.
export REMONA_OFFLINE="${REMONA_OFFLINE:-on}"

# Local TTS (Kokoro/Piper) runs inside Remona. If voices are missing, set them up.
if [ "${REMONA_STACK_AUTO_SETUP_TTS:-on}" != "off" ] && { [ ! -f "$ROOT/models/kokoro/kokoro-v1.0.onnx" ] || [ ! -f "$ROOT/models/piper/sr_RS-serbski_institut-medium.onnx" ]; }; then
  echo "Local TTS voices missing — running scripts/setup-tts.sh..."
  REMONA_OFFLINE="$REMONA_OFFLINE" bash "$ROOT/scripts/setup-tts.sh"
fi

# whisper.cpp server for local STT (optional: Remona falls back to browser speech).
if curl -fsS -m 1 "http://127.0.0.1:$WHISPER_PORT/health" >/dev/null 2>&1 || curl -fsS -m 1 "http://127.0.0.1:$WHISPER_PORT/" >/dev/null 2>&1; then
  echo "Whisper already reachable on 127.0.0.1:$WHISPER_PORT"
elif [ -x "$WHISPER_BIN" ] && [ -f "$WHISPER_MODEL" ]; then
  echo "Starting whisper-server on 127.0.0.1:$WHISPER_PORT ($(basename "$WHISPER_MODEL"))..."
  "$WHISPER_BIN" \
    --host 127.0.0.1 --port "$WHISPER_PORT" \
    --model "$WHISPER_MODEL" \
    --language auto --threads "$WHISPER_THREADS" \
    --best-of 1 --beam-size 1 --no-fallback --convert \
    > "${LOCAL_WHISPER_LOG:-/tmp/remona-whisper.log}" 2>&1 &
  for _ in $(seq 1 60); do
    if curl -fsS -m 1 "http://127.0.0.1:$WHISPER_PORT/health" >/dev/null 2>&1 || curl -fsS -m 1 "http://127.0.0.1:$WHISPER_PORT/" >/dev/null 2>&1; then break; fi
    sleep 0.5
  done
  if curl -fsS -m 2 "http://127.0.0.1:$WHISPER_PORT/health" >/dev/null 2>&1 || curl -fsS -m 2 "http://127.0.0.1:$WHISPER_PORT/" >/dev/null 2>&1; then
    echo "Whisper is ready."
  else
    echo "Warning: whisper-server did not become ready; see ${LOCAL_WHISPER_LOG:-/tmp/remona-whisper.log}" >&2
  fi
else
  echo "Warning: whisper-server/model not found (WHISPER_BIN=$WHISPER_BIN, WHISPER_MODEL=$WHISPER_MODEL); STT will fall back to browser speech." >&2
fi

if [ ! -x "$LLAMA_DIR/build/bin/llama-server" ]; then
  echo "llama-server not found at $LLAMA_DIR/build/bin/llama-server" >&2
  echo "Build it with: cmake -B build -DLLAMA_BUILD_SERVER=ON -DGGML_NATIVE=ON && cmake --build build -j" >&2
  exit 1
fi
if [ ! -f "$MODEL_PATH" ]; then
  echo "GGUF model not found at $MODEL_PATH (set LLM_MODEL_PATH)" >&2
  exit 1
fi

if ! curl -fsS -m 1 "http://127.0.0.1:$LLM_PORT/v1/models" >/dev/null 2>&1; then
  echo "Starting llama-server on 127.0.0.1:$LLM_PORT ($(basename "$MODEL_PATH"))..."
  "$LLAMA_DIR/build/bin/llama-server" \
    -m "$MODEL_PATH" \
    --host 127.0.0.1 --port "$LLM_PORT" \
    -c "${LOCAL_LLM_CTX:-4096}" -t "$THREADS" \
    --alias "$LLM_MODEL" -lv 2 > "${LOCAL_LLM_LOG:-/tmp/llama-server.log}" 2>&1 &
  for _ in $(seq 1 60); do
    if curl -fsS -m 1 "http://127.0.0.1:$LLM_PORT/v1/models" >/dev/null 2>&1; then break; fi
    sleep 0.5
  done
  curl -fsS -m 2 "http://127.0.0.1:$LLM_PORT/v1/models" >/dev/null || {
    echo "llama-server did not become ready; see ${LOCAL_LLM_LOG:-/tmp/llama-server.log}" >&2
    exit 1
  }
fi

cd "$ROOT"
export LLM_BASE_URL="http://127.0.0.1:$LLM_PORT/v1"
export LLM_MODEL="$LLM_MODEL"
export WHISPER_URL="${WHISPER_URL:-http://127.0.0.1:$WHISPER_PORT}"
unset LLM_API_KEY
export PORT="$PORT"
exec node dist/server.js
