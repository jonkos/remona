# Realtime operations: live sessions, conversion drop alerts and retry queues

The **Operations** dashboard in the admin UI polls `GET /api/ops/overview` every 5 seconds (auto-refresh can be paused). The same data is available to API keys under `/api/v1/ops/*`.

## API endpoints

Read endpoints (dashboard auth or API key for `/api/v1`):

- `GET /api/ops/overview` — summary, live sessions, conversion alerts and queues in one payload. Optional query:
  - `limit` — max live sessions (default 50, max 100)
  - `windowHours` — recent conversion window in hours (default 24, range 1–720)
  - `baselineHours` — previous baseline window in hours (default 24, range 1–720)
  - `minSessions` — minimum ended sessions required in both windows (default 5)
  - `dropThreshold` — fractional drop that triggers an alert (default `0.15` = 15 points)
- `GET /api/ops/live?limit=50` — currently active sessions with demo, visitor, elapsed seconds, stage (branch label, branch, screen title or `Opening`), last transcript message, turn count, lead capture state, intent and score.
- `GET /api/ops/alerts?windowHours=24&baselineHours=24&minSessions=5&dropThreshold=0.15` — conversion-drop alerts and the thresholds used.
- `GET /api/ops/queue` — video jobs, email drafts and CRM delivery failures, with totals and `videoWorker` status.

Write/retry endpoints (owner/admin for `/api/ops`; `write` API key for `/api/v1`):

- `POST /api/ops/queue/video/:id/retry` — requeues a failed video job. Returns `202` with the job in `queued` state (inline worker starts rendering; external worker picks it up on its next poll).
- `POST /api/ops/queue/email/:sessionId/:kind/retry` — `kind` is `recap` or `followUp`; sends the draft now and records success/failure on the draft and CRM delivery log.
- `POST /api/ops/queue/crm/:sessionId/retry` — runs `syncLead` again for the session across configured CRM/webhook providers.

Equivalent API-key routes: `/api/v1/ops/overview`, `/api/v1/ops/live`, `/api/v1/ops/alerts`, `/api/v1/ops/queue`, and the three retry POST routes under `/api/v1/ops/queue/...`.

## Conversion drop alerts

`GET /api/ops/alerts` groups ended, non-internal sessions per demo. A session counts as converted when it has a lead or visitor email or `completed: true`. Recent window: `(now - windowHours, now]`. Baseline window: `(now - windowHours - baselineHours, now - windowHours]`. An alert fires only when both windows have at least `minSessions` ended sessions for that demo and `baselineRate - recentRate >= dropThreshold`.

Alert shape:

```json
{
  "id": "conversion-drop-<demoId>",
  "type": "conversion_drop",
  "severity": "warning | critical",
  "demoId": "...",
  "demoName": "Sales demo",
  "message": "Sales demo conversion dropped 25 points: 40% in the last 24h vs 65% in the previous 24h.",
  "recent": { "sessions": 10, "conversions": 4, "rate": 0.4 },
  "baseline": { "sessions": 12, "conversions": 7, "rate": 0.583 },
  "drop": 0.183,
  "windowHours": 24,
  "baselineHours": 24,
  "detectedAt": "..."
}
```

`severity` is `critical` when the drop is at least 30 points, otherwise `warning`. Alerts are computed on read from session history (no extra stored state).

## Retry queue behavior

- **Video**: includes jobs in `queued`, `running` or `failed` state for the workspace. Failed jobs show attempts and error; retry clears the error, resets to `queued` and increments attempts on the next render attempt.
- **Email**: includes unsent, non-canceled recap and follow-up drafts with a recipient that are not unsubscribed. Future follow-ups show as `queued` with a due date; failed sends have `status: "failed"` and are retryable.
- **CRM**: for each session and provider, only the latest delivery is considered. A latest failed delivery is listed; once a retry succeeds, the old failure is resolved and disappears from the queue.

Queue totals are in `queue.totals` and per-kind in `queue.byKind.{video,email,crm}`. `queue.videoWorker` reports the configured video worker mode and concurrency/queued/running counts.

## Verification

`tests/realtime-ops.test.mjs` starts a mock CRM/email endpoint, runs live sessions over WebSocket, fails and retries email/CRM/video queue items, seeds historical sessions for conversion drop alerts, checks alert thresholds and verifies `/api/v1/ops/overview` with an API key.
