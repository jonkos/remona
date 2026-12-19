# Signed/expiring links and custom domains

## Signed and expiring share links

Named share links (`/l/<code>`) can now carry an expiry and an HMAC signature:

```bash
curl -X POST https://remona.example.com/api/flows/<id>/links \
  -H "Content-Type: application/json" \
  -d '{"name":"Signed launch","signed":true,"ttlHours":24}'
```

`POST /api/flows/:id/links` accepts:

- `name` — label shown in the dashboard.
- `ttlHours` — expiry in hours (1–43800). `expiresAt` (ISO date) takes precedence when both are sent; expiry must be in the future.
- `signed: true` — generate an HMAC-signed URL. Signed links default to a 7-day expiry when no expiry is supplied.

The generated URL looks like `/l/<code>?exp=<unix-seconds>&sig=<base64url-hmac>`. The signature covers the link code and `exp` and uses the per-install media/link secret. Responses from `GET /api/flows/:id/links` and `POST`/`PATCH /api/links/:id` include the signed URL, `expiresAt`, `signed` and `expired` flags.

Access checks:

- `GET /l/:code` returns `410` when the link expiry has passed and `403` when a signed link's `exp`/`sig` is missing or invalid.
- `POST /api/d/:key/sessions` also rejects expired links (`410`) and invalid/missing signatures on signed links (`403`) when `linkCode`/`remona_link` is used. The `/l` redirect forwards `exp` and `sig` to the demo URL so the widget passes them through with the session source.
- `PATCH /api/links/:id` can rename a link and update `expiresAt`/`ttlHours`/`signed` without changing its address. Invalid/past expiry is rejected with `400`.
- Removed links still resolve (soft removal) until expiry, preserving already-shared links.

In the dashboard **Editor → Links & share → Named share links**, choose an expiry, optionally tick **Sign the link**, and the list shows signed/expiry status and the signed address.

## Custom domains

Workspaces can attach custom hostnames and route them to a demo or the agency portal.

```bash
curl -X POST https://remona.example.com/api/domains \
  -H "Content-Type: application/json" \
  -d '{"hostname":"demo.yourcompany.com","demoId":"<demo-id>"}'
```

Endpoints (staff/owner required when team login is enabled):

- `GET /api/domains` — list domains with `instructions` (`txtName`, `txtValue`, `cnameName`, `cnameTarget`, root URLs) plus `dnsServers` and `publicHost`.
- `POST /api/domains` — add `hostname` (normalized from URL or hostname) and optional `demoId`. Without `demoId` the domain root serves the workspace portal. Duplicate hostnames across workspaces are rejected (`409`); invalid hostnames `400`.
- `POST /api/domains/:id/verify` — checks DNS:
  - TXT `_remona.<hostname>` containing `remona-verify=<token>`, or
  - CNAME `<hostname>` pointing to the Remona public host.
  The result updates `status` (`pending`/`verified`/`failed`), `verifiedAt`, `lastCheckedAt` and `lastError`, and writes `domain.verified` / `domain.verification_failed` audit events.
- `DELETE /api/domains/:id` — removes the domain (`domain.removed` audit event).
- `GET /api/domains/resolve?host=...` — public lookup returning whether the hostname is verified and the mapped `demoSlug` / `portalSlug`. Useful for reverse proxies and edge routing.

When a request's `Host` matches a **verified** domain, Remona routes root paths:

- `GET /` and `GET /portal` redirect to `/d/<demo-slug>` when the domain is attached to a demo, otherwise to `/portal/<portalSlug>` when the workspace has a portal slug.

In production, terminate TLS and forward the custom hostname to Remona (keeping the `Host` header). Point the DNS record at the same reverse proxy as Remona. For self-hosted/private DNS, set `REMONA_DNS_SERVERS` to a comma-separated list of `host[:port]` resolvers used for verification.

Dashboard **Developers → Custom domains** lets you add a domain, pick the demo served at its root, copy the TXT/CNAME values, verify DNS and remove domains. Signed links and domains are included in audit events where applicable. The verification test uses a local DNS fixture (`tests/signed-links-domains.test.mjs`).
