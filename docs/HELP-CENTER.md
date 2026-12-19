# Demo → Help Center / Docs

Turn a demo into a shareable, embeddable help article, onboarding guide or FAQ from the demo configuration, recent session transcripts and approved knowledge.

## What gets generated

`POST /api/flows/:id/help-docs/generate` accepts `{ kind?: "article" | "onboarding" | "faq", title?: string, useTranscripts?: boolean, publish?: boolean }`.

Generation uses:

- **Demo overview** — `product`, `goal` and `opening`.
- **Walkthrough steps** — recorded mapped screens (title, caption, image, screen id) or scripted step lines (`say`).
- **Approved knowledge** — sentence chunks become a key-details bullet section.
- **FAQ answers** — from `goldenQuestions` (falling back to `expected` when retrieval is unknown) and recent non-internal session transcript user questions that contain `?`; answers come from `answerFromKnowledge`. When no answer exists a starter FAQ from the product/opening is added.
- **Generated metadata** — screens, steps, knowledge chars, sessions, golden questions and transcript-derived question counts.

FAQ kind skips the walkthrough steps and focuses on answers; onboarding uses a checklist/getting-started section; article includes the full walkthrough.

## API

Dashboard auth (all docs are workspace-scoped through the demo team):

- `GET /api/flows/:id/help-docs` — list docs for a demo, newest first, with share URLs and embed snippet.
- `POST /api/flows/:id/help-docs/generate` — generate a new draft (or published when `publish: true`). Returns `201` with `{ doc, docs }`.
- `GET /api/help-docs/:id` — one doc with generated metadata.
- `PATCH /api/help-docs/:id` — edit `title`, `kind`, `summary`, `sections`, `steps`, `faq` or `language`; the public slug stays stable.
- `DELETE /api/help-docs/:id` — delete a doc.
- `POST /api/help-docs/:id/publish` — publish; returns `publicUrl`, `embedUrl` and `embedSnippet`. Publishing is idempotent and preserves the first `publishedAt`.
- `POST /api/help-docs/:id/unpublish` — revert to draft; public route returns `404`.

Public:

- `GET /api/public/help/:slug` — published doc only (`id`, `slug`, `title`, `kind`, `summary`, `sections`, `steps`, `faq`, dates, view count) plus `demo` link when the source demo is active. Increments `viewCount`. Drafts and deleted docs return `404`.

API-key v1:

- `GET /api/v1/demos/:demo/help-docs`
- `POST /api/v1/demos/:demo/help-docs/generate`
- `POST /api/v1/demos/:demo/help-docs/:docId/publish`
- `POST /api/v1/demos/:demo/help-docs/:docId/unpublish`
- `DELETE /api/v1/demos/:demo/help-docs/:docId`

Manage payloads include:

```json
{
  "publicUrl": "https://remona.example.com/help/acme-invoicing-help-center",
  "embedUrl": "https://remona.example.com/help/acme-invoicing-help-center?embed=1",
  "embedSnippet": "<iframe src=\"...\" style=\"width:100%;min-height:720px;border:0\" loading=\"lazy\"></iframe>"
}
```

## Public page and embed

- `/help/:slug` renders the public help center page with sections, step-by-step walkthrough images, FAQ accordions, and a CTA to try the live demo.
- `/help/:slug?embed=1` (also `/help/:slug/embed`) renders a chrome-less embeddable version for the iframe snippet.
- Drafts and unpublished docs are not visible publicly.

## Admin UI

In the demo editor's **Flow & script** tab, **Help center / Docs** lets you choose article/onboarding/FAQ, optionally set a title, generate a doc, inspect status/FAQ/step counts, **Open**, **Copy link**, **Copy embed**, **Publish/Unpublish** and **Delete**.

## Storage

Docs are stored in the shared `helpDocs` collection (JSON/Postgres state) with up to 2,000 entries retained. Public slugs are unique, derived from the title, and capped at 80 characters.

## Verification

`tests/help-docs.test.mjs` covers article generation from screens + golden questions + a real WebSocket session transcript, draft privacy, PATCH, publish/unpublish, public view counting, SPA routes, onboarding/FAQ variants, unique slugs, deletion and the v1 API with bearer key.
