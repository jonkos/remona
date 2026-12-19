# Golden question evals (agent quality regression harness)

Golden questions are deterministic regression checks attached to a demo. They run the same approved-knowledge retrieval answer used by the scripted/offline fallback and score whether the answer still contains the expected facts. No LLM call or network access is required, so evals are reproducible in CI.

## Configure on a demo

`goldenQuestions` is a list on the flow (max 50):

```json
[
  { "id": "starter-price", "question": "How much does the Starter plan cost?", "mustInclude": ["$29"] },
  { "id": "expected-answer", "question": "How do I create an invoice?", "expected": "Open New Invoice and add a client name and amount" },
  { "id": "refusal", "question": "Do you support Slack?", "mustNotInclude": ["$29"] }
]
```

- `question` (required) — visitor question.
- `expected` (optional) — canonical answer; the fraction of meaningful expected tokens found in the retrieved answer must be ≥ 50% (pass) and is used for the partial 0–100 question score.
- `mustInclude` (optional) — every phrase must appear in the answer (case-insensitive).
- `mustNotInclude` (optional) — no phrase may appear in the answer.
- At least one assertion is required; a question without assertions fails with "No assertion configured".

Edit in **Editor → Flow & script → Golden questions / agent quality evals** (JSON textarea) and click **Run evals** to see per-question answers, checks, score and reasons. The current saved demo is evaluated (save first).

API:

```bash
curl https://remona.example.com/api/flows/<id>/evals
curl -X POST https://remona.example.com/api/flows/<id>/evals/run
curl https://remona.example.com/api/v1/demos/<slug>/evals -H "Authorization: Bearer $REMONA_API_KEY"
```

Response: `{ demo, flowId, goldenQuestions, total, passed, failed, score, results: [{ index, id, question, answer, passed, score, checks, reason? }] }`.

## Demo CI integration

`src/demo-ci.ts` runs `evaluateGoldenQuestions(flow)` on every Demo CI report and adds a `golden_questions` check:

- no questions → `pass` ("No golden questions configured");
- all pass → `pass` with `passed/total passed · score%`;
- any failure → `fail` with the first failing question ids/reasons, deducting 15 health points and adding an `autoFixable: false` suggestion.

The full result is available as `report.evals` (`total`, `passed`, `failed`, `score`, `results`), so CI tooling can track the regression score. `POST /api/flows/:id/check`, `POST /api/v1/demos/:demo/check`, MCP `check_demo` and `pnpm demo:check -- --deep` all include it.

## Standalone runner

```bash
REMONA_URL=https://remona.example.com REMONA_API_KEY=... pnpm eval:golden -- --demo acme-demo
REMONA_URL=... REMONA_API_KEY=... pnpm eval:golden -- --json
```

Displays each demo's passed/total/score and failing question reasons; exits `1` if any golden questions fail, `2` on configuration/request errors. Without `--demo` it evaluates every demo in the workspace.

Tests: `tests/golden-evals.test.mjs` covers normalization, expected/mustInclude/mustNotInclude checks, partial scores, API/API-v1 responses, Demo CI `golden_questions` check/health deduction and the CLI runner exit codes.
