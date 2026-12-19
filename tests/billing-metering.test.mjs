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
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Usage metering: report pending minutes to Stripe meter events idempotently', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const meterCalls = [];
  let failNext = false;
  const fixture = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url || '/', 'http://fixture.local');
      if (req.method === 'POST' && url.pathname === '/v1/billing/meter_events') {
        const fields = Object.fromEntries(new URLSearchParams(raw));
        meterCalls.push({ auth: req.headers.authorization || '', fields });
        if (failNext) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'stripe down' } }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ id: `evt_${meterCalls.length}` }));
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-metering-'));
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
      STRIPE_SECRET_KEY: 'sk_test_meter',
      STRIPE_PRICE_ID: 'price_test',
      STRIPE_METER_EVENT_NAME: 'remona_demo_minutes',
      STRIPE_API_BASE: fixtureBase,
      STRIPE_WEBHOOK_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.billing.metering, true);
    assert.equal(health.billing.meterEventName, 'remona_demo_minutes');

    // Link the default workspace to a Stripe customer through the existing webhook.
    const hook = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { client_reference_id: 'team-default', customer: 'cus_test', subscription: 'sub_test' } },
      }),
    });
    assert.equal(hook.status, 200, await hook.clone().text().catch(() => ''));

    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Metering demo',
        slug: 'metering-demo',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        screens: [{ id: 's1', title: 'Home', image: '/images/screen.png', hotspots: [] }],
        steps: [{ say: 'Hello from metering.', action: 'done' }],
        opening: 'Hello from metering.',
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const runSession = async () => {
      const sessRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, { method: 'POST', headers, body: '{}' });
      assert.equal(sessRes.status, 201, await sessRes.clone().text().catch(() => ''));
      const data = await sessRes.json();
      const conn = await connectWs(`ws://127.0.0.1:${port}${data.wsUrl}`);
      try {
        await waitFor(() => conn.messages.some((m) => m.type === 'state' && m.status === 'ready'), 15000, 'mapped agent ready');
        await new Promise((r) => setTimeout(r, 5000));
        conn.ws.send(JSON.stringify({ type: 'end' }));
        await waitFor(async () => {
          const s = (await (await fetch(`${base}/api/sessions/${data.session.id}`)).json()).session;
          return s.status === 'ended';
        }, 10000, 'session ended');
      } finally {
        try {
          conn.ws.close();
        } catch {
          /* ignore */
        }
      }
      return data.session.id;
    };

    const s1 = await runSession();
    assert.ok(s1);
    const billing1 = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing1.metering.configured, true);
    assert.equal(billing1.metering.eventName, 'remona_demo_minutes');
    assert.equal(billing1.metering.customerConfigured, true);
    assert.ok(billing1.metering.currentMinutes >= 0.1, `expected billable minutes, got ${billing1.metering.currentMinutes}`);
    assert.equal(billing1.metering.reportedMinutes, 0);
    assert.equal(billing1.metering.pendingMinutes, billing1.metering.currentMinutes);

    const report1Res = await fetch(`${base}/api/billing/usage/report`, { method: 'POST' });
    assert.equal(report1Res.status, 200, `${stderr}\n${await report1Res.clone().text().catch(() => '')}`);
    const report1 = await report1Res.json();
    assert.equal(report1.ok, true);
    assert.equal(report1.reported, true);
    assert.equal(report1.minutes, billing1.metering.pendingMinutes);
    assert.equal(meterCalls.length, 1);
    assert.equal(meterCalls[0].auth, 'Bearer sk_test_meter');
    assert.equal(meterCalls[0].fields.event_name, 'remona_demo_minutes');
    assert.equal(meterCalls[0].fields['payload[stripe_customer_id]'], 'cus_test');
    assert.equal(Number(meterCalls[0].fields['payload[value]']), report1.minutes);
    assert.match(meterCalls[0].fields.identifier, /^remona-team-default-\d{4}-\d{2}-\d{2}-\d+\.\d{2}$/);

    const billing2 = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing2.metering.pendingMinutes, 0);
    assert.equal(billing2.metering.reportedMinutes, billing2.metering.currentMinutes);
    assert.ok(billing2.metering.lastReportedAt);
    assert.equal(billing2.metering.lastEventId, meterCalls[0].fields.identifier);

    // Second report with no new minutes is a no-op (no additional Stripe call).
    const noop = await (await fetch(`${base}/api/billing/usage/report`, { method: 'POST' })).json();
    assert.equal(noop.ok, true);
    assert.equal(noop.reported, false);
    assert.equal(meterCalls.length, 1);

    // A Stripe failure is recorded and the same pending minutes are retried later.
    await runSession();
    const billing3 = await (await fetch(`${base}/api/billing`)).json();
    assert.ok(billing3.metering.pendingMinutes > 0);
    failNext = true;
    const failedRes = await fetch(`${base}/api/billing/usage/report`, { method: 'POST' });
    assert.equal(failedRes.status, 502);
    const failed = await failedRes.json();
    assert.match(failed.error, /stripe down/);
    const billing4 = await (await fetch(`${base}/api/billing`)).json();
    assert.match(billing4.metering.lastError, /stripe down/);
    assert.equal(billing4.metering.reportedMinutes, billing2.metering.reportedMinutes, 'failed report is not counted');
    assert.ok(billing4.metering.pendingMinutes > 0);

    failNext = false;
    const retryRes = await fetch(`${base}/api/billing/usage/report`, { method: 'POST' });
    assert.equal(retryRes.status, 200);
    const retried = await retryRes.json();
    assert.equal(retried.reported, true);
    assert.equal(meterCalls.length, 3);
    const billing5 = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing5.metering.pendingMinutes, 0);
    assert.equal(billing5.metering.lastError, null);
    assert.equal(billing5.metering.reportedMinutes, billing5.metering.currentMinutes);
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
