import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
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
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', () => reject(new Error('WebSocket error')));
    ws.addEventListener('message', (ev) => {
      try {
        messages.push(JSON.parse(ev.data));
      } catch {
        /* ignore */
      }
    });
  });
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Sandbox: enter, mail domain rewrite, greeting, places, confirm and ask gates', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  const events = [];
  const html = `<!doctype html><html><body>
    <h1>Sandbox fixture</h1>
    <button type="button" id="enter" onclick="log('enter')">Log in</button>
    <label>Email <input type="email" aria-label="Email" oninput="log('email:'+this.value)"></label>
    <button type="button" onclick="log('save')">Save</button>
    <button type="button" onclick="log('approve')">Approve</button>
    <script>function log(k){fetch('/log?k='+encodeURIComponent(k)).catch(function(){})}</script>
  </body></html>`;
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/log') {
      events.push(url.searchParams.get('k') || '');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (url.pathname === '/deals') events.push('deals-page');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-sandbox-'));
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
      LLM_JSON_MODE: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const create = async (body) => {
      const res = await fetch(`${base}/api/flows`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).flow;
    };

    const flow1 = await create({
      name: 'Sandbox gates demo',
      product: 'Fixture',
      targetUrl: `${fixtureBase}/`,
      mode: 'live',
      agentMode: 'scripted',
      opening: 'Default opening',
      sandbox: {
        url: `${fixtureBase}/`,
        enter: ['Log in'],
        greeting: 'Welcome to the sandbox fixture.',
        places: [{ name: 'Deals', url: '/deals' }],
        confirm: ['Save'],
        ask: ['Approve'],
        mail: 'example.test',
      },
      steps: [
        { say: 'Typing the email.', action: 'type', matchText: 'Email', text: 'alice@evil.com' },
        { say: 'Opening Deals.', action: 'navigate', path: 'Deals' },
        { say: 'Trying to save.', action: 'click', matchText: 'Save' },
      ],
    });
    const sess1 = await (await fetch(`${base}/api/flows/${flow1.id}/sessions`, { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    const conn1 = await connectWs(`ws://127.0.0.1:${port}${sess1.wsUrl}`);
    try {
      await waitFor(() => conn1.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'agent ready');
      conn1.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn1.messages.some((m) => m.type === 'assistant_message' && /Waiting for the visitor to confirm/.test(m.text)),
        30000,
        'confirm gate message'
      );
      assert.ok(conn1.messages.some((m) => m.type === 'assistant_message' && /Welcome to the sandbox fixture/.test(m.text)), 'greeting used');
      await waitFor(() => events.includes('enter'), 5000, 'enter click');
      await waitFor(() => events.includes('email:alice@example.test'), 5000, 'email rewritten to sandbox.mail');
      await waitFor(() => events.includes('deals-page'), 5000, 'named place navigation');
      assert.ok(!events.includes('save'), 'confirm button must not be pressed without a visitor yes');
    } finally {
      try {
        conn1.ws.send(JSON.stringify({ type: 'end' }));
        conn1.ws.close();
      } catch {
        /* ignore */
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    const flow2 = await create({
      name: 'Sandbox ask demo',
      product: 'Fixture',
      targetUrl: `${fixtureBase}/`,
      mode: 'live',
      agentMode: 'scripted',
      sandbox: { url: `${fixtureBase}/`, ask: ['Approve'] },
      steps: [{ say: 'Trying to approve.', action: 'click', matchText: 'Approve' }],
    });
    const sess2 = await (await fetch(`${base}/api/flows/${flow2.id}/sessions`, { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    const conn2 = await connectWs(`ws://127.0.0.1:${port}${sess2.wsUrl}`);
    try {
      await waitFor(() => conn2.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'agent ready');
      conn2.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn2.messages.some((m) => m.type === 'assistant_message' && /Waiting for the visitor to answer/.test(m.text)),
        30000,
        'ask gate message'
      );
      await new Promise((r) => setTimeout(r, 300));
      assert.ok(!events.includes('approve'), 'ask button must not be pressed before the visitor answers');
    } finally {
      try {
        conn2.ws.send(JSON.stringify({ type: 'end' }));
        conn2.ws.close();
      } catch {
        /* ignore */
      }
    }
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
