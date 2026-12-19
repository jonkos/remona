# Admin UX: command palette, filters and empty states

The dashboard (`/admin`) keeps dense data navigable with a global command palette, table filters and actionable empty states.

## Command palette

- Press `⌘K` (macOS) or `Ctrl+K` (Linux/Windows), or click **Jump to…** in the sidebar.
- Type to filter commands: **Go to …** for every dashboard view, **Create demo from URL**, **Manual builder**, and **Edit <demo>** for every workspace demo.
- `↑` / `↓` move the highlight, `Enter` runs the command, `Esc` or clicking the backdrop closes it. Matches show their category (`Navigation`, `Action`, `Demo · <status>`).
- The palette is a modal dialog (`role="dialog"`, `aria-modal="true"`) with an accessible search input and listbox.

## Library filters

- **Search demos** matches name, product, goal, slug and id.
- **Status** (`active` / `paused` / `archived`) and **Mode** (`live` / `mapped`) narrow the grid.
- Shows `X of Y demos`; **Clear filters** resets all three. An empty result state explains that no demos match and offers the same clear action.

## Sessions table

- **Search sessions** matches visitor/lead name and email, company, source (`utm_source`), page, summary, session id and demo name.
- **Demo** and **Status** (`With email / lead`, `Ready for a call`, `Completed`, `Active / live`) filter the table.
- **Sort** options: newest first (default), longest first, best rated.
- The count line shows `Showing X of Y sessions`; empty states distinguish "no sessions yet" from "no sessions match filters" and offer **Clear filters**.
- Export CSV/JSON uses the filtered result set.

## Findings

- Search matches question text, demo name, kind and suggested fix.
- Empty states distinguish no findings yet from no search matches, with **Clear search**.

## Tests

`tests/admin-ux.test.mjs` drives the dashboard with Playwright: opens the palette with `Ctrl+K`, filters and navigates to Sessions/Library, checks Library search/status/mode/clear and the no-match empty state, checks Sessions email search, lead status filter, sort, count line and empty state, plus no page errors and no horizontal overflow. `tests/editor-ux.test.mjs` covers the editor preview/autosave/undo behavior.

## English-primary UI copy

Admin, meeting-host and demo-widget UI copy is English-primary so the product presents one consistent language by default. Optional languages remain for demos, widget UI, voice profiles and previews (for example the Serbian voice preview sample and native language labels in the widget language picker).

`tests/english-primary.test.mjs` scans `web/src/Admin.tsx`, `web/src/Host.tsx` and `web/src/Widget.tsx` for leftover Serbian copy (allowing only intentional optional-language labels and the Serbian voice preview sample). Legacy Serbian dashboard messages were translated across Team, Billing, Voices, editor, requests, API keys, links, calls, videos, findings, transcripts and the meeting host page.
