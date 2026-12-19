# Template marketplace and private forks

Demos listed in the public gallery can carry marketplace metadata and be installed as private forks.

## Marketplace metadata

Add metadata to a demo via the editor (**Basics → Marketplace template details**) or `PATCH /api/flows/:id`:

```json
{
  "listed": true,
  "status": "active",
  "marketplace": {
    "category": "Sales",
    "tags": ["crm", "outbound"],
    "description": "A complete outbound sales walkthrough.",
    "author": "Acme RevOps",
    "featured": true
  }
}
```

- `listed` + `status: "active"` makes the demo visible in `/api/gallery` and `/api/marketplace/templates`.
- `marketplace` fields are sanitized (`category` 40 chars, tags up to 10, description 600 chars, author 120 chars). `installs` is maintained by the server; the editor/API preserves the existing count instead of trusting client input.
- `GET /api/marketplace/templates` returns:
  - `templates` — public gallery shape plus `marketplace`, `forked_from` and `updated_at`;
  - `categories` / `tags` with counts;
  - `total`, `limit`, `offset`.
  - Query filters: `q`, `category`, `tag`, `sort=popular|newest|name`, `limit` (max 100) and `offset`.
- The public `/gallery` page reads `/api/gallery`, which now includes marketplace metadata so cards can show category, tags and description.

## Installing as a private fork

```bash
curl -X POST https://remona.example.com/api/marketplace/templates/<slug-or-id>/fork \
  -H "Authentication: Bearer $REMONA_API_KEY"
```

(or `POST /api/flows/from-template/:slug`). Installing:

- creates a new demo in the caller's workspace with `status: "paused"`, `listed: false`, `privateFork: true`, an unlisted slug and a copy of steps, branches, screens, sandbox, branding, A/B config, etc.;
- records `forkedFrom: { demoId, name, slug?, at }` for lineage;
- does not copy the source marketplace listing/metadata;
- increments the source template's `marketplace.installs` and writes audit event `marketplace.template_installed` (or `flow.forked_template`);
- never exposes the new fork in `/api/gallery` or `/api/marketplace/templates` while it is unlisted/paused.

Workspace-internal forks (`POST /api/flows/:id/fork`) follow the same private-fork rules and increment installs when the source is a listed template.

A private fork can be published explicitly later by setting `listed: true` and `status: "active"` with its own `marketplace` metadata; this clears `privateFork` and keeps the original `forkedFrom` lineage.

## Lineage

- `GET /api/flows/:id/forks` returns `{ source, forkedFrom, forks }` — the source info, the demo's own fork origin (if any), and all forks created in that workspace from this demo.
- Flow list/full responses include `marketplace`, `forked_from` and `private_fork`.
- The Library demo card shows a **Private fork** badge for forked demos.

## Dashboard and site

- **Library → Template marketplace**: search, category filter, sort (most installed / newest / A–Z), category/tag/author/install metadata and **Install private fork**.
- **Editor → Basics**: marketplace metadata fields, featured toggle and private-fork lineage.
- **/gallery**: shows category/author, marketplace description, tags and install count.
- Tests: `tests/marketplace-forks.test.mjs` covers catalogue filters, gallery metadata, install counters, private fork defaults, lineage, publishing a fork and validation.
