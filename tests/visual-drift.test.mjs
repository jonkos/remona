import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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

test('Demo CI visual drift: same page passes, visual-only change fails', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
  } catch {
    t.skip('ffmpeg not installed — visual diff uses ffmpeg to decode screenshots');
    return;
  }

  let variant = 'a';
  const pageA = `<!doctype html><html><head><title>Acme home A</title></head>
    <body style="margin:0;background:#1d4ed8;color:#fff;font-family:sans-serif">
      <div style="padding:48px"><h1 style="font-size:56px;margin:0 0 24px">Acme home</h1>
      <button style="font-size:24px;padding:16px 28px">New Invoice</button></div>
    </body></html>`;
  const pageB = `<!doctype html><html><head><title>Different dashboard B</title></head>
    <body style="margin:0;background:#f97316;color:#111;font-family:sans-serif">
      <div style="padding:48px"><h1 style="font-size:56px;margin:0 0 24px">Completely different layout</h1>
      <p style="font-size:28px">Reports, charts and settings only.</p>
      <div style="width:500px;height:180px;background:#111;border-radius:24px"></div></div>
    </body></html>`;
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/toggle') {
      variant = 'b';
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('b');
    }
    if (url.pathname === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(variant === 'b' ? pageB : pageA);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-visual-drift-'));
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
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      REMONA_API_KEY: 'test-visual-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  const apiHeaders = { ...headers, Authorization: 'Bearer test-visual-key' };
  try {
    await waitHealth(base);
    const createdRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Visual drift demo',
        slug: 'visual-drift-demo',
        targetUrl: `${fixtureBase}/page`,
        mode: 'mapped',
        opening: 'Hello, let me show you Acme.',
        knowledge: 'Acme creates invoices and sends reminders.',
        steps: [{ action: 'done' }],
      }),
    });
    assert.equal(createdRes.status, 201, await createdRes.clone().text().catch(() => ''));
    const flow = (await createdRes.json()).flow;

    const recRes = await fetch(`${base}/api/flows/${flow.id}/screens/record`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        startUrl: `${fixtureBase}/page`,
        actions: [{ url: `${fixtureBase}/page` }],
        waitMs: 400,
        setSteps: false,
      }),
    });
    assert.equal(recRes.status, 201, `${stderr}\n${await recRes.clone().text().catch(() => '')}`);
    const rec = await recRes.json();
    assert.equal(rec.screens.length, 1);
    assert.match(rec.screens[0].image, /^\/images\/map-[a-f0-9]+\.jpg$/);
    assert.equal(rec.screens[0].url, `${fixtureBase}/page`);

    const check = async () => {
      const res = await fetch(`${base}/api/flows/${flow.id}/screens/check`, { method: 'POST' });
      assert.equal(res.status, 200, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return res.json();
    };
    const deep = async () => {
      const res = await fetch(`${base}/api/v1/demos/visual-drift-demo/check`, {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({ deep: true }),
      });
      assert.equal(res.status, 200, await res.clone().text().catch(() => ''));
      return res.json();
    };

    // Unchanged page: visual diff is same and deep CI passes both checks.
    const same = await check();
    assert.equal(same.results[0].visual.status, 'same', JSON.stringify(same.results[0]));
    assert.ok(same.results[0].visual.diffRatio < 0.05, `diff ratio ${same.results[0].visual.diffRatio}`);
    assert.equal(same.results[0].status, 'ok');
    const sameDeep = await deep();
    const sameVisualCheck = sameDeep.checks.find((c) => c.id === 'deep_visual');
    assert.ok(sameVisualCheck, 'deep_visual check is present');
    assert.equal(sameVisualCheck.status, 'pass', sameVisualCheck.detail);
    assert.equal(sameDeep.checks.find((c) => c.id === 'deep_drift').status, 'pass');

    // Change only the visual page (no hotspot labels changed because the screen has no hotspots).
    const toggle = await fetch(`${fixtureBase}/toggle`);
    assert.equal(toggle.status, 200);
    const changed = await check();
    assert.equal(changed.results[0].visual.status, 'changed', JSON.stringify(changed.results[0]));
    assert.ok(changed.results[0].visual.diffRatio > 0.05, `diff ratio ${changed.results[0].visual.diffRatio}`);
    assert.equal(changed.results[0].status, 'changed');
    assert.match(changed.results[0].detail || '', /Visual:/);

    const changedDeep = await deep();
    const changedVisualCheck = changedDeep.checks.find((c) => c.id === 'deep_visual');
    assert.equal(changedVisualCheck.status, 'fail');
    assert.match(changedVisualCheck.detail, /50%|% pixels changed/);
    assert.equal(changedDeep.checks.find((c) => c.id === 'deep_drift').status, 'fail');

    // The latest report is persisted on the flow (dashboard Drift check).
    const saved = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    assert.equal(saved.screenDrift.results[0].visual.status, 'changed');
    assert.ok(saved.screenDrift.results[0].visual.diffRatio > 0.05);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
