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
    const child = spawn(process.execPath, [path.join(root, 'scripts', 'demo-ci.mjs'), ...args], {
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

test('Demo CI: config lint, missing screens failure and CLI JSON report', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-demo-ci-'));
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
      REMONA_API_KEY: 'test-demo-ci-key',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer test-demo-ci-key' };
  try {
    await waitHealth(base);
    const goodRes = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'CI Ready Demo',
        product: 'Acme',
        target_url: `${base}/demo-app/`,
        mode: 'mapped',
        knowledge: 'Acme creates invoices and sends reminders.',
        links: [{ label: 'Pricing', url: 'https://example.com/pricing' }],
        opening: 'Hello, let me show you Acme.',
        steps: [{ say: 'Click new invoice', action: 'click', matchText: 'New Invoice' }],
        screens: [
          { id: 's1', title: 'Home', image: '/images/a.jpg', hotspots: [{ id: 'h1', label: 'New Invoice', x: 0.1, y: 0.1, w: 0.2, h: 0.1, target: 's2' }] },
          { id: 's2', title: 'New invoice', image: '/images/b.jpg', hotspots: [] },
        ],
      }),
    });
    assert.equal(goodRes.status, 201, `${stderr}\n${await goodRes.clone().text().catch(() => '')}`);
    const good = (await goodRes.json()).demo;
    const goodKey = good.slug || good.token || good.id;

    const checkRes = await fetch(`${base}/api/v1/demos/${goodKey}/check`, { method: 'POST', headers: jsonHeaders, body: '{}' });
    assert.equal(checkRes.status, 200);
    const check = await checkRes.json();
    assert.equal(check.ok, true, JSON.stringify(check.checks.filter((c) => c.status === 'fail')));
    assert.equal(check.summary.fail, 0);
    assert.ok(check.checks.some((c) => c.id === 'hotspots' && c.status === 'pass'));
    assert.ok(check.checks.some((c) => c.id === 'hotspot_targets' && c.status === 'pass'));
    assert.equal(check.health.grade, 'A');
    assert.equal(check.health.status, 'healthy');
    assert.ok(check.health.score >= 90, `health score ${check.health.score}`);
    assert.ok(Array.isArray(check.suggestions));
    assert.ok(check.checks.some((c) => c.id === 'opening' && c.autoFixable === true));

    const badRes = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Broken Demo', target_url: `${base}/demo-app/`, mode: 'mapped', opening: '', screens: [] }),
    });
    assert.equal(badRes.status, 201);
    const bad = (await badRes.json()).demo;
    const badCheck = await (await fetch(`${base}/api/v1/demos/${bad.id}/check`, { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    assert.equal(badCheck.ok, false);
    assert.ok(badCheck.checks.some((c) => c.id === 'screens' && c.status === 'fail'));
    assert.ok(badCheck.checks.some((c) => c.id === 'opening' && c.status === 'fail'));
    assert.ok(badCheck.health.score < check.health.score, 'broken demo scores lower');
    const openingFix = badCheck.suggestions.find((s) => s.checkId === 'opening');
    assert.ok(openingFix, 'opening suggestion present');
    assert.equal(openingFix.autoFixable, true);
    assert.ok(openingFix.recommendation.length > 10);
    const screenFix = badCheck.suggestions.find((s) => s.checkId === 'screens');
    assert.equal(screenFix.autoFixable, false);

    // Deterministic safe autofix repairs safe fields and re-scores the demo.
    const autofixRes = await fetch(`${base}/api/flows/${bad.id}/autofix`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(autofixRes.status, 200, `${stderr}\n${await autofixRes.clone().text().catch(() => '')}`);
    const autofixed = await autofixRes.json();
    assert.ok(autofixed.applied.includes('Added a default opening line'));
    assert.ok(autofixed.flow.opening.length > 10);
    assert.ok(autofixed.report.checks.some((c) => c.id === 'opening' && c.status === 'pass'));
    assert.ok(autofixed.report.health.score > badCheck.health.score, 'autofix improves health score');
    assert.ok(autofixed.report.suggestions.some((s) => s.checkId === 'screens'));

    const healthRes = await fetch(`${base}/api/demos/health`);
    assert.equal(healthRes.status, 200);
    const healthList = await healthRes.json();
    assert.ok(healthList.demos.length >= 2);
    assert.ok(healthList.demos.some((d) => d.id === good.id && d.health.grade === 'A'));
    assert.ok(healthList.averageScore > 0 && healthList.averageScore <= 100);
    assert.ok(healthList.demos.some((d) => d.id === bad.id && d.suggestions.length > 0));

    // A live demo with safe config issues is fully repaired by CLI --fix.
    const fixableRes = await fetch(`${base}/api/v1/demos`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Fixable Live Demo',
        target_url: `${base}/demo-app/`,
        mode: 'live',
        opening: '',
        knowledge: 'Acme creates invoices and sends reminders.',
        links: [{ label: 'Broken', url: 'not-a-url' }],
      }),
    });
    assert.equal(fixableRes.status, 201, `${stderr}\n${await fixableRes.clone().text().catch(() => '')}`);
    const fixable = (await fixableRes.json()).demo;
    const fixableKey = fixable.slug || fixable.token || fixable.id;
    const fixedCli = await runCli({ REMONA_URL: base, REMONA_API_KEY: 'test-demo-ci-key' }, ['--demo', fixableKey, '--fix', '--json']);
    assert.equal(fixedCli.code, 0, `${fixedCli.stderr}\n${fixedCli.stdout}`);
    const fixedParsed = JSON.parse(fixedCli.stdout);
    assert.equal(fixedParsed.fix, true);
    assert.ok(fixedParsed.reports[0].applied.length >= 2, 'CLI applied safe fixes');
    assert.equal(fixedParsed.reports[0].report.ok, true);
    assert.ok(fixedParsed.reports[0].report.health.score >= 90);

    const cli = await runCli({ REMONA_URL: base, REMONA_API_KEY: 'test-demo-ci-key' }, ['--demo', goodKey, '--json']);
    assert.equal(cli.code, 0, cli.stderr);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.reports.length, 1);
    assert.equal(parsed.reports[0].report.ok, true);

    const badCli = await runCli({ REMONA_URL: base, REMONA_API_KEY: 'test-demo-ci-key' }, ['--demo', bad.id, '--json']);
    assert.equal(badCli.code, 1);

    // The MCP API-key tool exposes the same check.
    const mcpRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'check_demo', arguments: { demo: goodKey } } }),
    });
    const mcp = await mcpRes.json();
    assert.match(mcp.result.content[0].text, /"ok": true/);
    const mcpFix = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'autofix_demo', arguments: { demo: fixableKey } } }),
    });
    const mcpFixData = await mcpFix.json();
    assert.match(mcpFixData.result.content[0].text, /"report"/);

    const planRes = await fetch(`${base}/api/v1/demos/${goodKey}/learning?days=30`, { headers: jsonHeaders });
    assert.equal(planRes.status, 200);
    const plan = await planRes.json();
    assert.ok(Array.isArray(plan.summary));
    assert.ok(Array.isArray(plan.scriptSuggestions));
    assert.equal(plan.days, 30);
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
