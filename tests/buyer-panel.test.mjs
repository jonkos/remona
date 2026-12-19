import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitHealth(base, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

test('AI Buyer Panel: synthetic personas, scoring, gaps, golden questions and LLM mode', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const llmRequests = [];
  const llmServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      llmRequests.push({ url: req.url, body });
      let content = '{"questions":["Why should we switch from our current provider?","What will this cost for a 25-person team?","How do we start a pilot next week?"]}';
      try {
        const system = String(body.messages?.[0]?.content || '');
        if (system.includes('Write strict JSON')) content = system;
      } catch {
        /* ignore */
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 } }));
    });
  });
  await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve));
  const llmBase = `http://127.0.0.1:${llmServer.address().port}/v1`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-buyer-panel-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [distServer], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_URL: base,
      DATA_DIR: dataDir,
      TTS_ENABLED: 'off',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      LLM_BASE_URL: llmBase,
      LLM_API_KEY: 'f1-test-key',
      LLM_MODEL: 'mock-buyer-model',
      REMONA_API_KEY: 'f1-api-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Buyer Panel Demo',
        slug: 'buyer-panel-demo',
        product: 'Acme Invoicing',
        goal: 'Book a sales call',
        opening: 'Hi, let me show you Acme Invoicing.',
        targetUrl: `${base}/demo-app/`,
        knowledge: [
          'Acme Invoicing solves the problem of manual invoicing for small teams and helps every workflow run faster.',
          'Pricing starts at $29 per seat per month with a 14-day free trial and monthly billing; the total cost for a growing team stays predictable.',
          'Teams see a clear return on investment and save money by reducing manual work.',
          'Security includes SOC 2 Type II, encryption at rest and in transit, and GDPR-ready privacy and data handling.',
          'Integrations include HubSpot, Slack and a REST API with webhooks so teams can connect their stack.',
          'Onboarding takes about five minutes with templates and email support included.',
        ].join('\n'),
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;

    // Persona metadata and empty history.
    const initialRes = await fetch(`${base}/api/flows/${flow.id}/buyer-panel`);
    assert.equal(initialRes.status, 200);
    const initial = await initialRes.json();
    assert.equal(initial.personas.length, 5);
    assert.deepEqual(initial.personas.map((persona) => persona.id).sort(), ['cfo', 'champion', 'end_user', 'skeptic', 'technical']);
    assert.equal(initial.personas.find((persona) => persona.id === 'cfo').buyerName, 'Maya');
    assert.equal(initial.latest, null);
    assert.equal(initial.runs.length, 0);

    // Deterministic heuristic panel run with two personas (LLM disabled in the request).
    const runRes = await fetch(`${base}/api/flows/${flow.id}/buyer-panel/runs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ personaIds: ['cfo', 'champion'], useLlm: false }),
    });
    assert.equal(runRes.status, 201, await runRes.clone().text().catch(() => ''));
    const runPayload = await runRes.json();
    const run = runPayload.run;
    assert.equal(run.mode, 'heuristic');
    assert.equal(run.flowId, flow.id);
    assert.deepEqual(run.personaIds, ['cfo', 'champion']);
    assert.equal(run.personas.length, 2);
    assert.equal(run.personas[0].label, 'CFO / finance buyer');
    assert.equal(run.personas[0].turns.length, 3);
    assert.deepEqual(run.personas[0].turns.map((turn) => turn.stage), ['discovery', 'objection', 'next_step']);
    assert.equal(typeof run.score, 'number');
    assert.ok(run.score >= 0 && run.score <= 100);
    assert.equal(typeof run.answerScore, 'number');
    assert.equal(typeof run.persuasionScore, 'number');
    assert.equal(run.gaps.length, run.personas.flatMap((persona) => persona.gaps).length);
    assert.ok(run.gaps.length >= 1, 'expected at least one knowledge gap from the seeded knowledge');
    assert.ok(run.gaps.some((gap) => gap.personaId === 'champion' && /rollout|migration/i.test(gap.question)));
    assert.ok(run.personas.flatMap((persona) => persona.turns).some((turn) => turn.answered === false && turn.score === 0), 'unanswered turn is scored 0');
    assert.ok(run.personas.some((persona) => persona.turns.some((turn) => turn.answered === true)), 'answered turns exist');
    assert.ok(run.suggestedQuestions.length >= 2);
    assert.ok(run.suggestedQuestions.some((q) => q.kind === 'regression' && q.expected));
    assert.ok(run.suggestedQuestions.some((q) => q.kind === 'gap' && Array.isArray(q.mustInclude) && q.mustInclude.length > 0));
    assert.match(run.summary, /synthetic buyer/i);
    assert.equal(runPayload.panel.latest.id, run.id);
    assert.equal(runPayload.panel.runs.length, 1);

    // History is persisted and retrievable.
    const afterRun = await (await fetch(`${base}/api/flows/${flow.id}/buyer-panel`)).json();
    assert.equal(afterRun.latest.id, run.id);
    assert.equal(afterRun.runs.length, 1);

    // LLM path: synthetic buyer questions come from the configured model.
    const llmRunRes = await fetch(`${base}/api/flows/${flow.id}/buyer-panel/runs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ personaIds: ['skeptic'], useLlm: true }),
    });
    assert.equal(llmRunRes.status, 201, await llmRunRes.clone().text().catch(() => ''));
    const llmRunPayload = await llmRunRes.json();
    const llmRun = llmRunPayload.run;
    assert.equal(llmRun.mode, 'llm');
    assert.equal(llmRun.personas.length, 1);
    assert.equal(llmRun.personas[0].personaId, 'skeptic');
    assert.equal(llmRun.personas[0].turns[0].question, 'Why should we switch from our current provider?');
    assert.equal(llmRun.personas[0].turns[1].question, 'What will this cost for a 25-person team?');
    assert.equal(llmRun.personas[0].turns[2].question, 'How do we start a pilot next week?');
    assert.ok(llmRequests.length >= 1);
    assert.equal(llmRequests[0].url, '/v1/chat/completions');
    assert.equal(llmRequests[0].body.model, 'mock-buyer-model');
    assert.ok(Array.isArray(llmRequests[0].body.messages));

    // Invalid persona selection is rejected.
    const invalidRes = await fetch(`${base}/api/flows/${flow.id}/buyer-panel/runs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ personaIds: ['not-a-persona'], useLlm: false }),
    });
    assert.equal(invalidRes.status, 400);

    // Apply suggested questions (including gap assertions) to golden questions, dedupe on repeat.
    const applyRes = await fetch(`${base}/api/flows/${flow.id}/buyer-panel/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ runId: run.id, includeGaps: true }),
    });
    assert.equal(applyRes.status, 200, await applyRes.clone().text().catch(() => ''));
    const applied = await applyRes.json();
    assert.equal(applied.added, run.suggestedQuestions.length);
    assert.equal(applied.skipped, 0);
    assert.equal(applied.goldenQuestions.length, run.suggestedQuestions.length);
    assert.ok(applied.goldenQuestions.every((q) => q.question && (q.expected || q.mustInclude || q.mustNotInclude)));
    const flowAfterApply = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    assert.equal(flowAfterApply.goldenQuestions.length, applied.goldenQuestions.length);

    const applyAgain = await (await fetch(`${base}/api/flows/${flow.id}/buyer-panel/apply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ runId: run.id, includeGaps: true }),
    })).json();
    assert.equal(applyAgain.added, 0);
    assert.equal(applyAgain.skipped, run.suggestedQuestions.length);

    // Regression questions pass against the current knowledge; gap questions surface missing facts.
    const evalRes = await fetch(`${base}/api/flows/${flow.id}/evals/run`, { method: 'POST', headers, body: '{}' });
    assert.equal(evalRes.status, 200);
    const evalPayload = await evalRes.json();
    assert.equal(evalPayload.total, applied.goldenQuestions.length);
    assert.ok(evalPayload.results.some((result) => result.passed === true));
    assert.ok(evalPayload.results.some((result) => result.passed === false), 'gap assertions should fail until knowledge is fixed');

    // v1 API with bearer key.
    const v1Unauthorized = await fetch(`${base}/api/v1/demos/${flow.slug}/buyer-panel`);
    assert.equal(v1Unauthorized.status, 401);
    const v1PanelRes = await fetch(`${base}/api/v1/demos/${flow.slug}/buyer-panel`, {
      headers: { Authorization: 'Bearer f1-api-key' },
    });
    assert.equal(v1PanelRes.status, 200, await v1PanelRes.clone().text().catch(() => ''));
    const v1Panel = await v1PanelRes.json();
    assert.equal(v1Panel.runs.length, 2);
    const v1RunRes = await fetch(`${base}/api/v1/demos/${flow.slug}/buyer-panel/runs`, {
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer f1-api-key' },
      body: JSON.stringify({ personaIds: ['technical'], useLlm: false }),
    });
    assert.equal(v1RunRes.status, 201, await v1RunRes.clone().text().catch(() => ''));
    const v1Run = await v1RunRes.json();
    assert.equal(v1Run.run.personas[0].personaId, 'technical');
  } finally {
    child.kill('SIGTERM');
    llmServer.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
