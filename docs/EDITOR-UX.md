# Dashboard editor UX: split preview, autosave, undo/redo

The demo editor (`/admin` → Library → **Edit** / **Manual builder**) keeps a live preview next to the form and protects edits with autosave and form history.

## Split preview

- The preview pane is sticky on wide screens (360px) and moves below the form on smaller screens; **Hide preview** / **Show preview** toggles it.
- It reflects the current form state immediately, even before saving: brand logo/colors, product/name, headline, opening line, presenter bubble, CTA, tagline, language, screen count, max minutes, knowledge length and the `/d/<slug>` URL (or token for new demos).
- **Open ↗** opens the live demo for a saved flow.

## Autosave

- For an existing demo, form changes mark the editor **Unsaved changes — autosaving shortly** and are PATCHed to `/api/flows/:id` 1.2 seconds after the last edit.
- Status text shows `Saving…`, `Autosaved HH:MM`, `All changes saved`, or `Autosave failed — use Save demo`. Errors remain visible in the banner; the manual **Save demo** button always works.
- New unsaved demos show `New demo — save once to enable autosave`; the manual save creates the demo and returns to the Library.
- Autosave is disabled while a save is already in flight; edits made during a save trigger another autosave after it completes.

## Undo / redo

- Typing bursts are coalesced into history snapshots (a new snapshot after a ~600ms pause); up to 60 snapshots are kept.
- **Undo** / **Redo** buttons sit in the editor header and are disabled when there is nothing to undo/redo.
- Keyboard shortcuts: `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Shift+Z` redo (or `Ctrl/Cmd+Y`), and `Ctrl/Cmd+S` save. When focus is inside an input/textarea, the browser's native text undo is left alone for `Ctrl/Cmd+Z`, while `Ctrl/Cmd+S` still saves.
- Undo/redo changes are regular form changes, so they flow through preview, dirty state and autosave.

## Tests

`tests/editor-ux.test.mjs` opens the dashboard editor with Playwright and verifies: preview reflects unsaved opening-line changes, autosave persists the change via the API, Undo restores the previous value, Redo returns the edit, preview hide/show preserves the form, no page errors and no horizontal overflow.
