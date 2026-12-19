# Multi-channel share and embed kit

Every demo can be distributed from one place without manually building links for each channel.

## API

`GET /api/flows/:id/share-kit` returns:

```json
{
  "flow": { "id": "…", "name": "Acme Invoicing", "slug": "acme-demo", "url": "https://host/d/acme-demo" },
  "channels": {
    "website": "<script src=\"…/embed.js\" data-demo=\"acme-demo\" data-label=\"Talk to …\" async></script>",
    "inline": "<div id=\"demo\" style=\"height:720px\"></div>\n<script … data-mount=\"#demo\" …></script>",
    "email": "<a href=\"…?utm_source=email&utm_medium=signature&utm_campaign=acme-demo\" …>…</a>",
    "slack": "<…?utm_source=slack|Acme Invoicing> — live interactive demo",
    "teams": "[Acme Invoicing — live interactive demo](…?utm_source=teams)",
    "whatsapp": "Acme Invoicing — live demo: …?utm_source=whatsapp…",
    "sms": "Try Acme Invoicing: …?utm_source=sms…",
    "qr": "/api/qr?text=…%3Futm_source%3Dqr…&size=6",
    "qrUrl": "…?utm_source=qr&utm_medium=print&utm_campaign=acme-demo",
    "direct": "https://host/d/acme-demo",
    "tracking": { "email": "…", "slack": "…", "teams": "…", "whatsapp": "…", "sms": "…", "qr": "…" },
    "label": "the demo agent"
  }
}
```

Every tracked channel adds `utm_source`, `utm_medium` and `utm_campaign` (the demo slug/name), so sessions and links can be attributed by channel. The demo name is HTML-escaped in the email snippet; missing/unknown demos return 404.

## Dashboard

**Library → Embed** opens **Share & embed · <demo>** and loads the kit:

- Website button script and inline embed snippets with **Copy** buttons.
- Email signature HTML (copy HTML).
- Slack message, Microsoft Teams message, WhatsApp/chat text and SMS text (copy each).
- QR code rendered from `/api/qr` (SVG, printable), with **Open QR SVG** and **Copy QR link**.
- Direct link and a link-with-visitor-tracking example (`?uid={user_id}&utm_source=…`).

The QR generator uses the local `qrencode` binary; if it is not installed, `/api/qr` returns 503 and the dialog shows the loading/QR link state.

## Tests

`tests/share-kit.test.mjs` verifies the API payload (embed snippets, email escaping, Slack/Teams markup, UTM parameters for every channel, QR URL, 404 for missing demos) and drives the dashboard dialog with Playwright (channel sections, populated snippets, loaded QR image, no page errors or horizontal overflow).
