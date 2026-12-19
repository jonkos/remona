# Precise usage metering and Stripe meter events

Remona already computes monthly demo minutes from finished sessions for plan quotas. Metering makes that number billable: it reports only **new** billable minutes to Stripe as meter events and remembers what was already reported for the current billing period.

## How it works

- Billable minutes are the same number shown in **Billing & usage**: non-team sessions started since the first day of the current UTC month, using `durationSeconds`.
- Each workspace stores `metering` on the team record:

  ```json
  {
    "periodStart": "2026-12-01T00:00:00.000Z",
    "reportedMinutes": 124.6,
    "lastReportedAt": "2026-12-18T14:02:11.000Z",
    "lastEventId": "remona-team_abc-2026-12-01-124.60"
  }
  ```

- When reporting, Remona computes `pending = currentMinutes - reportedMinutes` (never negative), sends one Stripe meter event for the delta, then advances `reportedMinutes` to the new total.
- The Stripe event `identifier` is derived from workspace, billing period and cumulative target (`remona-<teamId>-<YYYY-MM-DD>-<targetMinutes>`), so retrying the same delta is idempotent on Stripe's side.
- If Stripe returns an error, `pendingMinutes` stays unchanged, `lastError` is saved and the next report retries the same delta.
- At the start of a new month the old `metering` record no longer matches `periodStart`, so reporting starts again from zero.
- If minutes decrease (for example a session is deleted before reporting), `pending` never goes negative and remains zero until usage catches up.

## Configuration

```bash
STRIPE_SECRET_KEY=sk_live_or_test
STRIPE_METER_EVENT_NAME=remona_demo_minutes     # default
# Optional scheduled reporting interval in ms (0 = manual/admin-triggered only, default)
REMONA_USAGE_REPORT_INTERVAL_MS=0
```

Create a Stripe Billing meter with event name `remona_demo_minutes` (or set `STRIPE_METER_EVENT_NAME` to your meter's event name) and attach it to the usage-based price you sell. The Stripe customer must already exist on the workspace: Remona stores it from `checkout.session.completed` when a subscription starts through `/api/billing/checkout`.

## API and UI

- `GET /api/billing` includes:

  ```json
  {
    "stripe": { "configured": true, "metering": true, "meterEventName": "remona_demo_minutes" },
    "metering": {
      "configured": true,
      "eventName": "remona_demo_minutes",
      "periodStart": "…",
      "currentMinutes": 124.6,
      "reportedMinutes": 124.6,
      "pendingMinutes": 0,
      "customerConfigured": true,
      "lastReportedAt": "…",
      "lastEventId": "…",
      "lastError": null
    }
  }
  ```

- `POST /api/billing/usage/report` (owner/admin) reports pending minutes. Returns `{ ok, reported, minutes, identifier, metering }`; `reported: false` when nothing is pending. Missing config/customer returns HTTP 400; Stripe failures return 502 and leave the pending delta intact.
- Dashboard **Billing & usage → Usage metering (Stripe)** shows current/reported/pending minutes, meter event name, last report/error and a **Report pending usage to Stripe** button (disabled when there is nothing to report or no customer/config).
- `/api/health` includes `billing.metering` and `billing.meterEventName`.
- When `REMONA_USAGE_REPORT_INTERVAL_MS > 0`, the scheduler reports pending minutes (and pending LLM tokens when token metering is configured) for every workspace with a Stripe customer on that interval.

## LLM token meter

LLM tokens are metered independently through `STRIPE_TOKEN_METER_EVENT_NAME` (default `remona_llm_tokens`). `GET /api/billing` exposes `tokenMetering`, `POST /api/billing/tokens/report` reports the pending token delta, and the dashboard has a separate **LLM token metering (Stripe)** card. See `docs/TOKEN-METERING.md` for details. The minute and token meters never share identifiers or reported totals, so either can be enabled/retried without affecting the other.

## Seat metering (Stripe subscription quantity)

Active seats are the workspace's member count (`usage.seats`, bounded by the plan's `seatLimit`). Unlike minutes and tokens, seats are synced to the **quantity of the Stripe subscription item** rather than a meter event, so adding or removing a member adjusts the subscription and supports decreases.

- `POST /api/billing/seats/sync` (owner/admin) resolves the first subscription item (`GET /v1/subscriptions/:id`), updates its quantity (`POST /v1/subscriptions/:id` with `items[0][id]`, `items[0][quantity]` and `proration_behavior=create_prorations`), and stores `seatMetering` on the team:

  ```json
  {
    "lastSyncedSeats": 4,
    "lastSyncedAt": "2026-12-18T14:02:11.000Z",
    "subscriptionItemId": "si_123"
  }
  ```

- Adding a member, removing a member and accepting an invite sync automatically when Stripe is configured and the workspace has a subscription. Stripe failures never block the membership change: the team keeps `needsSync: true` and `lastError`, and a later manual sync or membership change retries.
- `GET /api/billing` includes `seatMetering` with `{ configured, currentSeats, seatLimit, lastSyncedSeats, needsSync, subscriptionConfigured, subscriptionItemId, lastSyncedAt, lastError }` and `stripe.seatMetering` / `stripe.seatSyncEnabled`. `/api/health` includes `billing.seatMetering`.
- Set `REMONA_SEAT_SYNC=off` to disable automatic/manual seat sync while keeping Stripe checkout/portal. Offline mode disables it as well.
- Dashboard **Billing & usage → Seat metering (Stripe)** shows active/synced seats, subscription item, last sync/error and a **Sync seats to Stripe** button.
- Seats are still quota-checked locally against the plan's `seatLimit`; Stripe quantity sync does not bypass the plan limit.

## Offline mode

With `REMONA_OFFLINE=on`, Stripe keys are cleared and metering is disabled; the billing page shows `not configured` and no meter events are sent.

## Limits

- Metering is based on the sessions' `durationSeconds` and plan quota rules, not provider token counts or per-screen cost.
- Retired/deleted sessions do not reduce already-reported usage; only new minutes are reported.
- Only one worker should report usage for a given workspace at a time to avoid racing the same pending delta (the identifier dedupes identical retries, but concurrent reports with different targets are not locked).

## Tests

`tests/billing-metering.test.mjs` uses a mock Stripe API to cover: pending calculation, successful meter event payload and idempotence identifier, no-op second report, Stripe failure recording/retry, and final pending zero. `tests/token-billing.test.mjs` covers the separate LLM token meter. `tests/seat-metering.test.mjs` covers seat sync: item lookup, quantity update payload, no-op repeat, automatic sync on member add/remove, failure retention and retry.
