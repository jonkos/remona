import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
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

function runCli(env, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, 'scripts', 'eval-golden.mjs'), ...args], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('Golden question evals: API, scoring, Demo CI regression check and CLI', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-evals-'));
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
      LLM_API_KEY: '',
      REMONA_API_KEY: 'eval-key',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer eval-key' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Golden Eval Demo',
        slug: 'golden-eval-demo',
        product: 'Acme Invoicing',
        target_url: `${base}/demo-app/`,
        mode: 'mapped',
        opening: 'Hello, let me show you Acme Invoicing.',
        knowledge:
          'Acme Invoicing costs $29 per month for the Starter plan. The Enterprise plan costs $99 per month. You can create unlimited invoices and send payment reminders from the dashboard.',
        screens: [{ id: 's1', title: 'Home', image: '/images/a.jpg', hotspots: [] }],
        steps: [{ say: 'Welcome to Acme Invoicing.', action: 'done' }],
        golden_questions: [
          { id: 'price', question: 'How much does Acme Invoicing cost?', mustInclude: ['$29'] },
          { id: 'expected', question: 'How much does the Starter plan cost?', expected: 'Acme Invoicing costs $29 per month for the Starter plan' },
          { id: 'features', question: 'Can I create unlimited invoices and send payment reminders?', mustInclude: ['unlimited invoices', 'payment reminders'] },
          { id: 'forbidden', question: 'How much does Acme Invoicing cost?', mustNotInclude: ['$29'] },
          { id: 'missing', question: 'Do you integrate with Slack?', mustInclude: ['Slack'] },
        ],
      }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).demo;
    assert.equal(flow.golden_questions.length, 5);
    assert.equal(flow.golden_questions_count, 5);

    const evalsRes = await fetch(`${base}/api/flows/${flow.id}/evals`);
    assert.equal(evalsRes.status, 200);
    const evals = await evalsRes.json();
    assert.equal(evals.total, 5);
    assert.equal(evals.passed, 3);
    assert.equal(evals.failed, 2);
    assert.equal(evals.score, 60);
    const byId = Object.fromEntries(evals.results.map((r) => [r.id, r]));
    assert.equal(byId.price.passed, true);
    assert.equal(byId.expected.passed, true);
    assert.equal(byId.features.passed, true);
    assert.equal(byId.forbidden.passed, false);
    assert.match(byId.forbidden.reason, /forbidden "\$29" found/);
    assert.equal(byId.missing.passed, false);
    assert.match(byId.missing.reason, /missing "Slack"/);
    assert.ok(byId.missing.answer.length > 10);

    const v1Evals = await (await fetch(`${base}/api/v1/demos/golden-eval-demo/evals`, { headers: jsonHeaders })).json();
    assert.equal(v1Evals.total, 5);
    assert.equal(v1Evals.passed, 3);
    assert.equal(v1Evals.demo, 'golden-eval-demo');

    const runRes = await fetch(`${base}/api/flows/${flow.id}/evals/run`, { method: 'POST', headers: jsonHeaders, body: '{}' });
    assert.equal(runRes.status, 200);
    assert.equal((await runRes.json()).score, 60);

    // Demo CI includes the golden_questions check and fails the demo while questions fail.
    const check = await (await fetch(`${base}/api/v1/demos/golden-eval-demo/check`, { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    const goldenCheck = check.checks.find((c) => c.id === 'golden_questions');
    assert.ok(goldenCheck);
    assert.equal(goldenCheck.status, 'fail');
    assert.match(goldenCheck.detail, /3\/5 passed · 60% score/);
    assert.equal(check.evals.score, 60);
    assert.equal(check.ok, false);
    assert.ok(check.health.score < 100);
    assert.ok(check.suggestions.some((s) => s.checkId === 'golden_questions' && s.autoFixable === false));

    // CLI exits 1 while the demo has failing questions.
    const failingCli = await runCli({ REMONA_URL: base, REMONA_API_KEY: 'eval-key' }, ['--demo', 'golden-eval-demo', '--json']);
    assert.equal(failingCli.code, 1, failingCli.stderr);
    const failingJson = JSON.parse(failingCli.stdout);
    assert.equal(failingJson.failedDemos, 1);
    assert.equal(failingJson.reports[0].result.score, 60);

    // Fix knowledge/questions through the demo PATCH endpoint.
    const patchRes = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({
        knowledge:
          'Acme Invoicing costs $29 per month for the Starter plan. The Enterprise plan costs $99 per month. You can create unlimited invoices and send payment reminders from the dashboard. Slack integration is available for notifications.',
        goldenQuestions: [
          { id: 'price', question: 'How much does Acme Invoicing cost?', mustInclude: ['$29'] },
          { id: 'expected', question: 'How much does the Starter plan cost?', expected: 'Acme Invoicing costs $29 per month for the Starter plan' },
          { id: 'features', question: 'Can I create unlimited invoices and send payment reminders?', mustInclude: ['unlimited invoices', 'payment reminders'] },
          { id: 'slack', question: 'Do you integrate with Slack?', mustInclude: ['Slack'] },
        ],
      }),
    });
    assert.equal(patchRes.status, 200, `${stderr}\n${await patchRes.clone().text().catch(() => '')}`);
    const fixedEvals = await (await fetch(`${base}/api/flows/${flow.id}/evals`)).json();
    assert.equal(fixedEvals.total, 4);
    assert.equal(fixedEvals.passed, 4);
    assert.equal(fixedEvals.failed, 0);
    assert.equal(fixedEvals.score, 100);
    const fixedCheck = await (await fetch(`${base}/api/v1/demos/golden-eval-demo/check`, { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    const fixedGolden = fixedCheck.checks.find((c) => c.id === 'golden_questions');
    assert.equal(fixedGolden.status, 'pass');
    assert.match(fixedGolden.detail, /4\/4 passed · 100% score/);
    assert.equal(fixedCheck.ok, true);
    const fixedCli = await runCli({ REMONA_URL: base, REMONA_API_KEY: 'eval-key' }, ['--demo', 'golden-eval-demo', '--json']);
    assert.equal(fixedCli.code, 0, fixedCli.stderr);
    assert.equal(JSON.parse(fixedCli.stdout).reports[0].result.score, 100);

    // Invalid golden question input is rejected.
    const bad = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ goldenQuestions: [{ question: '' }] }),
    });
    assert.equal(bad.status, 400);
    const badType = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ goldenQuestions: { question: 'nope' } }),
    });
    assert.equal(badType.status, 400);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
