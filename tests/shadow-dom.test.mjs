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
const chromiumPath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame' && msg.type !== 'cursor') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
    ws.addEventListener('open', () => resolve({ ws, messages }));
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

async function waitFor(fn, timeoutMs = 25000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test('Recorder and scripted agent work with open shadow DOM controls', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromiumPath)) {
    t.skip('chromium is not available');
    return;
  }
  const appPort = await freePort();
  let clicks = 0;
  const app = http.createServer((req, res) => {
    if (req.url === '/clicked') {
      clicks++;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('clicked');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>Shadow App</title></head><body>
      <h1>Shadow Portal</h1>
      <div id="host"></div>
      <script>
        const root = document.getElementById('host').attachShadow({ mode: 'open' });
        root.innerHTML = '<h2>Shadow widget</h2><a id="shadow-link" href="/clicked">Create invoice</a>';
      </script>
    </body></html>`);
  });
  await new Promise((r) => app.listen(appPort, '127.0.0.1', r));
  const appBase = `http://127.0.0.1:${appPort}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-shadow-'));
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
        name: 'Shadow demo',
        slug: 'shadow-demo',
        product: 'Shadow product',
        targetUrl: `${appBase}/`,
        language: 'en',
        steps: [
          { say: 'Let me click the shadow button.', action: 'click', matchText: 'Create invoice' },
          { say: 'The shadow button was clicked.', action: 'done' },
        ],
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const recRes = await fetch(`${base}/api/flows/${flow.id}/screens/record`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ startUrl: `${appBase}/`, actions: [{ url: `${appBase}/` }], setSteps: false }),
    });
    assert.equal(recRes.status, 201, `${stderr}\n${await recRes.clone().text().catch(() => '')}`);
    const rec = await recRes.json();
    assert.ok(
      rec.screens[0].hotspots.some((h) => h.label === 'Create invoice'),
      'recorder should extract hotspots from open shadow DOM'
    );
    assert.equal(clicks, 0, 'recording does not click');
    // Recording switches the flow to mapped; switch back to live to test the browser agent.
    const livePatch = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ mode: 'live', screens: [] }),
    });
    assert.equal(livePatch.status, 200);

    const sessRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();
    const conn = await connectWs(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    try {
      await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'ready');
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /shadow button was clicked/i.test(m.text)),
        25000,
        'scripted click completed'
      );
      await waitFor(() => clicks >= 1, 5000, 'shadow button click reached server');
      assert.ok(
        !conn.messages.some((m) => m.type === 'assistant_message' && /couldn't complete that step/i.test(m.text)),
        'agent must not fail on shadow DOM click'
      );
    } finally {
      try {
        conn.ws.send(JSON.stringify({ type: 'end' }));
      } catch {
        /* ignore */
      }
      conn.ws.close();
    }
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise((r) => app.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
