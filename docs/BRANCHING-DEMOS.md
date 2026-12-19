# Branching and task-based demos

A demo can offer selectable paths/tasks before the call starts, so one demo serves multiple buyer intents (e.g. "Create an invoice" vs "Set up payment reminders").

## Flow schema

`Flow.branches` is an optional list (max 8) of:

```json
[
  {
    "id": "invoice",
    "label": "Create an invoice",
    "description": "Walk through creating the first invoice.",
    "task": "Create your first invoice",
    "opening": "Let us create an invoice.",
    "steps": [{ "say": "Open New Invoice.", "action": "click", "matchText": "New Invoice" }, { "action": "done" }]
  },
  {
    "id": "reminders",
    "label": "Set up payment reminders",
    "task": "Set up payment reminders",
    "screenId": "s2",
    "steps": [{ "say": "Here are payment reminders.", "action": "done" }]
  }
]
```

- `id` is normalized to a slug-like unique id; `label` and optional `description`/`task` are shown on the start screen.
- `opening` overrides the demo opening line for that path.
- `steps` replace the demo's main script for that path when non-empty (otherwise the main steps run).
- `screenId` (Mapped) jumps to that screen at start; `url` (Live) navigates the browser to that URL before the script.
- Branches can be set through `POST/PATCH /api/flows` (snake/camel accepted), the v1/MCP flow APIs, or the dashboard editor **Flow & script → Branching paths / tasks (JSON)**.

## Visitor experience

`GET /api/d/:key` exposes only `{ id, label, description?, task? }` for each branch (internal steps stay private). The widget lobby renders them as a `radiogroup`; the first branch is selected by default. Starting the call sends `{ type: "start", branch: "<id>" }` over the WebSocket.

The mapped and live agents resolve the branch on start:

- store `session.branch`, `session.branchLabel`, `session.task` (shown in the session drawer and API/MCP summaries);
- use `branch.opening` (or the demo/sandbox greeting);
- run `branch.steps` when provided;
- apply `branch.screenId` / `branch.url`;
- pass the task wording to the LLM start prompt when the agent isn't scripted.

## Tests

`tests/branching-demo.test.mjs` creates a mapped demo with two branches, checks the public branch shape, starts a scripted WebSocket session on the `reminders` path and verifies its opening, step line, screen jump and session branch/task, then drives the widget lobby in Chromium to select a branch and verify the session records it. `docs/SHARE-KIT.md` covers distribution of the resulting demo links.
