# Trust Center

A public, self-service security and compliance page for a workspace. Visitors can ask
security/privacy questions and the Trust Center agent answers **only from the workspace's
approved knowledge**; documents can be public, email-gated or NDA-gated, and every question,
document view and denied request is recorded for audit.

## Public page

- `GET /trust/<slug>` — served by the Remona frontend (site/layout + ask form + document list).
- `GET /api/trust/<slug>` — public JSON: headline, intro, contact email and document metadata
  (never the approved knowledge or gated content).
- `POST /api/trust/<slug>/ask` — `{ question, email?, name?, company? }` → `{ answer, answered,
  usedLlm, requestId, contactEmail }`.
- `POST /api/trust/<slug>/documents/<docId-or-slug>/access` —
  `{ email?, name?, company?, signerName?, ndaAccepted?, note? }`.
  - `public`: returns the document immediately.
  - `email`: requires a valid work email.
  - `nda`: requires a valid work email **and** `ndaAccepted: true`; otherwise `403` with the NDA
    text. The response includes `access.eventId`, `gate`, `ndaAccepted`, `signerName`.
  - Response document shape: `{ id, slug, title, description, category, gate, content?, url?, updatedAt }`.

When the Trust Center is disabled (`enabled: false`), every `/api/trust/<slug>*` route returns
`404`. Public endpoints are rate-limited with the leads bucket (`RATE_LIMIT_LEADS_PER_MIN`).

## Agent behaviour

The agent uses `settings.knowledge` only:

- With an LLM configured, it sends a strict system prompt instructing the model to answer from
  approved knowledge, return JSON `{ "answer", "answered" }` and set `answered: false` when the
  knowledge does not contain the answer. LLM usage is recorded with source `trust_center`.
- Without an LLM (or if the model call fails), it uses the deterministic
  `answerFromKnowledge` retrieval fallback.
- Unanswered questions are logged with `answered: false`, `status: 'open'` and are surfaced in
  the admin Requests & audit list for follow-up; the response returns `contactEmail`.

## Admin API (staff)

Auth follows the usual workspace rules (`requireStaff`: open when auth is disabled, owner/admin
when team auth is enabled).

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/trust-center` | Settings, documents, stats, public URL and recent access events. |
| `PATCH` | `/api/trust-center` | Update `enabled`, `slug`, `headline`, `intro`, `knowledge` (≤ 60k chars), `contactEmail`. Slugs are unique across workspaces. |
| `POST` | `/api/trust-center/documents` | Create a document. `title` and (`content` or `url`) are required; `gate` is `public`, `email` or `nda`; optional `slug`, `description`, `category`, `ndaText`. |
| `PATCH` | `/api/trust-center/documents/:id` | Edit a document. |
| `DELETE` | `/api/trust-center/documents/:id` | Delete a document (access history is retained). |
| `GET` | `/api/trust-center/access` | Filterable audit log (`kind`, `status`, `q`, `limit`) plus stats. |
| `PATCH` | `/api/trust-center/access/:id` | Mark an event `resolved`/`open` and save an internal `note`. |
| `GET` | `/api/trust-center/access/export?format=csv\|json` | Export the filtered access log. |

`GET /api/privacy/policy` also reports the Trust Center (`enabled`, `slug`, `publicUrl`, document
count).

## Storage and audit

The JSON store (and the shared Postgres state row) gains three collections:

- `trustCenters` — one settings record per workspace (`teamId`, `slug`, `knowledge`, ...).
- `trustDocuments` — gated documents with `gate`, `content`/`url`, optional `ndaText`.
- `trustAccess` — append-only access log capped at 10,000 events: `kind` (`question`,
  `document_view`, `document_denied`), contact details, question/answer, document, gate,
  `ndaAccepted`, `signerName`, IP/user-agent, status and note.

Standard workspace audit events are also written (`trust.question_asked`,
`trust.document_viewed`, `trust.document_denied`, settings/document changes, access export), so
the workspace's existing `/api/audit` log and export include them.

## Admin UI

**Dashboard → Trust Center** (`web/src/TrustCenterAdmin.tsx`):

- Settings form: publish toggle, public slug/URL, headline, intro, approved knowledge,
  contact email.
- Document manager: list with gate badges, add/edit form (title, slug, category, description,
  gate, content/link, NDA text), delete.
- Requests & audit: stats (questions, unanswered, views, denied), filters by kind/status/search,
  CSV/JSON export, per-event mark resolved/reopen and internal note.

The public page (`web/src/site/SiteTrust.tsx`) renders the shell, ask form, answer card,
document cards with gate badges, and the inline access flow (email fields, NDA text, signer
name and acceptance checkbox, returned document content or link).

## Tests

`tests/trust-center.test.mjs` covers:

- settings/defaults, public payload hiding knowledge and gated content;
- approved-knowledge answers, unknown answers, invalid email validation;
- public/email/NDA document gating, NDA denial with returned text, acceptance with signer;
- audit stats, filtering, status/note updates, CSV/JSON export, policy JSON, disabled 404s,
  slug validation;
- LLM answer path against a mock model server (approved knowledge, unknown handling).

```bash
pnpm build
node --test tests/trust-center.test.mjs
```
