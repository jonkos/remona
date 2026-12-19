# Offline / private appliance

Remona can run as a private appliance: the app, browser agents, models, speech, storage and admin stay on your own infrastructure. No cloud account or API key is required.

## Offline mode

Set:

```bash
REMONA_OFFLINE=on
```

In offline mode Remona blocks outbound cloud services at configuration level:

- **Cloud LLM** — an external `LLM_BASE_URL` is ignored and `LLM_API_KEY` is cleared; only a loopback OpenAI-compatible server (llama.cpp) is used.
- **Cloud TTS** — ElevenLabs/OpenAI TTS keys are ignored and the cloud provider is forced off; local Kokoro/Piper/ZipVoice/RVC stay available.
- **OIDC login** — a non-loopback OIDC issuer is disabled; a local Keycloak/SSO provider on `127.0.0.1`/`localhost` still works.
- **CRM / email / alerts** — `LEAD_WEBHOOK_URL`, `CHANGE_WEBHOOK_URL`, HubSpot, Slack and Resend are disabled.
- **Billing** — Stripe keys and price ids are disabled.

`GET /api/health` reports `offline: true` and `outbound: "blocked"` so monitoring can verify the mode. Outbound requests to the **target product** being demoed are of course still made by the agent browser (use a local/staging URL for a fully air-gapped setup).

## Run from source

Requirements on the host: Node.js 22+, Chromium, ffmpeg, optional `qrencode`, and `psql` only when using local Postgres.

```bash
pnpm install
pnpm build
REMONA_OFFLINE=on LLM_BASE_URL=http://127.0.0.1:8093/v1 \
  LLAMA_CPP_DIR=/opt/llama.cpp \
  WHISPER_BIN=/opt/whisper.cpp/build/bin/whisper-server \
  WHISPER_MODEL=/opt/whisper.cpp/models/ggml-small-q5_1.bin \
  scripts/local-ai.sh
```

`scripts/local-ai.sh` starts llama.cpp and Whisper if needed, runs TTS setup when voices are missing, then starts Remona in the foreground. It defaults `REMONA_OFFLINE=on`; set `REMONA_OFFLINE=off` explicitly to allow cloud services.

Local TTS models:
- English: Kokoro-82M (`models/kokoro/kokoro-v1.0.onnx` + `voices-v1.0.bin`)
- Serbian: Piper `sr_RS-serbski_institut-medium` (`models/piper/...onnx` + `.json`)
- ZipVoice/RVC profiles and Whisper/GGUF paths are configurable (see `.env.example`).

## Build an appliance tarball

On a build machine (network available):

```bash
bash scripts/appliance-bundle.sh                 # app + node_modules + models/ if present
bash scripts/appliance-bundle.sh --with-wheels   # also cache Python TTS wheels
bash scripts/appliance-bundle.sh --no-models     # copy models separately
```

Output: `dist-appliance/remona-appliance-<version>.tar.gz` with:

- `dist/`, `web/dist/`, `package.json`, production dependencies in `node_modules/`
- `scripts/`, `docs/`, `deploy/`, `extension/`, `showcase/`
- `models/` when present (or skip with `--no-models`)
- `wheels/` when `--with-wheels` is used
- `MANIFEST.txt`, `SHA256SUMS`, `APPLIANCE-README.txt`

Extract on the target (for example `/opt/remona`) and verify:

```bash
cd /opt/remona
bash scripts/appliance-check.sh
```

`appliance-check.sh` forces `REMONA_OFFLINE=on` and calls `scripts/self-check.mjs --offline --appliance`. It checks Node, builds, Chromium, ffmpeg, offline flag, writable data dir, and warns about missing local Kokoro/Piper/Whisper/llama.cpp assets.

If `--with-wheels` was used and the TTS virtualenv is missing:

```bash
python3 -m venv .venv-tts
.venv-tts/bin/pip install --no-index --find-links wheels piper-tts kokoro-onnx soundfile
```

Without a wheel cache, `.venv-tts` must be created on a connected machine (or the Python packages installed system-wide and `TTS_PYTHON` pointed at that interpreter).

## systemd

Copy `deploy/remona.service` to `/etc/systemd/system/remona.service` and `deploy/remona.env.example` to `/etc/remona/remona.env`, adjust paths and `User`/`Group`, then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now remona
sudo systemctl status remona
```

The unit runs `scripts/local-ai.sh` from `/opt/remona`, defaults `REMONA_OFFLINE=on`, restarts on failure and writes data under `/var/lib/remona` (adjust `ReadWritePaths`/`DATA_DIR` for your host). llm/whisper can also be managed as separate host services; point `LLM_BASE_URL`, `WHISPER_URL` at them and replace `ExecStart` with `node dist/server.js`.

## Operations

- **Backup/restore**: `scripts/backup-data.sh` and `scripts/restore-data.sh` archive `DATA_DIR` (JSON state, recordings, audio, images, voices). Run restore with the service stopped.
- **Health**: `GET /api/health` includes `offline`, `outbound`, model/TTS/STT status and demos count.
- **Security**: put the appliance behind a reverse proxy with TLS, set `REMONA_AUTH=on` (or local OIDC), and restrict access to the admin. Outbound access is not required for cloud features in offline mode.
- **Updates**: build a new tarball on the build machine, stop the service, extract alongside the old directory, copy `data/` and env, run `appliance-check.sh`, then start the service.
- **Model licenses**: Kokoro is Apache-2.0; Piper Serbian's dataset card notes CC-BY-NC-SA 4.0 — review before commercial redistribution. Whisper and llama.cpp models keep their own licenses.

## What remains cloud-only

By design, offline mode does not provide: hosted LLM quality, ElevenLabs voice quality, cloud email/CRM delivery, Stripe billing, hosted OAuth providers, or external object storage/queue services. Those are available when `REMONA_OFFLINE` is off.
