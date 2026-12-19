import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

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
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`server did not become healthy: ${lastErr?.message || 'timeout'}`);
}

test('Auth, team, usage, Stripe billing and Slack notifications', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const seen = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body, headers: req.headers });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/checkout/sessions') res.end(JSON.stringify({ id: 'cs_test', url: 'https://pay.example/checkout' }));
      else if (req.url === '/v1/billing_portal/sessions') res.end(JSON.stringify({ id: 'bps_test', url: 'https://pay.example/portal' }));
      else res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mock.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-team-'));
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
      LOG_LEVEL: 'error',
      STRIPE_SECRET_KEY: 'sk_test',
      STRIPE_PRICE_ID: 'price_123',
      STRIPE_WEBHOOK_SECRET: 'whsec_test',
      STRIPE_API_BASE: mockBase,
      SLACK_WEBHOOK_URL: `${mockBase}/slack`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    const health = await waitHealth(base);
    assert.equal(health.billing.stripe, true);
    assert.equal(health.crm.slack, true);
    assert.equal(health.auth.required, false);

    // Open dashboard until the first owner account exists.
    assert.equal((await fetch(`${base}/api/flows`)).status, 200);
    const setupRes = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Owner',
        teamName: 'Acme Team',
        email: 'owner@example.com',
        password: 'Password1',
      }),
    });
    assert.equal(setupRes.status, 201);
    const cookie = setupRes.headers.get('set-cookie').split(';')[0];
    assert.ok(cookie.startsWith('od_session='));
    const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

    assert.equal((await fetch(`${base}/api/flows`)).status, 401);
    assert.equal((await fetch(`${base}/api/flows`, { headers: { Cookie: cookie } })).status, 200);

    const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } })).json();
    assert.equal(me.enabled, true);
    assert.equal(me.authenticated, true);
    assert.equal(me.user.role, 'owner');
    assert.equal(me.user.passwordHash, undefined);
    assert.equal(me.team.name, 'Acme Team');

    // Wrong password fails, right password logs in.
    assert.equal(
      (
        await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'owner@example.com', password: 'Wrong123' }),
        })
      ).status,
      401
    );
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(loginRes.status, 200);

    // Members + seat limit + plan limits.
    const memberRes = await fetch(`${base}/api/team/members`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: 'Password1', role: 'member' }),
    });
    assert.equal(memberRes.status, 201);
    assert.equal((await memberRes.json()).member.role, 'member');
    const team = await (await fetch(`${base}/api/team`, { headers: { Cookie: cookie } })).json();
    assert.equal(team.members.length, 2);
    assert.ok(team.members.every((m) => m.passwordHash === undefined));

    const usage = await (await fetch(`${base}/api/usage`, { headers: { Cookie: cookie } })).json();
    assert.equal(usage.plan.id, 'free');
    assert.equal(usage.usage.monthlyMinutesLimit, 300);

    const starter = await (
      await fetch(`${base}/api/billing/plan`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ plan: 'starter' }),
      })
    ).json();
    assert.equal(starter.plan.id, 'starter');
    assert.equal(starter.usage.monthlyMinutesLimit, 1000);
    assert.equal(
      (
        await fetch(`${base}/api/billing/plan`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ plan: 'made-up' }),
        })
      ).status,
      400
    );

    // Stripe checkout + webhook -> pro plan -> portal.
    const checkoutRes = await fetch(`${base}/api/billing/checkout`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(checkoutRes.status, 200);
    assert.equal((await checkoutRes.json()).url, 'https://pay.example/checkout');
    const checkoutCall = seen.find((s) => s.url === '/v1/checkout/sessions');
    assert.ok(checkoutCall.body.includes('line_items%5B0%5D%5Bprice%5D=price_123'));
    assert.equal(checkoutCall.headers.authorization, 'Bearer sk_test');

    const sign = (raw) => {
      const ts = Math.floor(Date.now() / 1000);
      return `t=${ts},v1=${createHmac('sha256', 'whsec_test').update(`${ts}.${raw}`).digest('hex')}`;
    };
    const completed = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          client_reference_id: 'team-default',
          customer: 'cus_1',
          subscription: 'sub_1',
          customer_details: { email: 'billing@example.com' },
        },
      },
    });
    const webhookRes = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': sign(completed) },
      body: completed,
    });
    assert.equal(webhookRes.status, 200);
    let billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.team.plan, 'pro');
    assert.equal(billing.team.subscriptionStatus, 'active');
    assert.equal(billing.team.stripeCustomerId, 'cus_1');

    const badSig = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' },
      body: completed,
    });
    assert.equal(badSig.status, 400);

    const portalRes = await fetch(`${base}/api/billing/portal`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(portalRes.status, 200);
    assert.equal((await portalRes.json()).url, 'https://pay.example/portal');

    const deleted = JSON.stringify({
      type: 'customer.subscription.deleted',
      data: { object: { customer: 'cus_1' } },
    });
    await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': sign(deleted) },
      body: deleted,
    });
    billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.team.plan, 'free');
    assert.equal(billing.team.subscriptionStatus, 'canceled');

    // Slack notification on lead capture + meet-ready link.
    const sessRes = await fetch(`${base}/api/d/acme-demo/sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();
    const leadRes = await fetch(`${base}/api/sessions/${sess.session.id}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Grace Hopper', email: 'grace@example.com' }),
    });
    assert.equal(leadRes.status, 200);
    const lead = await leadRes.json();
    assert.ok(lead.crm.some((d) => d.provider === 'slack' && d.ok));
    const slackCall = seen.find((s) => s.url === '/slack');
    assert.ok(slackCall.body.includes('Grace Hopper'));
    assert.ok(slackCall.body.includes('grace@example.com'));

    const meetingRes = await fetch(`${base}/api/meetings`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ flowId: 'acme-demo', platform: 'meet' }),
    });
    assert.equal(meetingRes.status, 201);
    const meeting = await meetingRes.json();
    assert.equal(meeting.platform, 'meet');
    assert.match(meeting.url, /\/l\/[a-z0-9]+$/);

    // Logout invalidates the session cookie.
    const logoutRes = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(logoutRes.status, 200);
    assert.equal((await fetch(`${base}/api/flows`, { headers: { Cookie: cookie } })).status, 401);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    mock.close();
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
