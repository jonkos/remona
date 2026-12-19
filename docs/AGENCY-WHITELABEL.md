# Agency and white-label portal

Remona can present itself as an agency's own product for clients. Each workspace controls its own brand name, logo, colors, support email and client portal. Demos, sessions, usage and billing stay isolated per workspace.

## Client portal

Open **Team → Workspace → Agency / white-label portal**, set a **Portal slug** (for example `northstar`) and save. The public portal is then available at:

```
https://your-remona-host/portal/northstar
```

The portal shows only that workspace's demos that are:

- active (`status: "active"`), and
- published to the gallery (`listed: true`).

It includes the workspace's brand name, logo, support email and colors. The portal is served by `GET /api/portal/:slug` and is the same URL the site uses for `/portal/<slug>`.

## Branding fields

| Field | Where it appears |
| --- | --- |
| `brandName` | Portal header/hero/footer, demo widget logo text, dashboard sidebar |
| `logoUrl` | Portal header, demo widget logo, dashboard sidebar (`/images/...`, `http(s)://`, or PNG/JPEG/WebP data URL) |
| `primaryColor` | Portal primary buttons and footer, demo widget primary buttons |
| `accentColor` | Portal highlights and demo widget orb/accents |
| `supportEmail` | Portal header, hero, footer and demo widget lobby (mailto link) |
| `hidePoweredBy` | Hides “Powered by Remona” on the portal and demo widget |

Colors must be 3- or 6-digit hex values. Short values are expanded (for example `#AbC` → `#aabbcc`). Invalid colors, logo URLs, support emails and portal slugs are rejected with HTTP 400.

## API

Update the workspace with `PATCH /api/team`:

```bash
curl -X PATCH "$REMONA_URL/api/team" \
  -H 'Content-Type: application/json' \
  -d '{
    "portalSlug": "northstar",
    "branding": {
      "brandName": "Northstar Demos",
      "logoUrl": "https://cdn.example.com/northstar.svg",
      "primaryColor": "#0f766e",
      "accentColor": "#14b8a6",
      "supportEmail": "hello@northstar.example",
      "hidePoweredBy": true
    }
  }'
```

- Portal slug: 2–48 lowercase letters, numbers or hyphens; normalized from the input and unique across workspaces.
- Send an empty string for `portalSlug` to disable the portal.
- Omit a branding field to keep its current value; send an empty string for text fields or `false` for `hidePoweredBy` to clear it.
- `GET /api/team` returns the saved workspace branding.

Public endpoints:

```
GET /api/portal/:slug        # branding + active listed demos for that workspace
GET /api/d/:demo             # includes flow.branding for the public demo widget
GET /api/gallery             # each item includes its portal when one is configured
```

## Embed and widget

The public demo widget receives `flow.branding` from `/api/d/:demo` and applies `brandName`, `logoUrl`, `primaryColor`, `accentColor`, `supportEmail` and `hidePoweredBy`. The embed launcher also adopts the workspace's primary and accent colors when it can read the public demo.

Agency client demos therefore look like the agency's product while Remona remains the shared engine underneath. Cross-workspace copies (forks) do not copy the source workspace's branding or cloned voice profile; the fork uses the target workspace's branding.
