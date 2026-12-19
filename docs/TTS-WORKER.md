# External TTS worker

Local Kokoro/Piper/ZipVoice/RVC synthesis can be moved out of the web process into a separate HTTP worker (the Kokoro Python process itself is already a persistent child worker, and cloud TTS calls are outbound HTTP).

## Run

```bash
# terminal 1 — TTS worker (same DATA_DIR / voice files / models as the web app)
DATA_DIR=/data REMONA_TTS_WORKER_HOST=127.0.0.1 REMONA_TTS_WORKER_PORT=8797 pnpm tts:worker

# terminal 2 — web process
REMONA_TTS_WORKER_URL=http://127.0.0.1:8797 pnpm start
```

The worker listens on `REMONA_TTS_WORKER_HOST:REMONA_TTS_WORKER_PORT` (default `127.0.0.1:8797`), exposes `GET /health` with `ttsInfo()`, and `POST /synthesize` with `{ "text": "...", "language": "en", "voiceProfileId": "..." }`, returning the same `TtsAudio` JSON as the in-process synthesizer. The web process routes every `synthesize()` call (live calls, `/api/tts`, videos, meeting greetings) to `REMONA_TTS_WORKER_URL` when set.

Requirements: the worker must see the same `DATA_DIR` (cached WAVs under `audio/`, voice assets under `voices/`) and models as the web process, or use `DATABASE_URL` with `REMONA_PG_SYNC_INTERVAL_MS` so voice profile edits are refreshed before synthesis. Do not set `REMONA_TTS_WORKER_URL` on the worker process itself (it calls the local `synthesizeLocal` path and would otherwise recurse). `TTS_ENABLED=off` disables local/cloud synthesis in the worker as it does in the web process; cloud TTS keys remain optional.

`GET /api/health` shows the local `tts` capabilities; the external worker is intentionally not probed by the web process health endpoint to keep it fast. Check the worker's `/health` directly or via your orchestrator.
