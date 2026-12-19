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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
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
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame' && msg.type !== 'cursor') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
  });
}

async function waitFor(fn, timeoutMs = 30000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test('Automatic recap/follow-up emails include transcript and booking link via Resend', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium} — set CHROMIUM_PATH to run the browser test`);
    return;
  }
  const emails = [];
  const resendKey = 're_test_outreach_123';
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/emails' && req.method === 'POST') {
        emails.push({
          auth: String(req.headers.authorization || ''),
          body: JSON.parse(body || '{}'),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: `email-${emails.length}` }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const resendBase = `http://127.0.0.1:${mock.address().port}`;
  const bookingUrl = 'https://example.com/book-demo';
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-outreach-'));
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
      CHROMIUM_PATH: chromium,
      LOG_LEVEL: 'error',
      RATE_LIMIT_ENABLED: 'off',
      LLM_API_KEY: '',
      TTS_ENABLED: 'off',
      REMONA_AUTO_RECAP: 'on',
      REMONA_BOOKING_URL: bookingUrl,
      RESEND_API_KEY: resendKey,
      RESEND_API_BASE: resendBase,
      EMAIL_FROM: 'Remona <demo@example.com>',
      FOLLOWUP_DELAY_DAYS: '0',
      FOLLOWUP_INTERVAL_MS: '60000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  try {
    const health = await waitHealth(base);
    assert.equal(health.outreach.email, true);
    assert.equal(health.outreach.autoRecap, true);
    assert.equal(health.outreach.bookingUrl, bookingUrl);
    const publicDemo = await (await fetch(`${base}/api/d/acme-demo`)).json();
    assert.equal(publicDemo.flow.bookingUrl, bookingUrl);

    // 1) Email known when the demo starts -> auto recap on end, then scheduled follow-up.
    const sessRes = await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor: { name: 'Ada Lovelace', email: 'ada@example.com' } }),
    });
    const sess = await sessRes.json();
    assert.equal(sessRes.status, 201);
    const conn = await connectWs(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    try {
      await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'agent ready');
      conn.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn.messages.some((m) => m.type === 'assistant_message' && /Acme/i.test(m.text)),
        30000,
        'opening message'
      );
      conn.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(() => emails.length >= 1, 15000, 'auto recap email');
    } finally {
      conn.ws.close();
    }
    const recap = emails[0];
    assert.equal(recap.auth, `Bearer ${resendKey}`);
    assert.equal(recap.body.from, 'Remona <demo@example.com>');
    assert.deepEqual(recap.body.to, ['ada@example.com']);
    assert.match(recap.body.subject, /recap/i);
    assert.match(recap.body.text, /Ada/);
    assert.match(recap.body.text, /Conversation:/);
    assert.match(recap.body.text, /Next step: Book a live call: https:\/\/example\.com\/book-demo/);
    await waitFor(async () => {
      const data = await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json();
      return Boolean(data.session?.recap?.sentAt);
    }, 10000, 'recap sentAt');
    const afterRecap = await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json();
    assert.ok(afterRecap.session.crm.some((d) => d.provider === 'email' && d.ok && /auto recap/i.test(d.detail || '')));

    const run = await (await fetch(`${base}/api/follow-ups/run`, { method: 'POST' })).json();
    assert.equal(run.sent, 1);
    await waitFor(() => emails.length >= 2, 10000, 'follow-up email');
    const followUp = emails[1];
    assert.match(followUp.body.subject, /Following up/i);
    assert.match(followUp.body.text, /Ada/);
    assert.match(followUp.body.text, /Next step: Book a live call: https:\/\/example\.com\/book-demo/);

    // 2) Email captured after the session ended -> lead route sends the auto recap as well.
    const sess2 = await (await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })).json();
    const conn2 = await connectWs(`ws://127.0.0.1:${port}${sess2.wsUrl}`);
    try {
      await waitFor(() => conn2.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'agent ready 2');
      conn2.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(
        () => conn2.messages.some((m) => m.type === 'assistant_message'),
        30000,
        'opening message 2'
      );
      conn2.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => {
        const data = await (await fetch(`${base}/api/sessions/${sess2.session.id}`)).json();
        return data.session?.status === 'ended';
      }, 10000, 'session 2 ended');
    } finally {
      conn2.ws.close();
    }
    const leadRes = await fetch(`${base}/api/sessions/${sess2.session.id}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Grace Hopper', email: 'grace@example.com' }),
    });
    assert.equal(leadRes.status, 200);
    const lead = await leadRes.json();
    assert.equal(lead.autoRecap?.sent, true);
    assert.ok(lead.recap?.sentAt);
    await waitFor(() => emails.length >= 3, 10000, 'lead auto recap email');
    assert.deepEqual(emails[2].body.to, ['grace@example.com']);
    assert.match(emails[2].body.text, /Grace/);
    assert.match(emails[2].body.text, /https:\/\/example\.com\/book-demo/);

    assert.equal(logs.includes(resendKey), false, 'Resend key must not appear in logs');
  } catch (err) {
    if (logs) console.error('server logs:\n' + logs);
    throw err;
  } finally {
    await new Promise((resolve) => mock.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
