# CRM-triggered personalized demo links

Turn CRM lead and deal events into private, personalized demo links automatically. A workspace webhook secret authenticates the CRM; buyer context is stored on the server (never in the link URL), links are signed and expiring, and any link can be revoked immediately.

## Setup

1. Open **Dashboard → Developers → CRM-triggered demo links**.
2. Pick a default demo (otherwise the first active demo is used), link lifetime and whether each link should queue a personalized walkthrough video.
3. Choose **Generate secret** and copy the `X-Remona-CRM-Secret` value. It is shown once; only a SHA-256 hash and a short prefix are stored.
4. Copy the endpoint URL: `POST <your Remona URL>/api/crm/events`.

The secret can be rotated at any time. Rotation invalidates the previous secret immediately.

## Send an event

```bash
curl -X POST "$REMONA_URL/api/crm/events" \
  -H "Content-Type: application/json" \
  -H "X-Remona-CRM-Secret: rmcrm_..." \
  -d '{
    "event": "lead.created",
    "provider": "hubspot",
    "lead": {
      "id": "lead-1",
      "email": "ana@acme.com",
      "name": "Ana Petrovic",
      "company": "Acme Inc."
    },
    "deal": { "id": "deal-1", "stage": "qualified", "amount": 4200, "currency": "EUR" },
    "plan": "Pro",
    "goal": "create the first invoice"
  }'
```

Supported events (underscore and hyphen variants are normalized):

- `lead.created` / `lead.captured` / `contact.created`
- `lead.updated` / `contact.updated`
- `deal.created`
- `deal.updated` / `deal.stage_changed` / `deal.moved`

The endpoint also accepts `record`, `data`, `properties` and `contact`/`person`/`deal` wrappers, so generic CRM webhook payloads can be forwarded with light mapping. Use `demo`, `demoId`, `demoSlug` or `flowId` per event to override the default demo. Set `"video": true` to queue a personalized walkthrough video for that event, or `"video": false` to skip it when the workspace enables auto-video.

## Response

The response returns the created or updated link, its signed URL and optional video job:

```json
{
  "ok": true,
  "event": "lead.created",
  "url": "https://app.example.com/l/<code>?exp=...&sig=...",
  "link": {
    "id": "...",
    "code": "...",
    "signed": true,
    "expiresAt": "2026-12-26T...",
    "crm": { "provider": "hubspot", "event": "lead.created", "stage": "qualified" },
    "personalization": { "name": "Ana Petrovic", "company": "Acme Inc.", "goal": "create the first invoice" }
  }
}
```

A repeated event for the same `provider` + external record (deal/lead id or email) updates the existing active link and resets its expiry instead of creating duplicates. If the previous link was revoked, a fresh link is created.

## Privacy and revocation

- Links use a 14-character bearer code plus an HMAC `exp`/`sig` signature. Buyer email, name, company, plan and goal are stored server-side and are not added to the URL by the CRM flow.
- Opening a valid link redirects to the demo with `remona_link` plus the signature parameters. The lobby and session pick up the stored buyer context; an unsigned or tampered link never reveals it.
- `POST /api/links/:id/revoke` revokes a link immediately: `/l/<code>` and new sessions return `410 Gone`. Revoked links create a new code if the CRM sends a later event for the same record.
- The CRM webhook secret is sent in `X-Remona-CRM-Secret` (or `Authorization: Bearer <secret>`), and only its hash is stored in the workspace state.

## Dashboard API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/crm/webhook` | Webhook status, default demo, TTL, auto-video flag and recent CRM links |
| `PATCH` | `/api/crm/webhook` | Update `defaultFlowId`, `defaultTtlHours`, `autoVideo`, `enabled` |
| `POST` | `/api/crm/webhook/rotate` | Rotate and return the new secret once |
| `POST` | `/api/crm/events` | Public webhook authenticated with the CRM secret |
| `POST` | `/api/links/:id/revoke` | Revoke any share link |

## Notes

- `defaultTtlHours: 0` means no time expiry; the default is 168 hours (7 days). Signed links without expiry still carry an HMAC signature with `exp=0`.
- Video exports use the existing durable video queue (`docs/JOB-QUEUE.md`). Set `REMONA_VIDEO_WORKER=external` and run `pnpm video:worker` when rendering outside the web process.
- `REMONA_OFFLINE=on` blocks cloud TTS/LLM use, so video voiceovers fall back to whatever local TTS is available.
