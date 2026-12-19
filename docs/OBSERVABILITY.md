# Observability and alerting

## Request tracing

Every HTTP response includes `x-request-id` (Fastify request id, normally `req-N`). The same id is stored on server error events (`GET /api/errors`) together with the request duration in milliseconds, so a user-visible 5xx can be matched to its structured log line. `GET /api/health` exposes `tracing: { requestIdHeader: 'x-request-id' }`.

## Error log

Unhandled server errors (HTTP 5xx) are written to the bounded error store (`GET /api/errors`, `DELETE /api/errors`; last 300 entries). Each entry carries method, path, status, message, stack, `requestId` and `durationMs`.

## Alert webhook

Set `REMONA_ALERT_WEBHOOK_URL` to receive a best-effort POST for every 5xx error (disabled automatically in `REMONA_OFFLINE=on` mode). The payload is:

```json
{
  "event": "remona.error",
  "text": "Remona 500 GET /api/example: ...",
  "method": "GET",
  "url": "/api/example",
  "status": 500,
  "message": "...",
  "requestId": "req-42",
  "durationMs": 12,
  "at": "2026-12-19T12:00:00.000Z"
}
```

The `text` field makes the payload compatible with Slack incoming webhooks; generic webhooks receive the full JSON. If `REMONA_ALERT_WEBHOOK_URL` points at an `ntfy.sh` topic, Remona sends a plain-text notification with a `Remona server error` title instead. To avoid storms, alerts are rate-limited globally by `REMONA_ALERT_MIN_INTERVAL_MS` (default 60 s) and repeated identical errors are suppressed for five intervals. Alert delivery never blocks or fails the request. `GET /api/health` reports `alerting: { configured, minIntervalMs, sent, failed, lastSentAt, lastError }`.

Delivery failures are recorded in the health counters and the error log; check `alerting.lastError` when a webhook is not arriving. For external uptime checks, Uptime Kuma monitor `Remona App` (`https://app.getremona.com/api/health`) runs every 120 s and notifies the ntfy channel. The server test `tests/error-alerting.test.mjs` spawns a real server, triggers a 500, and checks both `monitoring.errorsTotal` and the delivered webhook payload plus the rate limit.

## Verified production delivery (2026-12-19)

A production 500 (`POST /api/sessions/<id>/answers` with invalid input) was recorded in the error monitor and delivered to the configured ntfy webhook (`alerting.sent` increased and the notification contained the method, path, message and request id). The first attempt hit a transient outbound connect timeout; a later trigger succeeded. Note for the Fastify `onError` hook: for uncaught TypeErrors `reply.statusCode` is still `200` when the hook runs, so the status must fall back to `err.statusCode` or `500` (not `reply.statusCode`) to avoid skipping monitoring.
