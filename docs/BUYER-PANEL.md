# AI Buyer Panel

The AI Buyer Panel simulates realistic B2B buyers interviewing a demo. It gives each demo a repeatable pre-launch quality review: answer quality, persuasion, knowledge gaps and suggested golden questions for regression evals.

## Personas

Five built-in synthetic buyers cover the common buying committee:

| Persona | Buyer | Focus |
| --- | --- | --- |
| Skeptic | Sam, operations lead | Problem fit, pricing, security |
| CFO | Maya, finance leader | ROI, total cost, trial/exit options |
| Technical evaluator | Devon, engineering/IT | Integrations/API, deployment/data, access security |
| End user | Riley, daily operator | Onboarding speed, support, customization |
| Internal champion | Jordan, business sponsor | Business case, rollout/migration, next step/pilot |

Each persona asks three questions in order: discovery, objection, next step.

## How a run works

1. Questions are generated per persona. When an LLM is configured (`LLM_API_KEY` or a loopback OpenAI-compatible endpoint), `chat()` writes the three questions for the persona; if it fails or is disabled, deterministic persona questions are used. The run reports `mode: "llm"` or `"heuristic"`.
2. Each buyer question is answered with the demo's approved-knowledge retrieval (`answerFromKnowledge`), the same deterministic path used by golden evals and the scripted agent.
3. Every turn is scored 0–100: an unknown answer scores 0; otherwise 35 + 65 × matched expected-topic keywords. A turn becomes a **knowledge gap** when retrieval finds no answer or the answer misses all expected topics.
4. Per-persona `answerScore` is the average turn score; `persuasionScore` deducts 5 points per knowledge gap (floored at 0); `verdict` is `strong` (≥75), `mixed` (≥45) or `weak`.
5. The run score is `60% answer quality + 40% persuasion`. Runs are stored (up to 2,000 entries across the state) with history per demo.

## API

Dashboard auth:

- `GET /api/flows/:id/buyer-panel` — persona metadata, recent `runs` (newest first, max 10) and `latest`.
- `POST /api/flows/:id/buyer-panel/runs` — body `{ personaIds?: string[], useLlm?: boolean }`. Returns `201` with `{ run, panel }`.
- `POST /api/flows/:id/buyer-panel/apply` — body `{ runId?: string, includeGaps?: boolean }`. Adds suggested questions to the demo's `goldenQuestions`, deduplicating by question text and respecting the 50-question limit. Regression suggestions use `expected`; gap suggestions use `mustInclude` topics so they fail until approved knowledge covers the missing fact. Returns `{ flow, goldenQuestions, added, skipped, runId }`.

API-key v1 (read endpoints need any key, write endpoints need a write key):

- `GET /api/v1/demos/:demo/buyer-panel`
- `POST /api/v1/demos/:demo/buyer-panel/runs`
- `POST /api/v1/demos/:demo/buyer-panel/apply`

Invalid persona selections return `400`. LLM calls are accounted under the `buyer_panel` usage source when a workspace context is present.

## Admin UI

In the demo editor's **Flow** tab, **AI Buyer Panel** lets you select personas, run the panel, inspect per-persona scores/turns/gaps and suggested golden questions, and add them to the golden-questions JSON. Enable **Include gap assertions** to add `mustInclude` questions that expose missing knowledge; run **Run evals** or Demo CI to verify them.

## Verification

`tests/buyer-panel.test.mjs` covers persona metadata, deterministic scoring, unanswered turns, gaps, suggested questions, apply/dedupe, evals integration, the mock-LLM question path and the v1 API with a bearer key.
