# Knowledge connectors

Instead of pasting documentation, a demo can import approved product knowledge directly from a docs source. Five connectors are supported:

| Provider | What it reads | Credentials |
| --- | --- | --- |
| `github` | Markdown/MDX/HTML/text files from a repository path, recursing into folders | optional token for private repos (`GITHUB_TOKEN` fallback) |
| `notion` | Notion pages as blocks (headings, paragraphs, lists, code, callouts, child blocks) | Notion integration token (`NOTION_TOKEN` fallback) |
| `zendesk` | Help Center articles (`/api/v2/help_center/articles.json`) | optional agent email + API token for private help centers |
| `confluence` | Pages in one space (`/rest/api/content?type=page&spaceKey=...`) | optional email + API token for Confluence Cloud (`CONFLUENCE_EMAIL`/`CONFLUENCE_API_TOKEN`) |
| `gitbook` | Public docs site: reads `sitemap.xml` and imports up to 20 pages | none |

## Using it

Dashboard → **Edit demo** → **Knowledge** → **Knowledge connectors**:
1. Pick a provider and fill its fields.
2. Optionally raise **Max pages** (1–30; GitBook max 20).
3. Tick **Replace existing knowledge** to overwrite instead of append.
4. **Sync from …** appends the imported text (up to ~50k characters, total knowledge capped at 60k) and stores a sync record on the demo.

Credentials are used only for that request and are never written to the flow or the sync history. The last five syncs are returned on flow summaries as `knowledge_syncs` (`provider`, `source`, `at`, `pages`, `chars`, `warnings?`, `truncated?`), and the dashboard shows them under the connector form.

## API

```http
POST /api/flows/<flow-id>/knowledge/connectors
POST /api/v1/demos/<demo>/knowledge/connectors   # write API key, same JSON
```

```json
{
  "provider": "github",
  "owner": "acme",
  "repo": "product-docs",
  "path": "docs",
  "ref": "main",
  "maxPages": 12,
  "replace": false
}
```

Example for GitBook:

```json
{ "provider": "gitbook", "baseUrl": "https://docs.acme.com", "maxPages": 12 }
```

Response:

```json
{
  "connector": {
    "provider": "github",
    "source": "github:acme/product-docs/docs@main",
    "pages": 12,
    "chars": 18432,
    "text": "…",
    "warnings": [],
    "truncated": false
  },
  "sync": { "provider": "github", "source": "…", "at": "…", "pages": 12, "chars": 18432 },
  "knowledge_length": 20511
}
```

- API v1 also returns `demo` with updated `knowledge_syncs`.
- MCP tool `sync_knowledge_connector` accepts `{ demo, provider, ...connectorFields, replace?, maxPages? }`.
- Invalid provider, missing required fields and provider HTTP errors return 400 with the provider message.

### Provider fields

| Provider | Fields |
| --- | --- |
| `github` | `owner`, `repo`, `path`, `ref`, `token`, `maxPages` |
| `notion` | `pageIds` (comma-separated or array; empty = search shared pages), `token`, `maxPages` |
| `zendesk` | `subdomain` or `baseUrl`, `email`, `token`, `locale`, `maxPages` |
| `confluence` | `baseUrl`, `spaceKey`, `email`, `token`, `maxPages` |
| `gitbook` | `baseUrl`, `sitemapPath` (default `/sitemap.xml`), `maxPages` |

## Security and offline mode

- Connector sync is an explicit workspace action; only workspace owners/admins can edit demo knowledge in the dashboard, or an API key with write scope can call v1/MCP.
- In `REMONA_OFFLINE=on`, connector hosts other than loopback are blocked; local staging Confluence/Zendesk/GitBook endpoints on `127.0.0.1`/`localhost` still work.
- Connectors fetch only the configured source; they do not crawl unrelated links. GitBook imports pages listed in the site's sitemap.
- Sync history never stores tokens or passwords; keep credentials in environment variables where possible.
- Provider credentials should be least-privilege read-only tokens (GitHub repo contents read, Notion read access, Zendesk agent read, Confluence space read).
