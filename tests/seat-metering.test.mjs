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

test('Seat metering: active member count syncs to the Stripe subscription item quantity', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const seen = [];
  const updates = [];
  let quantity = 1;
  let failNextUpdate = false;
  const fixture = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url || '/', 'http://fixture.local');
      seen.push({ method: req.method, path: url.pathname, body: raw, auth: req.headers.authorization || '' });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && url.pathname === '/v1/subscriptions/sub_test') {
        res.writeHead(200);
        return res.end(JSON.stringify({ id: 'sub_test', items: { data: [{ id: 'si_test', quantity }] } }));
      }
      if (req.method === 'POST' && url.pathname === '/v1/subscriptions/sub_test') {
        const fields = Object.fromEntries(new URLSearchParams(raw));
        if (failNextUpdate) {
          res.writeHead(500);
          return res.end(JSON.stringify({ error: { message: 'subscriptions down' } }));
        }
        updates.push(fields);
        quantity = Number(fields['items[0][quantity]']);
        res.writeHead(200);
        return res.end(JSON.stringify({ id: 'sub_test', items: { data: [{ id: 'si_test', quantity }] } }));
      }
      res.writeHead(404);
      res.end(JSON.stringify({ error: { message: 'not found' } }));
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-seat-metering-'));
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
      STRIPE_SECRET_KEY: 'sk_test_seats',
      STRIPE_PRICE_ID: 'price_test',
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
    assert.equal(health.billing.seatMetering, true);

    const setupRes = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Owner', teamName: 'Seat Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setupRes.status, 201, `${stderr}\n${await setupRes.clone().text().catch(() => '')}`);
    const cookie = setupRes.headers.get('set-cookie').split(';')[0];
    const authHeaders = { ...headers, Cookie: cookie };

    const hook = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'checkout.session.completed',
        data: {
          object: {
            client_reference_id: 'team-default',
            customer: 'cus_test',
            subscription: 'sub_test',
            customer_details: { email: 'billing@example.com' },
          },
        },
      }),
    });
    assert.equal(hook.status, 200);

    let billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.configured, true);
    assert.equal(billing.seatMetering.currentSeats, 1);
    assert.equal(billing.seatMetering.lastSyncedSeats, null);
    assert.equal(billing.seatMetering.needsSync, true);
    assert.equal(billing.seatMetering.subscriptionConfigured, true);
    assert.equal(billing.seatMetering.subscriptionItemId, null);

    const firstSyncRes = await fetch(`${base}/api/billing/seats/sync`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(firstSyncRes.status, 200, `${stderr}\n${await firstSyncRes.clone().text().catch(() => '')}`);
    const firstSync = await firstSyncRes.json();
    assert.equal(firstSync.ok, true);
    assert.equal(firstSync.synced, true);
    assert.equal(firstSync.seats, 1);
    assert.equal(updates.length, 1);
    assert.equal(updates[0]['items[0][id]'], 'si_test');
    assert.equal(updates[0]['items[0][quantity]'], '1');
    assert.equal(updates[0].proration_behavior, 'create_prorations');
    assert.ok(seen.some((s) => s.method === 'GET' && s.path === '/v1/subscriptions/sub_test'));
    assert.ok(seen.every((s) => s.auth === 'Bearer sk_test_seats'));
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.lastSyncedSeats, 1);
    assert.equal(billing.seatMetering.subscriptionItemId, 'si_test');
    assert.equal(billing.seatMetering.needsSync, false);
    assert.ok(billing.seatMetering.lastSyncedAt);
    assert.equal(billing.seatMetering.lastError, null);

    // A second sync with unchanged seats is a no-op.
    const noop = await (await fetch(`${base}/api/billing/seats/sync`, { method: 'POST', headers: { Cookie: cookie } })).json();
    assert.equal(noop.ok, true);
    assert.equal(noop.synced, false);
    assert.equal(updates.length, 1);

    // Adding a member updates the subscription quantity automatically.
    const memberRes = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: 'Password1', role: 'member' }),
    });
    assert.equal(memberRes.status, 201, `${stderr}\n${await memberRes.clone().text().catch(() => '')}`);
    const member = (await memberRes.json()).member;
    assert.equal(updates.length, 2);
    assert.equal(updates[1]['items[0][quantity]'], '2');
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.currentSeats, 2);
    assert.equal(billing.seatMetering.lastSyncedSeats, 2);
    assert.equal(billing.seatMetering.needsSync, false);

    // A Stripe failure does not block adding the member; the seat delta stays pending and can retry.
    failNextUpdate = true;
    const member2Res = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Grace', email: 'grace@example.com', password: 'Password1', role: 'member' }),
    });
    assert.equal(member2Res.status, 201, `${stderr}\n${await member2Res.clone().text().catch(() => '')}`);
    const member2 = (await member2Res.json()).member;
    failNextUpdate = false;
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.currentSeats, 3);
    assert.equal(billing.seatMetering.lastSyncedSeats, 2);
    assert.equal(billing.seatMetering.needsSync, true);
    assert.match(billing.seatMetering.lastError, /subscriptions down/);
    assert.equal(updates.length, 2, 'failed update is not counted as synced');

    const retryRes = await fetch(`${base}/api/billing/seats/sync`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(retryRes.status, 200);
    const retried = await retryRes.json();
    assert.equal(retried.synced, true);
    assert.equal(retried.seats, 3);
    assert.equal(updates.length, 3);
    assert.equal(updates[2]['items[0][quantity]'], '3');
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.lastSyncedSeats, 3);
    assert.equal(billing.seatMetering.lastError, null);
    assert.equal(billing.seatMetering.needsSync, false);

    // Removing a member syncs the lower seat count.
    const removeRes = await fetch(`${base}/api/team/members/${member2.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    assert.equal(removeRes.status, 200, await removeRes.clone().text().catch(() => ''));
    assert.equal(updates.length, 4);
    assert.equal(updates[3]['items[0][quantity]'], '2');
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.seatMetering.currentSeats, 2);
    assert.equal(billing.seatMetering.lastSyncedSeats, 2);
    assert.equal(billing.seatMetering.needsSync, false);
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
