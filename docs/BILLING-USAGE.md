# Billing, usage limits and invoices

## Limits, warnings and estimate

`GET /api/billing` (and `/api/usage`) returns the current workspace period plus:

- `limits.minutes` / `limits.seats` — `{ used, limit, remaining, percent, status }` where `status` is `ok`, `warning` (≥ 80%) or `over` (used ≥ limit).
- `warnings` — user-facing messages for ≥ 80% usage and reached limits (minutes block new sessions; seats block members/invites).
- `estimate` — `{ plan, planName, monthlyPrice, currency, periodStart, currentPeriodEnd, includedMinutes, usedMinutes, overMinutes, seatsUsed, seatLimit, estimatedPlanTotal, note }`. The plan price is included in the estimate; minutes above the included allowance are billed by the configured Stripe meter/plan.

The dashboard **Billing & usage** view shows warning banners, minute/seat progress bars with warning/over states, the estimate/renewal summary and **Export usage CSV/JSON** buttons.

## Usage export

```bash
curl "https://remona.example.com/api/billing/usage/export?format=csv" -H "Cookie: od_session=..."
curl "https://remona.example.com/api/billing/usage/export?format=json"
curl "https://remona.example.com/api/v1/usage/export?format=json" -H "Authorization: Bearer $REMONA_API_KEY"
```

- JSON: `{ exportedAt, team, periodStart, usage, limits, warnings, estimate, tokenSources, byDemo }` where `byDemo` has sessions/minutes/emails/ready/completed per demo for the current period.
- CSV: a `record=summary` row plus one `record=demo` row per demo with columns `record, period_start, team_id, plan, demo_id, demo_name, sessions, minutes, emails, ready, completed, minutes_used, minutes_limit, seats_used, seat_limit, token_total, token_requests, estimated_plan_total_usd`.
- Dashboard export routes require staff (`owner`/`admin`) and audit `billing.usage_exported`; the `/api/v1` route accepts API keys/OAuth tokens scoped to the workspace.

## Stripe invoices

`GET /api/billing/invoices?limit=10` (staff) lists recent invoices for the workspace's linked Stripe customer:

```json
{
  "ok": true,
  "configured": true,
  "customerConfigured": true,
  "invoices": [
    {
      "id": "in_123",
      "number": "INV-001",
      "status": "paid",
      "amountDue": 2900,
      "amountPaid": 2900,
      "currency": "USD",
      "created": "2026-01-01T00:00:00.000Z",
      "periodStart": "...",
      "periodEnd": "...",
      "hostedInvoiceUrl": "https://invoice.stripe.com/...",
      "invoicePdf": "https://..."
    }
  ]
}
```

If Stripe or the workspace customer is missing, the response is `{ ok: false, configured, customerConfigured, invoices: [], detail }`. The dashboard Billing page loads invoices automatically and has a **Refresh invoices** button plus links to the hosted invoice/PDF. Amounts are returned in Stripe's smallest currency unit and the currency is uppercased.

`src/billing.ts` (`listStripeInvoices`) uses `STRIPE_SECRET_KEY` and `STRIPE_API_BASE` (mock fixture in tests). Stripe webhook `checkout.session.completed` links `stripeCustomerId` and plan; `customer.subscription.updated`/`deleted` update status/plan.

Tests: `tests/billing-usage.test.mjs` covers seat-limit warnings before linking Stripe, usage CSV/JSON export (dashboard + API key), invoice listing through a mock Stripe API, and the linked-customer plan/estimate flow.
