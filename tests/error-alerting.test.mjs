import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
