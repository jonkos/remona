# Demo CI and lead personalization

Remona can be part of your deployment pipeline, not only your dashboard.

## Demo CI

Run checks against every demo in a workspace:

```bash
REMONA_URL=https://remona.example.com \
REMONA_API_KEY=your-key \
pnpm demo:check
```

Options:

```bash
pnpm demo:check -- --demo acme-demo --deep --fix --json
```

- `--demo <slug|id|token|name>` — check one demo (default: all active demos)
- `--deep` — also run the screen drift check for mapped demos (hotspot-label drift + visual screenshot drift) and a live target reachability check for live demos
- `--fix` — apply deterministic safe autofixes before reporting (default opening/goal/product, live guardrails, hotspot bounds/targets, invalid links, call limits, language) and re-run checks
- `--json` — machine-readable report
- `--archived` — include archived demos

What is checked: name, product, opening, goal, target/sandbox URL, allowed origins, sandbox guardrails, recorded screens and images, hotspot coordinates and destinations, approved knowledge, handover links, scripted steps, call limits and language. Warnings do not fail the run; failures exit with code 1.

### Health score and self-healing suggestions

Every report now includes:

- `health` — `score` (0–100), `grade` (`A`/`B`/`C`/`D`), `label`, `status` (`healthy`/`attention`/`critical`), and pass/warn/fail counts. Failures deduct more than warnings; a clean demo scores 100 (A, healthy).
- `evals` — golden question regression results (`total`, `passed`, `failed`, `score`, `results`), also surfaced as the `golden_questions` check; see `docs/EVALS.md`.
- `suggestions` — one item per non-passing check with `checkId`, `title`, `severity`, `summary`, a `recommendation`, and `autoFixable`. Each check also carries `autoFixable` when Remona can repair it safely.
- `POST /api/flows/:id/check` (dashboard) runs the same report as `POST /api/v1/demos/:demo/check`.
- `POST /api/flows/:id/autofix` and `POST /api/v1/demos/:demo/autofix` apply only the deterministic safe fixes and return `{ flow, demo, applied, report, message }`. Examples: fill a missing opening/goal/product, add default `confirm` guardrails (`delete`, `pay`) for live products, clamp hotspots inside the viewport, drop broken hotspot destinations and invalid handover links, clamp call limits and set `en` language. It never invents knowledge or screens.
- `GET /api/demos/health` returns workspace-level scores (`demos[]` sorted by score, `averageScore`, `suggestions`) for the dashboard overview.

The dashboard Library shows a health score badge per demo and **Health & fixes** opens a dialog with the score, suggested fixes, **Apply safe autofixes**, **Run checks** and **Deep check (drift + live)**. MCP exposes `autofix_demo` alongside `check_demo`.

### Deep mapped checks: label + visual drift

With `--deep`, each mapped screen is reopened and checked two ways:

1. **Label drift** — saved hotspot labels are matched against interactive elements on the live page. Missing/renamed labels mark the screen `changed` (existing behaviour).
2. **Visual drift** — Remona takes a fresh screenshot and compares a 48×30 downscaled thumbnail with the saved screen image using `ffmpeg`. The result is `visual.diffRatio` (0–1 of pixels whose average RGB delta exceeds 18/255); a ratio ≥ 0.05 marks the screen `changed` and adds a `deep_visual` check with the changed percentage. Screens without a comparable baseline (missing image or ffmpeg) produce `deep_visual: warn` rather than failing.

Both the deep drift and visual results are persisted on `flow.screenDrift.results[*].visual` and returned by `POST /api/flows/:id/screens/check` and `POST /api/v1/demos/:demo/check`. Demo CI output includes a `deep_visual` check: `pass` (all visually unchanged), `warn` (baselines unavailable) or `fail` (visual change detected). `ffmpeg` is required for visual checks.

The same report is available through the API:

```bash
curl -X POST https://remona.example.com/api/v1/demos/acme-demo/check \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"deep":true}'
```

And through MCP: `check_demo` (`demo`, `deep`).

### GitHub Actions example

Copy this into `.github/workflows/demo-ci.yml` in your product repository:

```yaml
name: Remona demo CI
on:
  pull_request:
  push:
    branches: [main]

jobs:
  demo-ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Check demos
        env:
          REMONA_URL: ${{ secrets.REMONA_URL }}
          REMONA_API_KEY: ${{ secrets.REMONA_API_KEY }}
        run: node scripts/demo-ci.mjs --deep
```

Copy `scripts/demo-ci.mjs` into your repository (it has no dependencies beyond Node 22), or wrap it in your own internal package. Add the URL and API key as repository secrets.

## Personalized demo links

Every demo can get a lead-specific link. The link substitutes `{name}`, `{company}`, `{plan}`, `{email}`, `{uid}` and `{goal}` in the opening, headline and CTA; if the opening has no placeholder, Remona prepends a short personalized intro.

```bash
curl -X POST https://remona.example.com/api/v1/demos/acme-demo/personalize \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Ana","company":"Acme Inc.","plan":"Pro","goal":"create an invoice","email":"ana@acme.com"}'
```

The response contains `url`, `opening`, `ctaLabel` and the stored `personalization`. The same feature is in the demo editor under **Links & share → Personalized demo link** and as the MCP tool `personalize_demo`.

## Lead intelligence and handoff

Each session summary includes a deterministic `intelligence` block: `score` (0–100), `intent` (`cold`, `warm`, `hot`), signals such as `email captured` or `qualified as ready`, and a `nextAction`. It is shown in the session drawer in the dashboard.

A visitor can ask for a person from the call panel. That calls:

```bash
POST /api/sessions/:id/handoff
```

and records `session.handoff` (`status: requested`, timestamp, reason), adds a system transcript line and notifies Slack when configured. The dashboard session drawer shows the request and the conversation stays saved for whoever picks it up.

## MCP-native builder

The `/mcp` and `/mcp/dashboard` connectors can create a demo from a URL with `generate_demo` (`url`, `goal`, `notes`, `mode`), then run `check_demo` and `personalize_demo` — so an AI assistant can build, validate and send a tailored demo link in one flow.


## Demo learning plan

Turn recent sessions and open findings into a reviewable plan:

```bash
curl "https://remona.example.com/api/v1/demos/acme-demo/learning?days=30" \
  -H "Authorization: Bearer $REMONA_API_KEY"
```

The response contains `summary`, `topFindings`, `knowledgeAdditions`, `scriptSuggestions`, `openingSuggestion` and `abSuggestion`. It is advisory and does not change the demo. The same plan is shown in Dashboard → Insights and exposed as MCP tool `get_learning_plan`.
