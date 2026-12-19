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

Each attempted action is recorded as `{ attempted, ok, error?, file? }` under `botActions.chat`, `botActions.audio` or `botActions.screenShare`; failures never abort the join or stop the bot. The bot still does not **listen** to meeting audio, transcribe speech or make the demo screens drive themselves. Google Meet/Zoom/Teams may put external participants in a waiting room; the host must admit the bot. Pages requiring a signed-in browser profile or SSO cannot be joined by the anonymous bot. Media injection/control selectors are platform-dependent and should be verified against the target meeting product.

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
  "shareScreen": true
}
```

- `meetingUrl` must be a valid `http(s)` URL; missing/unknown demo returns 404.
- `durationMinutes` is clamped to 1–120.
- `platform` is `meet`, `zoom`, `teams` or `custom`.
- `chatMessage` and `speakText` are optional strings capped at 1000 characters; `shareScreen` is an optional boolean.
- `botActions` persists per-action `{ attempted, ok, error?, file? }` for chat, audio and screen share; it is shown in the Meetings list and returned by `GET /api/meetings/:id`.
- A meeting moves through `scheduled → joining → joined → ended`, or `failed` / `cancelled`.
- `POST /:id/join` returns 409 if the bot is already `joining`/`joined`; cancelled meetings cannot be joined.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `REMONA_MEETING_BOT` | `on` | Enables the due-meeting scheduler (`off` disables automatic starts; manual **Join now** still works) |
| `REMONA_MEETING_SCHEDULER_INTERVAL_MS` | `15000` | How often due meetings are checked |
| `REMONA_MEETING_JOIN_TIMEOUT_MS` | `20000` | How long to wait for the page to confirm the bot joined |
| `CHROMIUM_PATH` | `/usr/bin/chromium` | Browser executable used for the bot |

The bot is a separate Chromium instance from demo call agents; every active meeting uses one browser. Plan host memory accordingly and avoid scheduling overlapping long meetings on small hosts.

`GET /api/health` includes `meetingBot: { enabled, intervalMs, joinTimeoutMs, features: { chat, audio, screenShare } }`.

## Tests

`tests/meeting-bot.test.mjs` starts a mock meeting page and verifies: schedule validation, manual join (name filled, join button clicked, `joined` status and fixture join event), stop, scheduler auto-join of a due meeting, cancellation preventing a join, listing and deletion. `tests/meeting-bot-engagement.test.mjs` uses a mock meeting page plus a mock OpenAI TTS endpoint to verify chat posting, synthesized microphone greeting WAV and screen-share control click, including `botActions` state on the meeting.
