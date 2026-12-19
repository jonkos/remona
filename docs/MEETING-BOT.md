# Meeting bot: scheduled auto-join

Remona can schedule a browser bot to join a meeting URL as a named participant and stay for a configured duration. This closes the **auto-join** gap for Google Meet, Zoom, Microsoft Teams and any other web meeting with a pre-join name field and join button.

## What the bot does

1. Launches headless Chromium with fake microphone/camera devices (`--use-fake-device-for-media-stream`) so the browser can enter a meeting without real hardware.
2. Opens the meeting URL and fills the pre-join display name (name-labelled input, or the first visible text input).
3. Clicks the join button (`Join now`, `Join meeting`, `Ask to join`, `Join`, `Start meeting`).
4. Detects that the meeting was entered (page shows a joined/leave/meeting-details indicator) and marks the meeting `joined`.
5. Keeps the browser in the meeting until the duration elapses, the user clicks **Stop**, or the meeting scheduler/cancel action stops it.
6. Closes the browser and records `ended` (or `failed` with an error).

After joining, the bot can optionally run up to three engagement actions (best effort; results are stored in `meeting.botActions`):

- **Chat message** (`chatMessage`): opens the meeting chat control if needed, fills the chat input and sends the message. Selectors cover common Meet/Zoom/Teams labels (`aria-label`/`placeholder` containing chat/message, `Chat`/`Messages` buttons) and fall back to a visible textarea.
- **Spoken greeting** (`speakText`): synthesized with the configured TTS engine (local Kokoro/Piper or cloud) for the demo's language/voice profile, then injected as the bot microphone with Chromium's `--use-file-for-fake-audio-capture=<wav>` fake device. The WAV is cached under `DATA_DIR/audio/` (and mirrored to S3 when configured). Chromium loops the fake capture file, so a short greeting may repeat on longer calls — keep it brief.
- **Screen share request** (`shareScreen: true`): launches Chromium with `Entire screen` auto-selection flags and clicks the meeting's present/share control; when a platform chooser appears it picks `Entire screen` and confirms `Share`/`Start sharing`.

Each attempted action is recorded as `{ attempted, ok, error?, file? }` under `botActions.chat`, `botActions.audio` or `botActions.screenShare`; failures never abort the join or stop the bot.

## Meeting transcript, consent and handoff (Meeting bot 2.0)

When the meeting is scheduled with `transcribe: true` **and** `consent: true`, the bot also listens to the meeting:

- Chromium injects a small WebRTC audio hook into every frame. Remote `RTCPeerConnection` audio tracks (Google Meet, Zoom web, Microsoft Teams web, and other WebRTC meeting apps) are mixed into one `MediaRecorder` stream (`audio/webm;codecs=opus`); captured chunks are streamed from the page to the Node process over a Playwright binding. Raw audio is kept in memory for the meeting duration and is not written to disk.
- On leave/stop, the audio is sent to the configured Whisper STT (`WHISPER_URL`, default `http://127.0.0.1:8087`) with the demo language and STT hotwords (or an OpenAI-compatible `/audio/transcriptions` endpoint when `STT_CLOUD_PROVIDER=openai`/auto cloud key is configured). The transcript is stored on the meeting as `transcript: { status, text, language, updatedAt, redaction? }` (`status`: `capturing`, `transcribing`, `ready`, `unavailable`, `error`).
- Workspace privacy settings apply: when `redactionEnabled` and `redactTranscripts` are on, the transcript is redacted with the workspace entity list before it is stored, and the redaction counts are saved under `transcript.redaction`. The bot records `consent: { confirmed, confirmedAt, confirmedBy, statement, version }` on the meeting; requesting `transcribe` without `consent: true` returns HTTP 400.
- After a ready transcript, Remona generates a meeting `summary` and a handoff brief (`handoff`: summary, next step, key questions, suggested replies, slots and links; LLM-enhanced when configured, rules fallback otherwise). If the workspace has handoff destinations configured (Slack, Teams or generic webhook), the same brief is delivered there and delivery results are stored in `handoffDeliveries`. The meeting transcript is also shown in the Meetings dashboard with a collapsible transcript, summary and next step.
- Platform-specific selectors for join/name/chat/screen-share are layered in `MEETING_PLATFORM_ADAPTERS` (Meet, Zoom, Teams, custom). All selectors remain best-effort and can change when the meeting provider updates its UI.

Meeting audio capture requires the meeting page to use WebRTC remote audio tracks. If no remote audio is exposed (for example a platform using a proprietary plugin or a page that blocks audio capture), the transcript is marked `unavailable` with an explanatory error while the join/other actions still succeed. Google Meet/Zoom/Teams may put external participants in a waiting room; the host must admit the bot. Pages requiring a signed-in browser profile or SSO cannot be joined by the anonymous bot.

## Schedule via dashboard

**Dashboard → Meetings**:
- pick the demo, platform, meeting URL, join time (local), stay duration and bot display name;
- **Schedule bot join** creates a `scheduled` meeting;
- the list polls every 3 seconds and offers **Join now**, **Stop**, **Cancel** and **Delete**.

The scheduler runs every `REMONA_MEETING_SCHEDULER_INTERVAL_MS` (default 15 s) and starts all meetings whose `scheduledAt` is due and status is still `scheduled`.

