# Self-healing demos

Self-healing keeps mapped and live demos healthy after product UI changes. It combines deep Demo CI checks, safe configuration autofixes, screen re-recording, healthy snapshots, rollback, scheduled synthetic monitoring and alerts.

## How a self-heal run works

`POST /api/flows/:id/self-heal/run` (or the Screens tab **Run self-heal now** button) runs this pipeline:

1. Run `runDemoChecks(flow, { deep: true })` — config, knowledge, links, steps, golden questions and mapped screen drift/visual checks.
2. If unhealthy, apply deterministic safe autofixes via `applyDemoAutofixes` (product description, opening, goal, guardrails, clamping hotspots, invalid links, limits, language).
3. If drift/visual-related checks still fail and `autoRepair` is enabled (default), re-record the mapped screens from their saved URLs with `recordScreens`. No screens are overwritten when re-record returns zero screens.
4. If the demo is healthy (no failed checks and health status `healthy`), capture a snapshot of the heal-relevant flow fields (`name`, `product`, `goal`, `opening`, `headline`, `targetUrl`, `allowedOrigins`, `knowledge`, `screens`, `steps`, `branches`, `links`, `sandbox`, `maxMinutes`, `maxSessionsPerDay`, `language`, `goldenQuestions`). Identical consecutive snapshots are reused; at most the 3 newest snapshots per demo are kept.
5. If repair fails, restore the newest healthy snapshot when `autoRollback` is enabled (default) and mark the run `rolled_back`. With no snapshot or rollback disabled, the status is `broken`/`degraded`.
6. Persist `flow.selfHeal` state (`lastRunAt`, `lastStatus`, `lastMessage`, `lastAction`, `lastHealAt`, `lastRollbackAt`, `consecutiveFailures`).

Run statuses: `healthy`, `healed`, `rolled_back`, `degraded`, `broken`.

## Settings

`PATCH /api/flows/:id/self-heal` (or editor **Screens & hotspots → Self-healing demo**):

- `enabled` — include this active demo in scheduled monitoring (default `false`)
- `autoRepair` — re-record broken mapped screens (default `true`)
- `autoRollback` — restore the latest healthy snapshot when repair fails (default `true`)
- `webhookUrl` — optional http(s) URL receiving `remona.self_heal` JSON alerts
- `slack` — also post alerts to Slack when `SLACK_WEBHOOK_URL` is configured

`GET /api/flows/:id/self-heal` returns effective settings, snapshot metadata (without full screen payloads) and the latest screen drift report.

## Snapshots and rollback

- `POST /api/flows/:id/self-heal/snapshot` — capture the current flow as a healthy snapshot (`{ reason? }`). Returns `201` when created or `200` when it matches the latest snapshot.
- `POST /api/flows/:id/self-heal/rollback` — body `{ snapshotId? }`; without id restores the newest snapshot. Returns the restored flow, snapshot metadata, self-heal state and a shallow check report.
- In the same API, `GET /api/v1/demos/:demo/self-heal`, `PATCH`, `POST .../self-heal/run` and `POST .../self-heal/rollback` are available for API keys (write scope required for mutations).

## Scheduled monitoring and alerts

When enabled on an active demo, the server runs a synthetic check on every scheduler tick (`REMONA_SELF_HEAL_INTERVAL_MS`, default 5 minutes, minimum 1 second). Results update `flow.selfHeal` and are visible in the Operations/Library health views.

Any run whose status is not `healthy` (including `healed`, `rolled_back`, `degraded`, `broken`) sends an alert when a webhook or Slack destination is configured:

```json
{
  "event": "remona.self_heal",
  "status": "rolled_back",
  "demoId": "...",
  "demo": "self-heal-demo",
  "name": "Self-heal demo",
  "message": "Repair failed; rolled back to the last healthy snapshot (100/100 after rollback).",
  "actions": ["autofix: ...", "rollback: restored snapshot ..."],
  "health": { "score": 100, "grade": "A", "status": "healthy" },
  "checkedAt": "...",
  "at": "..."
}
```

Delivery outcome is recorded on `selfHeal.lastAlertAt`, `lastAlertOk`, `lastAlertDetail`. Offline mode skips outbound webhooks.

## Verification

`tests/self-heal.test.mjs` uses a local two-variant HTML fixture and covers drift detection, safe autofix + failed repair rollback, re-recording a changed mapped page, snapshot dedupe/limits, alert webhook payloads, scheduled monitoring with a 1s interval, manual rollback and the v1 API.
