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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Browser screen import API and UI drift detection', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  let appMode = 'v1';
  const appPort = await freePort();
  const app = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (pathname === '/') {
      res.end('<!doctype html><h1>Home</h1><a href="/invoices">Invoices</a><a href="/settings">Settings</a>');
    } else if (pathname === '/invoices') {
      res.end(
        appMode === 'v1'
          ? '<!doctype html><h1>Invoices</h1><button>New Invoice</button><button>Filter</button>'
          : '<!doctype html><h1>Invoices</h1><button>Create invoice</button><button>Filter</button>'
      );
    } else {
      res.end('<!doctype html><h1>Settings</h1><button>Save</button>');
    }
  });
  await new Promise((r) => app.listen(appPort, '127.0.0.1', r));
  const appBase = `http://127.0.0.1:${appPort}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-rec-ux-'));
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
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Drift demo',
        slug: 'drift-demo',
        product: 'Drift app',
        targetUrl: `${appBase}/`,
        language: 'en',
        steps: [],
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;
    assert.ok(flow.allowedOrigins.includes(appBase));

    const recRes = await fetch(`${base}/api/flows/${flow.id}/screens/record`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        startUrl: `${appBase}/`,
        actions: [{ url: `${appBase}/` }, { clickText: 'Invoices' }],
        setSteps: false,
      }),
    });
    assert.equal(recRes.status, 201, `${stderr}\n${await recRes.clone().text().catch(() => '')}`);
    const rec = await recRes.json();
    assert.equal(rec.screens.length, 2);
    assert.equal(rec.screens[1].url, `${appBase}/invoices`);
    assert.ok(rec.screens[1].hotspots.some((h) => h.label === 'New Invoice'));

    // Unchanged page: all screens OK.
    const checkOk = await fetch(`${base}/api/flows/${flow.id}/screens/check`, { method: 'POST' });
    assert.equal(checkOk.status, 200, await checkOk.clone().text().catch(() => ''));
    const checkedOk = await checkOk.json();
    assert.equal(checkedOk.results.length, 2);
    assert.ok(checkedOk.results.every((r) => r.status === 'ok'), JSON.stringify(checkedOk.results));
    assert.equal(checkedOk.results[1].missingHotspots.length, 0);

    // Changed button label: drift check flags the second screen and names the missing hotspot.
    appMode = 'v2';
    const checkChanged = await fetch(`${base}/api/flows/${flow.id}/screens/check`, { method: 'POST' });
    assert.equal(checkChanged.status, 200);
    const checkedChanged = await checkChanged.json();
    const changed = checkedChanged.results.find((r) => r.screenId === rec.screens[1].id);
    assert.equal(changed.status, 'changed');
    assert.ok(changed.missingHotspots.includes('New Invoice'), JSON.stringify(changed.missingHotspots));
    assert.ok(checkedChanged.flow.screenDrift?.results?.length === 2, 'drift report is persisted on flow');

    // Extension/bookmarklet import via API key.
    const keyRes = await fetch(`${base}/api/keys`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Extension key', scope: 'write' }),
    });
    assert.equal(keyRes.status, 201);
    const writeKey = (await keyRes.json()).key.key;
    const readKeyRes = await fetch(`${base}/api/keys`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Read key', scope: 'read' }),
    });
    const readKey = (await readKeyRes.json()).key.key;
    const fakeImage = `data:image/jpeg;base64,${Buffer.alloc(500, 7).toString('base64')}`;
    const importBody = {
      title: 'Billing from browser',
      url: `${appBase}/settings`,
      image: fakeImage,
      caption: 'Captured from a logged-in browser tab',
      text: 'Billing settings page text',
      hotspots: [{ id: 'h1', label: 'Save', x: 0.2, y: 0.3, w: 0.2, h: 0.05, tag: 'button' }],
    };
    const readOnlyImport = await fetch(`${base}/api/v1/demos/drift-demo/screens/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readKey}` },
      body: JSON.stringify(importBody),
    });
    assert.equal(readOnlyImport.status, 403);
    const importRes = await fetch(`${base}/api/v1/demos/drift-demo/screens/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${writeKey}` },
      body: JSON.stringify(importBody),
    });
    assert.equal(importRes.status, 201, await importRes.clone().text().catch(() => ''));
    const imported = await importRes.json();
    assert.equal(imported.ok, true);
    assert.equal(imported.screen.title, 'Billing from browser');
    assert.match(imported.screen.image, /^\/images\/ext-.+\.jpg$/);
    assert.equal(imported.demo.screens_count, 3);
    assert.equal(imported.screen.url, `${appBase}/settings`);
    const imageRes = await fetch(`${base}${imported.screen.image}`);
    assert.equal(imageRes.status, 200);
    assert.match(imageRes.headers.get('content-type') || '', /image\/jpeg/);
    assert.equal((await imageRes.arrayBuffer()).byteLength, 500);

    const flowAfter = await (await fetch(`${base}/api/flows/${flow.id}`)).json();
    assert.equal(flowAfter.flow.mode, 'mapped');
    assert.equal(flowAfter.flow.screens.length, 3);
    assert.equal(flowAfter.flow.screens[2].hotspots[0].label, 'Save');

    // Invalid image / oversized or missing data URL is refused.
    const badImage = await fetch(`${base}/api/v1/demos/drift-demo/screens/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${writeKey}` },
      body: JSON.stringify({ ...importBody, image: 'not-a-data-url' }),
    });
    assert.equal(badImage.status, 400);
  } finally {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    await new Promise((r) => app.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