## API

```http
POST /api/meetings/schedule
GET  /api/meetings
GET  /api/meetings/:id
POST /api/meetings/:id/join     # start now (ignores scheduledAt)
POST /api/meetings/:id/stop     # abort an active bot
POST /api/meetings/:id/cancel   # cancel a scheduled meeting
DELETE /api/meetings/:id
```

Schedule body:

```json
{
  "flowId": "flow-id",
  "platform": "meet",
  "meetingUrl": "https://meet.google.com/abc-defg-hij",
  "scheduledAt": "2026-12-18T15:00:00.000Z",
  "durationMinutes": 30,
  "displayName": "Remona",
  "note": "Acme onboarding call",
  "chatMessage": "Hi — Remona here. I can walk you through the demo.",
  "speakText": "Hi everyone, Remona joining with a quick demo.",
  "shareScreen": true,
  "transcribe": true,
  "consent": true
}
```

- `meetingUrl` must be a valid `http(s)` URL; missing/unknown demo returns 404.
- `durationMinutes` is clamped to 1–120.
- `platform` is `meet`, `zoom`, `teams` or `custom`.
- `chatMessage` and `speakText` are optional strings capped at 1000 characters; `shareScreen` is an optional boolean.
- `transcribe: true` enables meeting audio capture/transcription and requires `consent: true` (participant consent confirmation); otherwise the request is rejected with HTTP 400. `consent` is stored on the meeting.
- `botActions` persists per-action `{ attempted, ok, error?, file? }` for chat, audio, screenShare and listen (meeting transcription); it is shown in the Meetings list and returned by `GET /api/meetings/:id`.
- `transcript` (status/text/language/redaction), `summary`, `handoff` and `handoffDeliveries` are persisted on the meeting and returned by `GET /api/meetings/:id` and the list.
- A meeting moves through `scheduled → joining → joined → ended`, or `failed` / `cancelled`.
- `POST /:id/join` returns 409 if the bot is already `joining`/`joined`; cancelled meetings cannot be joined.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `REMONA_MEETING_BOT` | `on` | Enables the due-meeting scheduler (`off` disables automatic starts; manual **Join now** still works) |
| `REMONA_MEETING_SCHEDULER_INTERVAL_MS` | `15000` | How often due meetings are checked |
| `REMONA_MEETING_JOIN_TIMEOUT_MS` | `20000` | How long to wait for the page to confirm the bot joined |
| `CHROMIUM_PATH` | `/usr/bin/chromium` | Browser executable used for the bot |
| `REMONA_MEETING_WORKER` | `inline` | `external` makes the web process only enqueue/mark meetings `joining`; run one or more `pnpm meeting:worker` processes against the same Postgres state (`DATABASE_URL`) so the browser bot runs outside the web process |
| `REMONA_MEETING_WORKER_POLL_MS` | `2000` | External meeting-worker poll interval |
| `REMONA_MEETING_WORKER_ONCE` | — | Set to `1` (or pass `--once`) to process one claimed meeting and exit |
| `STT_CLOUD_PROVIDER` | `auto` | `openai` uses an OpenAI-compatible `/audio/transcriptions` endpoint (`OPENAI_STT_API_KEY`, or `OPENAI_API_KEY` when provider is explicitly `openai`), with local Whisper as fallback; `local`/`off` stay on `WHISPER_URL` |

By default the bot runs inline in the web process. For worker separation set `REMONA_MEETING_WORKER=external` and run `pnpm meeting:worker` (or `node dist/meeting-worker.js --once`) as a separate process: the web server marks due/manual meetings `joining`, an atomic lock directory under `DATA_DIR/meeting-bot-locks/` lets one worker claim each meeting, and stop requests travel through the shared Postgres state (`DATABASE_URL` is required for external mode; without it keep `inline`). Stale locks from dead workers are released automatically on the next worker poll. `GET /api/health` reports `meetingBot.workerMode` and `workerPollMs`.

The bot is a separate Chromium instance from demo call agents; every active meeting uses one browser. Plan host memory accordingly and avoid scheduling overlapping long meetings on small hosts.

`GET /api/health` includes `meetingBot: { enabled, workerMode, workerPollMs, intervalMs, joinTimeoutMs, features: { chat, audio, screenShare, transcribe } }`.

## Tests

`tests/meeting-bot.test.mjs` starts a mock meeting page and verifies: schedule validation, manual join (name filled, join button clicked, `joined` status and fixture join event), stop, scheduler auto-join of a due meeting, cancellation preventing a join, listing and deletion. `tests/meeting-worker.test.mjs` (requires `TEST_DATABASE_URL`) verifies `REMONA_MEETING_WORKER=external`: the server enqueues the meeting and a separate `meeting-worker --once` process claims it, joins the mock meeting, receives `/stop` through Postgres and exits with the meeting ended. `tests/meeting-bot-engagement.test.mjs` uses a mock meeting page plus a mock OpenAI TTS endpoint to verify chat posting, synthesized microphone greeting WAV and screen-share control click, including `botActions` state on the meeting. `tests/meeting-bot-transcript.test.mjs` uses a mock WebRTC meeting page and a mock Whisper endpoint to verify consent gating, WebRTC audio capture, transcript persistence, PII redaction, summary and handoff brief generation.
