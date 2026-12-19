# Analytics export, funnel cohorts and scheduled reports

## Session export API

`GET /api/sessions/export` (dashboard session cookie or self-hosted open mode) and `GET /api/v1/sessions/export` (API key / MCP OAuth token) export sessions server-side:

```bash
curl "https://remona.example.com/api/sessions/export?format=csv&demo=acme-demo&status=lead&q=ana&sort=newest" \
  -H "Cookie: od_session=..."
```

Query parameters:

- `format=csv|json` (default `json`).
- `demo` — demo id, slug or token.
- `status` — `lead` (email captured), `ready`, `completed`, `live`/`active`.
- `q` — free-text search across id, visitor id/email/name/company, source, page, summary, branch, demo name/slug.
- `from` / `to` (ISO dates, aliases `since` / `before`), `source`, `visitor`.
- `sort` — `newest` (default), `longest`, `rating`.
- `limit` — up to 5000 rows (default 5000).
- `include=transcript` — include `conversation` in JSON exports.

CSV columns: `id, demo_id, demo, demo_name, status, start_time, length_seconds, visitor_id, visitor_email, visitor_name, company, source, page, branch, branch_label, task, language, rating, completed, ready, intelligence_score, intelligence_intent, summary`. `source` is JSON-encoded. JSON returns `{ exportedAt, count, filters, sessions: [...] }` where each session is the standard insight summary (plus `conversation` when requested). Exports are audited as `sessions.exported`.

The dashboard Sessions table **Export CSV** / **Export JSON** buttons now call this endpoint with the active search, demo, status and sort filters.

## Funnel cohorts

`GET /api/analytics/funnels` and `GET /api/v1/analytics/funnels` return:

```json
{
  "demo": "acme-demo",
  "days": 30,
  "groupBy": "week",
  "totals": { "started": 12, "engaged": 4, "completed": 8, "email": 5, "ready": 2, "stages": [...] },
  "cohorts": [
    { "key": "2026-12-14", "label": "Week of 2026-12-14", "started": 12, "engaged": 4, "completed": 8, "email": 5, "ready": 2, "stages": [...] }
  ]
}
```

- `groupBy`: `week` (UTC Monday), `month`, `source` (utm_source / utm_medium / utm_campaign / page / direct), `variant` (`A`, `B`, `unassigned`) or `branch` (branch label/id, `main`).
- `demo` and `days` (default 30, max 3650) match the Insights filters.
- Stages use the same ordered `started → engaged → completed → email → ready` funnel with `rate_from_start`, `conversion_from_previous` and `dropoff`. **Engaged** means the session has at least one transcript entry (assistant or visitor), so completed sessions are a subset of engaged sessions.
- The Insights **Conversion funnel** card has a **Group by** selector and a cohort table showing counts and completion rate per cohort.

`src/funnels.ts` contains the shared pure funnel/cohort builders; `buildInsights` uses the same `buildFunnel` function for its totals/by-variant/by-source funnels.

## Scheduled reports

Workspace settings (staff owner/admin; dashboard **Insights → Scheduled reports**):

```bash
curl -X PATCH https://remona.example.com/api/reports/schedule \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"frequency":"weekly","email":"ops@example.com","webhookUrl":"https://hooks.example.com/remona-report","days":7}'
```

- `enabled` — turn scheduled reports on/off.
- `frequency` — `daily`, `weekly` (default) or `monthly`; the scheduler period is 24h / 7d / 30d.
- `email` — optional Resend-compatible recipient; requires `RESEND_API_KEY` + `EMAIL_FROM`.
- `webhookUrl` — optional http(s) endpoint that receives `{ event: "report", trigger: "scheduled"|"manual", report }` (skipped in offline mode).
- `days` — optional look-back window (1–365); defaults to 1/7/30 by frequency.
- Enabling requires at least one destination (email or webhook). Enabling from disabled resets the last-run markers so the next scheduler tick sends the first report; disabling keeps history.
- `GET /api/reports/schedule` returns `{ reporting, due, intervalMs, emailConfigured, defaults }`.
- `POST /api/reports/send` sends immediately (`{ "days": 7 }` optional) and returns `{ ok, deliveries, report, reporting }`.
- Scheduler cadence: `REMONA_REPORT_INTERVAL_MS` (default 300000 ms, min 1000). A startup check and periodic timer run due reports (`reportDue` based on `lastSentAt || lastAttemptAt` + frequency period).
- Report payload/text contains sessions started/completed, completion and lead rates, emails captured, ready count, average rating, funnel stages, top 5 demos/sources, open findings (top 5) and A/B winner/leader when a demo A/B is active.
- Delivery results update `team.reporting.{lastAttemptAt,lastSentAt,lastStatus,lastError}` and write audit events `report.sent` / `report.failed` (plus `report.sent_manual` / `report.failed_manual` for manual sends). Failures retry only after the next frequency period, not on every scheduler tick.

Dashboard **Insights → Scheduled reports** shows last sent status, frequency/look-back fields, email/webhook inputs, validation messages, **Save report schedule** and **Send report now**.

Tests: `tests/analytics-export.test.mjs` covers server CSV/JSON session export with filters, funnel cohorts by week/source/variant/branch, schedule validation, scheduled webhook delivery with a local fixture and manual report send.
