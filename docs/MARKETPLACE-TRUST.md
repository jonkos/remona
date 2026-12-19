# Marketplace trust: verified authors, reviews, featured collections and private team catalog

Remona's template marketplace is public discovery plus private workspace installs. D7 adds trust signals and a private catalog.

## Verified authors

Each workspace has one marketplace author profile (`Team.marketplaceAuthor`) used on all of its public templates.

- `GET /api/marketplace/author` — current profile and, if a token exists, DNS instructions (owner/admin only).
- `PATCH /api/marketplace/author` — save `displayName`, `website` (http/https URL) and `supportEmail`. Changing `website` clears any prior verification and token.
- `POST /api/marketplace/author/verify/request` — creates a token and returns the record to publish:
  - Name: `_remona-author.<website-host>`
  - Value: `remona-author=<token>`
- `POST /api/marketplace/author/verify` — resolves the TXT record and, on match, sets `verified` and `verifiedAt`.

Public template payloads (`GET /api/marketplace/templates`, `/api/gallery`, `/api/portal/:slug`, collections) include:

```json
"author": {
  "displayName": "Acme RevOps",
  "verified": true,
  "website": "https://acme.com",
  "supportEmail": "support@acme.com",
  "verifiedAt": "2026-01-01T00:00:00.000Z"
}
```

The private verification token is never exposed publicly. Custom resolvers can be configured with `REMONA_DNS_SERVERS`.

## Ratings and reviews

- `GET /api/marketplace/templates/:slug/reviews` — public visible reviews and `summary` (`average`, `count`, per-star `distribution`).
- `POST /api/marketplace/templates/:slug/reviews` — fields: `authorName` (required), `rating` (1–5), optional `email`, `title`, `body`.
  - One review per email per template (posting again with the same email updates it).
  - Reviewing a template from your own workspace is rejected when authenticated.
  - Authenticated reviewers whose workspace forked the template get `verifiedInstall: true`.
  - Rate-limited per IP with `RATE_LIMIT_REVIEWS_PER_MIN` (default 20) under the `reviews` bucket.
  - Emails are stored for deduplication and ownership visibility, never returned in public payloads.
- `GET /api/flows/:id/reviews` — owner/admin view including emails and hidden reviews.
- `PATCH /api/marketplace/reviews/:id` `{ "hidden": true|false }` — hide or restore a review on your own template.
- `DELETE /api/marketplace/reviews/:id` — permanently remove a review on your own template.

Template cards include `rating: { average, count, distribution }`; hidden reviews are excluded from public averages.

## Featured collections

Staff (owner/admin) curate public collections of listed templates.

- `GET /api/marketplace/collections` — visible public collections, featured first, with resolved template payloads. Empty collections are omitted.
- `POST /api/marketplace/collections` — `{ name, description?, templateIds?, featured? }`.
- `PATCH /api/marketplace/collections/:id` — update name, description, template IDs or featured.
- `DELETE /api/marketplace/collections/:id` — remove a collection.

Only IDs of existing demos are stored; the public endpoint exposes only demos that are currently listed and active. The public gallery renders a **Featured collections** strip, and Library shows collection chips that filter the template grid. Workspace admins can create, feature/unfeature and delete collections from **Library → Template marketplace → Manage featured collections**.

## Private team catalog

Editor → **Marketplace template details** has **List in this workspace's private team catalog**. It sets `marketplace.teamCatalog: true` and does not make the demo public unless `listed` is also set.

- `GET /api/marketplace/private` — owner/admin list of workspace demos marked `teamCatalog`.
- `POST /api/marketplace/private/:id/fork` — installs a private fork from a workspace team-catalog demo, incrementing the source install counter and preserving fork lineage like public template installs.

Library shows a **Team catalog** section with **Install private fork** when the workspace has catalog entries. The section and endpoints are staff-only and never exposed on the public gallery.

## Verification

`tests/marketplace-trust.test.mjs` starts a local DNS TXT server and covers author verification, reviewer upsert/dedup, rating aggregation, moderation, collections and private catalog forks.
