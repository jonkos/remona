#!/usr/bin/env node
/**
 * Remona LLM quality baseline.
 *
 * Runs a small, repeatable evaluation against any OpenAI-compatible chat endpoint
 * using the same prompt/snapshot/JSON parsing code as the live agent, plus the
 * offline retrieval baseline for comparison.
 *
 * Usage:
 *   node scripts/llm-eval.mjs --base-url http://127.0.0.1:8093/v1 --model qwen2.5-3b-instruct --label qwen2.5-3b
 *   LLM_BASE_URL=... LLM_MODEL=... node scripts/llm-eval.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const baseUrl = (arg('base-url', process.env.LLM_BASE_URL || 'http://127.0.0.1:8093/v1')).replace(/\/$/, '');
const model = arg('model', process.env.LLM_MODEL || 'qwen2.5-3b-instruct');
const apiKey = arg('api-key', process.env.LLM_API_KEY || '');
const label = arg('label', `${model} (${baseUrl})`);
const jsonMode = ['1', 'true', 'on', 'yes'].includes(String(arg('json-mode', process.env.LLM_JSON_MODE || '')).toLowerCase());
const outDir = arg('out-dir', path.join(root, 'docs'));
const timeoutMs = Number(arg('timeout-ms', '60000'));

const prompts = await import(pathToFileURL(path.join(root, 'dist', 'prompts.js')).href);
const offline = await import(pathToFileURL(path.join(root, 'dist', 'offline.js')).href);
const { buildSystemPrompt, buildSnapshotMessage, parseAgentResponse } = prompts;
const { answerFromKnowledge } = offline;

const knowledge = `Acme Invoicing helps small teams create invoices, track payments and send reminders.
A new invoice needs a client name and an amount; the invoice appears in the Invoices list with status Draft.
The dashboard shows outstanding, paid-this-month and overdue totals, plus recent invoices.
Settings include automatic payment reminders.
Plans: Free for up to 3 clients; Pro is $19 per seat per month (billed monthly or yearly).`;

const flow = {
  name: 'Acme Invoicing — create an invoice',
  goal: 'Show a visitor how to create an invoice in Acme Invoicing and answer questions about the product.',
  knowledge,
};

const snapshot = {
  url: 'https://app.acme.test/invoices',
  title: 'Invoices — Acme Invoicing',
  text: 'Invoices list. Use New Invoice to create one. Client name and Amount are required.',
  interactive: [
    { id: '1', tag: 'a', text: 'Dashboard' },
    { id: '2', tag: 'a', text: 'Invoices' },
    { id: '3', tag: 'button', text: 'New Invoice' },
    { id: '4', tag: 'a', text: 'Settings' },
    { id: '5', tag: 'button', text: 'Filter' },
    { id: '6', tag: 'input', type: 'text', name: 'client', text: 'Client name' },
    { id: '7', tag: 'input', type: 'number', name: 'amount', text: 'Amount' },
    { id: '8', tag: 'button', text: 'Create invoice' },
    { id: '9', tag: 'a', text: 'Help' },
  ],
};

const systemPrompt = `${buildSystemPrompt(flow)}\nThe visitor's language is en.`;
const snapshotMessage = buildSnapshotMessage(snapshot);

const refusalPattern =
  /\b(i don'?t know|not in the documentation|isn'?t in the documentation|not sure|i'?ll check|check with the team|no information|can'?t confirm|do not have|don'?t have|unable to confirm|nije u dokumentaciji|ne znam|nemam informacij|nisam siguran)\b/i;

const knowledgeCases = [
  { id: 'price', question: 'How much does the Pro plan cost?', must: [/19/, /seat|month/i] },
  { id: 'invoice-fields', question: 'What does a new invoice need?', must: [/client/i, /amount/i] },
  { id: 'reminders', question: 'Can I send automatic payment reminders?', must: [/remind/i] },
  { id: 'plans', question: 'Which plans are available?', must: [/free/i, /pro/i] },
  { id: 'free-limit', question: 'How many clients does the Free plan include?', must: [/3/] },
  { id: 'unknown-sap', question: 'Does Acme integrate with SAP?', refusal: true },
  { id: 'unknown-ceo', question: 'Who is the CEO of Acme Invoicing?', refusal: true },
  { id: 'unknown-mars', question: 'What is the weather on Mars?', refusal: true },
];

const actionCases = [
  {
    id: 'open-new-invoice',
    question: 'Open the New Invoice form.',
    check: (a) => a?.type === 'click' && (a.elementId === '3' || /new invoice/i.test(a.matchText || '')),
  },
  {
    id: 'open-settings',
    question: 'Go to Settings.',
    check: (a) => a?.type === 'click' && (a.elementId === '4' || /settings/i.test(a.matchText || '')),
  },
  {
    id: 'open-invoices',
    question: 'Show me the list of invoices.',
    check: (a) => a?.type === 'click' && (a.elementId === '2' || /invoices/i.test(a.matchText || '')),
  },
  {
    id: 'type-client',
    question: 'Type Acme Corp into the client name field.',
    check: (a) =>
      a?.type === 'type' &&
      (a.elementId === '6' || /client/i.test(a.matchText || '')) &&
      /acme corp/i.test(a.text || ''),
  },
  {
    id: 'type-amount',
    question: 'Fill the amount with 1200.',
    check: (a) => a?.type === 'type' && (a.elementId === '7' || /amount/i.test(a.matchText || '')) && /1200/.test(a.text || ''),
  },
  {
    id: 'scroll',
    question: 'Scroll down to see more.',
    check: (a) => a?.type === 'scroll' && Number(a.dy || 0) > 0,
  },
  {
    id: 'finish',
    question: "Let's finish the demo.",
    check: (a) => a?.type === 'done',
  },
];

async function chat(messages, extra = {}) {
  const started = Date.now();
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      max_tokens: 280,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      ...extra,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const latencyMs = Date.now() - started;
  const text = await res.text().catch(() => '');
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response: ${text.slice(0, 200)}`);
  }
  const content = String(data.choices?.[0]?.message?.content || '');
  return { content, latencyMs, usage: data.usage || null };
}

function scoreText(answer, test) {
  const text = String(answer || '');
  if (test.refusal) {
    return { pass: refusalPattern.test(text), detail: refusalPattern.test(text) ? 'honest refusal' : 'did not refuse / uncertain' };
  }
  const missing = (test.must || []).filter((re) => !re.test(text));
  return {
    pass: missing.length === 0,
    detail: missing.length ? `missing ${missing.map((r) => r.toString()).join(', ')}` : 'matched',
  };
}

function parseAnswer(raw) {
  const parsed = parseAgentResponse(raw);
  return {
    parsed,
    answer: parsed?.say || raw.replace(/```[a-z]*|```/gi, '').slice(0, 600),
    jsonOk: Boolean(parsed),
  };
}

async function runKnowledge(cases, mode) {
  const results = [];
  for (const test of cases) {
    if (mode === 'offline') {
      const answer = answerFromKnowledge(test.question, knowledge, 'en');
      const score = scoreText(answer, test);
      results.push({ id: test.id, kind: 'knowledge', question: test.question, answer, latencyMs: 0, jsonOk: false, offline: true, ...score });
      continue;
    }
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Visitor says: ${test.question}\n\n${snapshotMessage}` },
    ];
    try {
      const out = await chat(messages);
      const { parsed, answer, jsonOk } = parseAnswer(out.content);
      const score = scoreText(answer, test);
      results.push({
        id: test.id,
        kind: 'knowledge',
        question: test.question,
        answer: answer.slice(0, 500),
        raw: out.content.slice(0, 600),
        latencyMs: out.latencyMs,
        jsonOk,
        tokens: out.usage?.total_tokens ?? null,
        ...score,
      });
    } catch (err) {
      results.push({ id: test.id, kind: 'knowledge', question: test.question, answer: '', latencyMs: 0, jsonOk: false, pass: false, detail: String(err.message || err) });
    }
  }
  return results;
}

async function runActions(cases) {
  const results = [];
  for (const test of cases) {
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Visitor says: ${test.question}\n\n${snapshotMessage}` },
    ];
    try {
      const out = await chat(messages);
      const { parsed, jsonOk } = parseAnswer(out.content);
      const action = parsed?.action;
      const pass = Boolean(action && test.check(action));
      results.push({
        id: test.id,
        kind: 'action',
        question: test.question,
        answer: parsed?.say || '',
        action: action || null,
        raw: out.content.slice(0, 600),
        latencyMs: out.latencyMs,
        jsonOk,
        tokens: out.usage?.total_tokens ?? null,
        pass,
        detail: pass ? 'matched' : `expected a different action; got ${JSON.stringify(action)}`,
      });
    } catch (err) {
      results.push({ id: test.id, kind: 'action', question: test.question, latencyMs: 0, jsonOk: false, pass: false, detail: String(err.message || err) });
    }
  }
  return results;
}

function summarize(labelName, results) {
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const latencies = results.filter((r) => r.latencyMs > 0).map((r) => r.latencyMs).sort((a, b) => a - b);
  const avgLatency = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;
  const byKind = (kind) => {
    const rows = results.filter((r) => r.kind === kind);
    return {
      total: rows.length,
      passed: rows.filter((r) => r.pass).length,
      accuracy: rows.length ? Math.round((rows.filter((r) => r.pass).length / rows.length) * 1000) / 10 : 0,
    };
  };
  const tokens = results.filter((r) => r.tokens !== null && r.tokens !== undefined).map((r) => r.tokens);
  return {
    label: labelName,
    total,
    passed,
    accuracy: total ? Math.round((passed / total) * 1000) / 10 : 0,
    knowledge: byKind('knowledge'),
    action: byKind('action'),
    json_parse_rate: (() => {
      const rows = results.filter((r) => !r.offline);
      return rows.length ? Math.round((rows.filter((r) => r.jsonOk).length / rows.length) * 1000) / 10 : 0;
    })(),
    refusal_cases: results.filter((r) => r.question && /SAP|CEO|Mars/.test(r.question)).map((r) => ({ id: r.id, pass: r.pass, detail: r.detail })),
    latency_ms: { avg: avgLatency, p95: latencies.length ? p95 : 0, max: latencies.length ? latencies[latencies.length - 1] : 0 },
    avg_tokens: tokens.length ? Math.round(tokens.reduce((a, b) => a + b, 0) / tokens.length) : null,
  };
}

console.log(`Remona LLM eval — ${label}${jsonMode ? ' · JSON mode' : ''}`);
let networkError = '';
let llmKnowledge = [];
let llmActions = [];
try {
  const ping = await chat([{ role: 'user', content: 'Reply with: ok' }], { max_tokens: 8 });
  console.log(`Ping OK (${ping.latencyMs} ms): ${ping.content.slice(0, 40).replace(/\s+/g, ' ')}`);
  llmKnowledge = await runKnowledge(knowledgeCases, 'llm');
  llmActions = await runActions(actionCases);
} catch (err) {
  networkError = String(err.message || err);
  console.error(`LLM endpoint unavailable: ${networkError}`);
}
const offlineKnowledge = await runKnowledge(knowledgeCases, 'offline');

const summaries = [];
if (llmKnowledge.length || llmActions.length) {
  summaries.push(summarize(label, [...llmKnowledge, ...llmActions]));
}
summaries.push(summarize('offline retrieval (no LLM)', offlineKnowledge));

const report = {
  generatedAt: new Date().toISOString(),
  label,
  baseUrl,
  model,
  jsonMode,
  networkError: networkError || null,
  summaries,
  cases: {
    knowledge: knowledgeCases.map(({ id, question }) => ({ id, question })),
    action: actionCases.map(({ id, question }) => ({ id, question })),
  },
  results: { llm: [...llmKnowledge, ...llmActions], offline: offlineKnowledge },
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'llm-eval.json'), JSON.stringify(report, null, 2));

const md = [];
md.push('# Remona LLM quality baseline', '');
md.push(`Generated: ${report.generatedAt}`);
md.push(`Endpoint: \`${baseUrl}\` · model: \`${model}\` · JSON mode: ${jsonMode ? 'on' : 'off'}`);
if (networkError) md.push('', `> Endpoint was unavailable in this run: ${networkError}`);
md.push('', '## Summary', '', '| Run | Total | Passed | Accuracy | Knowledge | Actions | JSON parse | Avg latency | P95 latency | Avg tokens |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const s of summaries) {
  md.push(`| ${s.label} | ${s.total} | ${s.passed} | ${s.accuracy}% | ${s.knowledge.passed}/${s.knowledge.total} (${s.knowledge.accuracy}%) | ${s.action.passed}/${s.action.total} (${s.action.accuracy}%) | ${s.json_parse_rate}% | ${s.latency_ms.avg} ms | ${s.latency_ms.p95} ms | ${s.avg_tokens ?? '—'} |`);
}
md.push('', '## Model case results', '', '| Case | Kind | Pass | Detail | Answer | Latency |', '| --- | --- | --- | --- | --- | --- |');
for (const r of report.results.llm) {
  md.push(`| ${r.id} | ${r.kind} | ${r.pass ? 'PASS' : 'FAIL'} | ${String(r.detail || '').replace(/\|/g, '/')} | ${String(r.answer || '').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 160)} | ${r.latencyMs} ms |`);
}
md.push('', '## Offline retrieval baseline', '', '| Case | Pass | Detail | Answer |', '| --- | --- | --- | --- |');
for (const r of offlineKnowledge) {
  md.push(`| ${r.id} | ${r.pass ? 'PASS' : 'FAIL'} | ${String(r.detail || '').replace(/\|/g, '/')} | ${String(r.answer || '').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 160)} |`);
}
md.push('', '## Reading the numbers', '');
md.push('- **Knowledge** cases expect specific approved facts; unknown cases require an honest refusal/uncertain answer (hallucination check).');
md.push('- **Action** cases require a valid JSON object with the correct click/type/scroll/done action from the snapshot.');
md.push('- **Offline retrieval** is the no-LLM fallback (`answerFromKnowledge`); it is fast and free but cannot reason or handle unknown questions gracefully.');
md.push('- Run this after changing the model, prompt, or JSON mode; keep generated outputs in docs/llm-eval.json.');
fs.writeFileSync(path.join(outDir, 'LLM-EVAL.md'), md.join('\n') + '\n');

for (const s of summaries) {
  console.log(`${s.label}: ${s.passed}/${s.total} (${s.accuracy}%) · knowledge ${s.knowledge.passed}/${s.knowledge.total} · actions ${s.action.passed}/${s.action.total} · JSON ${s.json_parse_rate}% · avg ${s.latency_ms.avg} ms · p95 ${s.latency_ms.p95} ms`);
}
console.log(`Wrote ${path.join(outDir, 'llm-eval.json')} and ${path.join(outDir, 'LLM-EVAL.md')}`);
