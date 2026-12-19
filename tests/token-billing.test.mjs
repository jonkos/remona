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
const poster = path.join(root, 'web', 'public', 'site', 'poster-promo.jpg');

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

test('LLM token metering: report pending tokens to Stripe as a separate meter', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const meterCalls = [];
  let failNext = false;
  const draft = {
    name: 'Token Billing Demo',
    goal: 'Show how to create an invoice.',
    knowledge: 'Acme creates invoices and sends reminders.',
    steps: [
      { say: 'Open the new invoice page.', action: 'click', matchText: 'New Invoice' },
      { say: 'Done.', action: 'done' },
    ],
  };
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/product') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(
        '<html><head><title>Acme</title></head><body><h1>Acme Invoicing</h1><button>New Invoice</button></body></html>'
      );
    }
    if (req.method === 'POST' && url.pathname === '/v1/billing/meter_events') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const fields = Object.fromEntries(new URLSearchParams(raw));
        meterCalls.push({ auth: req.headers.authorization || '', fields });
        if (failNext) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'stripe down' } }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: `evt_${meterCalls.length}` }));
      });
      return;
    }
    if (url.pathname === '/v1/chat/completions') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ ...draft, name: `${draft.name} ${meterCalls.length + 1}` }) } }],
            usage: { prompt_tokens: 111, completion_tokens: 222, total_tokens: 333 },
          })
        );
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-token-billing-'));
  fs.mkdirSync(path.join(dataDir, 'images'), { recursive: true });
  if (fs.existsSync(poster)) fs.copyFileSync(poster, path.join(dataDir, 'images', 'screen.jpg'));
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
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      LLM_BASE_URL: `${fixtureBase}/v1`,
      LLM_API_KEY: 'test-llm-key',
      LLM_MODEL: 'mock-model',
      LLM_CACHE: 'off',
      STRIPE_SECRET_KEY: 'sk_test_token_meter',
      STRIPE_PRICE_ID: 'price_test',
      STRIPE_METER_EVENT_NAME: 'remona_demo_minutes',
      STRIPE_TOKEN_METER_EVENT_NAME: 'remona_llm_tokens',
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
    assert.equal(health.billing.tokenMetering, true);
    assert.equal(health.billing.tokenMeterEventName, 'remona_llm_tokens');

    const hook = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { client_reference_id: 'team-default', customer: 'cus_test', subscription: 'sub_test' } },
      }),
    });
    assert.equal(hook.status, 200);

    const generate = async (goal) => {
      const res = await fetch(`${base}/api/flows/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetUrl: `${fixtureBase}/product`, goal, mode: 'live' }),
      });
      assert.equal(res.status, 201, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return res.json();
    };

    await generate('show creating an invoice');
    let billing = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing.tokenMetering.configured, true);
    assert.equal(billing.tokenMetering.eventName, 'remona_llm_tokens');
    assert.equal(billing.tokenMetering.customerConfigured, true);
    assert.equal(billing.tokenMetering.currentTokens, 333);
    assert.equal(billing.tokenMetering.reportedTokens, 0);
    assert.equal(billing.tokenMetering.pendingTokens, 333);

    const report1Res = await fetch(`${base}/api/billing/tokens/report`, { method: 'POST' });
    assert.equal(report1Res.status, 200, `${stderr}\n${await report1Res.clone().text().catch(() => '')}`);
    const report1 = await report1Res.json();
    assert.equal(report1.ok, true);
    assert.equal(report1.reported, true);
    assert.equal(report1.tokens, 333);
    assert.equal(meterCalls.length, 1);
    assert.equal(meterCalls[0].auth, 'Bearer sk_test_token_meter');
    assert.equal(meterCalls[0].fields.event_name, 'remona_llm_tokens');
    assert.equal(meterCalls[0].fields['payload[stripe_customer_id]'], 'cus_test');
    assert.equal(Number(meterCalls[0].fields['payload[value]']), 333);
    assert.match(meterCalls[0].fields.identifier, /^remona-tokens-team-default-\d{4}-\d{2}-\d{2}-333$/);

    billing = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing.tokenMetering.pendingTokens, 0);
    assert.equal(billing.tokenMetering.reportedTokens, 333);
    assert.ok(billing.tokenMetering.lastReportedAt);
    assert.equal(billing.tokenMetering.lastEventId, meterCalls[0].fields.identifier);

    const noop = await (await fetch(`${base}/api/billing/tokens/report`, { method: 'POST' })).json();
    assert.equal(noop.ok, true);
    assert.equal(noop.reported, false);
    assert.equal(meterCalls.length, 1);

    // The minute meter is untouched: there are no demo sessions in this test.
    const minuteNoop = await (await fetch(`${base}/api/billing/usage/report`, { method: 'POST' })).json();
    assert.equal(minuteNoop.ok, true);
    assert.equal(minuteNoop.reported, false);
    assert.equal(meterCalls.length, 1);

    await generate('show creating a second invoice');
    billing = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing.tokenMetering.currentTokens, 666);
    assert.equal(billing.tokenMetering.pendingTokens, 333);

    failNext = true;
    const failedRes = await fetch(`${base}/api/billing/tokens/report`, { method: 'POST' });
    assert.equal(failedRes.status, 502);
    const failed = await failedRes.json();
    assert.match(failed.error, /stripe down/);
    billing = await (await fetch(`${base}/api/billing`)).json();
    assert.match(billing.tokenMetering.lastError, /stripe down/);
    assert.equal(billing.tokenMetering.reportedTokens, 333, 'failed report is not counted');
    assert.equal(billing.tokenMetering.pendingTokens, 333);

    failNext = false;
    const retryRes = await fetch(`${base}/api/billing/tokens/report`, { method: 'POST' });
    assert.equal(retryRes.status, 200);
    const retried = await retryRes.json();
    assert.equal(retried.reported, true);
    assert.equal(retried.tokens, 333);
    assert.equal(meterCalls.length, 3);
    assert.equal(Number(meterCalls[2].fields['payload[value]']), 333);
    assert.match(meterCalls[2].fields.identifier, /^remona-tokens-team-default-\d{4}-\d{2}-\d{2}-666$/);
    billing = await (await fetch(`${base}/api/billing`)).json();
    assert.equal(billing.tokenMetering.pendingTokens, 0);
    assert.equal(billing.tokenMetering.lastError, null);
    assert.equal(billing.tokenMetering.reportedTokens, 666);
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
