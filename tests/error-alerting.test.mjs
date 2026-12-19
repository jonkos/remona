import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Error alert webhook: sends request context and rate-limits duplicates', { timeout: 30000 }, async (t) => {
  if (!fs.existsSync(path.join(root, 'dist', 'alerts.js'))) {
    t.skip('dist/alerts.js not found — run pnpm build first');
    return;
  }
  const payloads = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try { payloads.push(JSON.parse(body)); } catch { payloads.push(body); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/alert`;
  process.env.REMONA_ALERT_WEBHOOK_URL = url;
  process.env.REMONA_ALERT_MIN_INTERVAL_MS = '1000';
  process.env.REMONA_OFFLINE = 'off';
  const { notifyErrorAlert, alertStats } = await import(`../dist/alerts.js?test=${Date.now()}`);
  try {
    await notifyErrorAlert({ method: 'GET', url: '/api/boom', status: 500, message: 'boom', requestId: 'req-7', durationMs: 12 });
    await notifyErrorAlert({ method: 'GET', url: '/api/boom', status: 500, message: 'boom', requestId: 'req-8', durationMs: 9 });
    assert.equal(payloads.length, 1, 'duplicate inside window is suppressed');
    assert.equal(payloads[0].event, 'remona.error');
    assert.equal(payloads[0].status, 500);
    assert.equal(payloads[0].url, '/api/boom');
    assert.equal(payloads[0].requestId, 'req-7');
    assert.match(payloads[0].text, /Remona 500 GET \/api\/boom: boom/);
    await new Promise((r) => setTimeout(r, 1100));
    await notifyErrorAlert({ method: 'POST', url: '/api/other', status: 502, message: 'upstream down', requestId: 'req-9' });
    assert.equal(payloads.length, 2, 'different error after interval is delivered');
    const stats = alertStats();
    assert.equal(stats.configured, true);
    assert.equal(stats.sent, 2);
    assert.equal(stats.failed, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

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

test('Server 500 errors are recorded and delivered to the alert webhook', { timeout: 60000 }, async (t) => {
  const distServer = path.join(root, 'dist', 'server.js');
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const payloads = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        payloads.push(JSON.parse(body));
      } catch {
        payloads.push(body);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const alertUrl = `http://127.0.0.1:${mock.address().port}/alert`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-alerting-'));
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
      LOG_LEVEL: 'error',
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      REMONA_ALERT_WEBHOOK_URL: alertUrl,
      REMONA_ALERT_MIN_INTERVAL_MS: '1000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  try {
    const deadline = Date.now() + 15000;
    let health = null;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${base}/api/health`);
        if (res.ok) {
          health = await res.json();
          break;
        }
      } catch {
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(health?.ok, `server did not start: ${logs}`);
    assert.equal(health.alerting.configured, true);
    assert.equal(health.monitoring.errorsTotal, 0);

    const session = await (
      await fetch(`${base}/api/d/acme-demo/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).json();
    const trigger = () =>
      fetch(`${base}/api/sessions/${session.session.id}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: [null] }),
      });
    const res = await trigger();
    assert.equal(res.status, 500);
    assert.match(await res.text(), /Internal Server Error/);
    const waitDeadline = Date.now() + 8000;
    let after = null;
    while (Date.now() < waitDeadline) {
      after = await (await fetch(`${base}/api/health`)).json();
      if (after.monitoring.errorsTotal >= 1 && after.alerting.sent >= 1) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(after.monitoring.errorsTotal, 1, '500 must be recorded in error monitoring');
    assert.equal(after.alerting.sent, 1, '500 must be delivered to the alert webhook');
    assert.equal(after.alerting.failed, 0);
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].event, 'remona.error');
    assert.equal(payloads[0].status, 500);
    assert.equal(payloads[0].method, 'POST');
    assert.match(payloads[0].url, /\/api\/sessions\/.+\/answers$/);
    assert.match(payloads[0].message, /question/);
    assert.ok(payloads[0].requestId, 'alert includes the request id');

    // A second error inside the min interval is suppressed.
    const second = await trigger();
    assert.equal(second.status, 500);
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(payloads.length, 1, 'alert rate limit must suppress duplicates inside the interval');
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
