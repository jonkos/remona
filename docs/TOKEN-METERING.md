# LLM token usage metering

Remona tracks LLM token consumption per workspace and billing period, alongside demo-minute metering. Tokens can be reported to Stripe through a separate meter event (`remona_llm_tokens` by default), using the same delta-only, idempotent pattern as demo minutes.

## What is tracked

For the current UTC month, each team's `tokenUsage` stores:

- `promptTokens`, `completionTokens`, `totalTokens`
- `requests`
- `estimatedRequests` (provider did not return usage; tokens estimated at ~4 characters per token)
- `bySource` (`live_agent`, `mapped_agent`, `generate_demo`, `findings_suggestion`, `video_translation`)
- `updatedAt`

`GET /api/usage` and `GET /api/billing` include it under `usage.tokens` and `usage.tokenSources`. The dashboard **Billing & usage → LLM token usage** card shows totals, estimated requests and a per-source breakdown.

## Provider usage vs estimates

- Non-streaming responses use `usage.prompt_tokens`, `usage.completion_tokens`, `usage.total_tokens` (or `input_tokens`/`output_tokens` aliases) when present.
- Streaming requests include `stream_options: { include_usage: true }` when a workspace context is present; if the provider sends a final usage chunk, exact tokens are recorded. If it does not, tokens are estimated from the prompt and generated text and counted in `estimatedRequests`.
- Cached responses (`LLM_CACHE`) do not consume provider tokens and are not charged to the token ledger.
- Local OpenAI-compatible servers (llama.cpp) may or may not report usage; estimates keep the card useful either way.

## Sources

`LlmUsageContext` (`{ teamId?, source? }`) is passed by:

| Source | Where |
| --- | --- |
| `live_agent` | live browser agent (streaming) |
| `mapped_agent` | mapped screen agent (streaming) |
| `generate_demo` | URL → demo generation |
| `findings_suggestion` | knowledge-gap fix suggestions |
| `video_translation` | translated promo/highlight captions |

Only calls with a workspace `teamId` are recorded. If the provider omits usage, the entry is still recorded as estimated.

## Stripe token meter

Set `STRIPE_SECRET_KEY` and (optionally) `STRIPE_TOKEN_METER_EVENT_NAME` (default `remona_llm_tokens`). Each team stores `tokenMetering`:

```json
{
  "periodStart": "2026-12-01T00:00:00.000Z",
  "reportedTokens": 333,
  "lastReportedAt": "2026-12-18T14:02:11.000Z",
  "lastEventId": "remona-tokens-team_abc-2026-12-01-333"
}
```

- `pendingTokens = max(0, totalTokens - reportedTokens)` for the current UTC month.
- `POST /api/billing/tokens/report` (owner/admin) reports only the delta as a Stripe meter event; missing config/customer returns 400, Stripe failures return 502 and keep the pending delta for retry.
- Identifiers are `remona-tokens-<teamId>-<YYYY-MM-DD>-<cumulativeTarget>`, so retries are idempotent on Stripe's side.
- The demo-minute meter and token meter are independent: each has its own event name and persisted reported total, and the optional scheduler reports both when `REMONA_USAGE_REPORT_INTERVAL_MS > 0`.
- `/api/billing` includes `tokenMetering` with `{ configured, eventName, periodStart, currentTokens, reportedTokens, pendingTokens, customerConfigured, lastReportedAt, lastEventId, lastError }`; `/api/health` exposes `billing.tokenMetering` and `billing.tokenMeterEventName`.

## API / UI

- `GET /api/usage` → `usage.tokens` and `usage.tokenSources`
- `GET /api/billing` → the same inside `usage`, plus `tokenMetering`
- `POST /api/billing/tokens/report` → report pending tokens to Stripe
- Dashboard **Billing & usage** → **LLM token usage** and **LLM token metering (Stripe)** cards
- Team data is reset automatically when the UTC month changes

## Limits

- Token usage is per workspace/month, not per demo/session or per model; model attribution is not stored yet.
- Estimates are approximate; use provider usage for billing accuracy.
- Pricing/cost in currency is not calculated; attach a Stripe usage-based price to the token meter event name to price it.
- The ledger is stored in `data/db.json` / the Postgres state row; deleting the team removes it.
- Only one worker should report a given workspace at a time; the identifier dedupes identical retries, but concurrent reports with different cumulative targets are not locked.

## Tests

`tests/token-metering.test.mjs` uses a mock LLM to cover exact non-streaming usage (`generate_demo`), streamed usage from an SSE usage chunk (`mapped_agent`), non-streaming usage from a finding suggestion (`findings_suggestion`), `/api/usage`, `/api/billing` and source breakdowns. `tests/token-billing.test.mjs` uses a mock Stripe API to cover token meter reporting: event name/payload/identifier, no-op second report, independent minute meter, failure recording/retry and final pending zero.
