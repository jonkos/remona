# Public gallery and forks

Remona can publish active demos in a public, English-language gallery and let teams fork any demo as a starting point.

## Publishing a demo

1. Open the demo in the dashboard editor → **Basics**.
2. Tick **List this demo in the public gallery so anyone can try it and fork it as a template**.
3. Save. The demo must have status `active` to appear.

The flag is stored on the flow as `listed` and can also be set through the API:

```bash
curl -X PATCH "$REMONA_URL/api/flows/<flow-id>" \
  -H 'Content-Type: application/json' \
  -d '{"listed": true, "status": "active"}'
```

`GET /api/gallery` returns only `listed: true` + `active` demos, newest update first. Each item includes:

- `id` — the demo id, used for template/fork actions
- `slug` / `token` — the live demo key
- `name`, `product`, `goal`, `presenter`, `mode`, `language`
- `screens` — number of recorded screens
- `preview_image` — first screen image, when present
- `url` — public `/d/<slug>` link

Pausing or archiving a demo removes it from the gallery immediately; other demos remain listed until changed. The gallery page is `/gallery` and is linked from the site header, mobile menu and footer.

## Forking a demo

A fork copies the demo into a new `paused`, unlisted draft in the caller's workspace. It keeps the script, screens, knowledge, sandbox, settings and branding, and gets a unique `<slug>-fork` slug. Editing the fork does not change the source demo. A cross-workspace fork does not carry the source workspace's cloned `voiceProfileId`; pick a voice in the fork's own workspace.

Ways to fork:

- **Dashboard**: Library → **Fork** on a demo card, or **Start from a template** in the Library creator (cards come from the public gallery). The new draft opens in the editor; activate it when ready.
- **Template deep link**: `/admin?template=<gallery-slug>` opens the dashboard and forks that public demo into the current workspace.
- **Dashboard API**: `POST /api/flows/<flow-id>/fork`
- **Template API**: `POST /api/flows/from-template/<gallery-slug>` (any active listed demo, into the caller's workspace)
- **API v1**: `POST /api/v1/demos/<demo>/fork` (write key)
- **MCP**: `fork_demo` with `{ "demo": "<demo-id-or-slug>" }`
- **Public gallery**: each card opens the live demo or links to `/admin?template=<slug>` to start from it.

```bash
curl -X POST "$REMONA_URL/api/v1/demos/acme-demo/fork" \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

The response contains the new draft (`status: "paused"`, `listed: false`). A fork does not copy sessions, analytics or deals.

## Notes

- Gallery items and previews are publicly visible; do not list a demo containing private screens, customer data or secrets.
- Demo links already handle personalization and tracking; listing a demo does not change its tracking behavior.
- Cover the flow with `tests/gallery.test.mjs` (server + API v1 + MCP) and `tests/site.test.mjs` (site navigation) before releases.
