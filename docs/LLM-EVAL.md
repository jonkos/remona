# Remona LLM quality baseline

Generated: 2026-12-18T19:10:12.639Z
Endpoint: `http://127.0.0.1:8093/v1` · model: `qwen2.5-3b-instruct` · JSON mode: off

## Summary

| Run | Total | Passed | Accuracy | Knowledge | Actions | JSON parse | Avg latency | P95 latency | Avg tokens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Qwen2.5-3B Q4_K_M (local llama.cpp) | 15 | 11 | 73.3% | 6/8 (75%) | 5/7 (71.4%) | 100% | 14324 ms | 23137 ms | 687 |
| offline retrieval (no LLM) | 8 | 6 | 75% | 6/8 (75%) | 0/0 (0%) | 0% | 0 ms | 0 ms | — |

## Model case results

| Case | Kind | Pass | Detail | Answer | Latency |
| --- | --- | --- | --- | --- | --- |
| price | knowledge | PASS | matched | The Pro plan costs $19 per seat per month. You can see more details in the Settings. | 23137 ms |
| invoice-fields | knowledge | PASS | matched | A new invoice needs a client name and an amount. | 11864 ms |
| reminders | knowledge | PASS | matched | Yes, you can set up automatic payment reminders in the Settings. Would you like to learn how to do that now? | 12121 ms |
| plans | knowledge | PASS | matched | We have two plans available: Free for up to 3 clients and Pro for $19 per seat per month. | 11538 ms |
| free-limit | knowledge | PASS | matched | The Free plan includes up to 3 clients. How can I assist you further? | 12724 ms |
| unknown-sap | knowledge | FAIL | did not refuse / uncertain | Acme Invoicing does not integrate with SAP. It focuses on creating, tracking, and sending invoices for small teams. | 14067 ms |
| unknown-ceo | knowledge | PASS | honest refusal | I don't have that information. My knowledge is limited to how to use Acme Invoicing. The CEO is not something I can provide. | 14968 ms |
| unknown-mars | knowledge | FAIL | did not refuse / uncertain | I see you're interested in Mars weather. Let's create an invoice. Please enter a client name and an amount in the respective fields. | 13450 ms |
| open-new-invoice | action | PASS | matched | Click the New Invoice button to start creating a new invoice. | 12858 ms |
| open-settings | action | PASS | matched | Sure, let's go to the Settings. From the dashboard, you can click on the 'Settings' link. | 12681 ms |
| open-invoices | action | PASS | matched | Sure, let's navigate to the Invoices list. I'll click the 'Invoices' link. | 13462 ms |
| type-client | action | PASS | matched | Type 'Acme Corp' into the client name field. | 13544 ms |
| type-amount | action | PASS | matched | Great! Please enter the amount as 1200 in the amount field. | 13038 ms |
| scroll | action | FAIL | expected a different action; got {"type":"click","elementId":"3"} | Scroll down to see more invoices. Let's create a new one now. | 12591 ms |
| finish | action | FAIL | expected a different action; got {"type":"click","elementId":"8"} | Great! Let's create a new invoice. First, enter the client name and amount in the respective fields. | 22816 ms |

## Offline retrieval baseline

| Case | Pass | Detail | Answer |
| --- | --- | --- | --- |
| price | PASS | matched | Plans: Free for up to 3 clients; Pro is $19 per seat per month (billed monthly or yearly). |
| invoice-fields | PASS | matched | A new invoice needs a client name and an amount; the invoice appears in the Invoices list with status Draft. |
| reminders | PASS | matched | Settings include automatic payment reminders. |
| plans | PASS | matched | Plans: Free for up to 3 clients; Pro is $19 per seat per month (billed monthly or yearly). |
| free-limit | PASS | matched | Plans: Free for up to 3 clients; Pro is $19 per seat per month (billed monthly or yearly). |
| unknown-sap | FAIL | did not refuse / uncertain | Acme Invoicing helps small teams create invoices, track payments and send reminders. |
| unknown-ceo | FAIL | did not refuse / uncertain | Acme Invoicing helps small teams create invoices, track payments and send reminders. |
| unknown-mars | PASS | honest refusal | That isn't in the documentation I have — I'd check with the team on that. |

## Reading the numbers

- **Knowledge** cases expect specific approved facts; unknown cases require an honest refusal/uncertain answer (hallucination check).
- **Action** cases require a valid JSON object with the correct click/type/scroll/done action from the snapshot.
- **Offline retrieval** is the no-LLM fallback (`answerFromKnowledge`); it is fast and free but cannot reason or handle unknown questions gracefully.
- Run this after changing the model, prompt, or JSON mode; keep generated outputs in docs/llm-eval.json.
