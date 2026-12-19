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
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

test('Billing warnings, usage export, estimate and Stripe invoices', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const stripeCalls = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    stripeCalls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams) });
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/v1/invoices') {
      assert.equal(url.searchParams.get('customer'), 'cus_usage');
      res.end(
        JSON.stringify({
          data: [
            {
              id: 'in_001',
              number: 'INV-001',
              status: 'paid',
              amount_due: 2900,
              amount_paid: 2900,
              currency: 'usd',
              created: 1767225600,
              period_start: 1767225600,
              period_end: 1769904000,
              hosted_invoice_url: 'https://invoice.stripe.test/in_001',
              invoice_pdf: 'https://invoice.stripe.test/in_001.pdf',
            },
            {
              id: 'in_002',
              number: null,
              status: 'open',
              amount_due: 9900,
              amount_paid: 0,
              currency: 'eur',
              created: 1769904000,
              period_start: 1769904000,
              period_end: 1772496000,
            },
          ],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'not found' }));
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-billing-usage-'));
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
      STRIPE_SECRET_KEY: 'sk_test_billing',
      STRIPE_PRICE_ID: 'price_test',
      STRIPE_API_BASE: fixtureBase,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const setupRes = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Owner', teamName: 'Billing Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setupRes.status, 201, `${stderr}\n${await setupRes.clone().text().catch(() => '')}`);
    const cookie = setupRes.headers.get('set-cookie').split(';')[0];
    const ownerHeaders = { ...jsonHeaders, Cookie: cookie };
    for (const [name, email] of [
      ['Member One', 'one@example.com'],
      ['Member Two', 'two@example.com'],
    ]) {
      const res = await fetch(`${base}/api/team/members`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ name, email, password: 'Password1', role: 'viewer' }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
    }
    const team = (await (await fetch(`${base}/api/team`, { headers: { Cookie: cookie } })).json()).team;
    const flow = (await (await fetch(`${base}/api/flows`, { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ name: 'Billing Demo', slug: 'billing-demo', targetUrl: `${base}/demo-app/` }) })).json()).flow;
    for (let i = 0; i < 2; i++) {
      const sessionRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ visitor: { email: `visitor${i}@example.com`, name: `Visitor ${i}` } }),
      });
      assert.equal(sessionRes.status, 201);
    }

    // Before Stripe links a customer: free plan seats at 3/3 → limit warning.
    const billing = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billing.limits.seats.used, 3);
    assert.equal(billing.limits.seats.limit, 3);
    assert.equal(billing.limits.seats.percent, 100);
    assert.equal(billing.limits.seats.status, 'over');
    assert.ok(billing.warnings.some((warning) => /Seat limit reached/.test(warning)));
    assert.equal(billing.estimate.plan, 'free');
    assert.equal(billing.estimate.estimatedPlanTotal, 0);
    assert.equal(billing.estimate.includedMinutes, 300);
    const noCustomerInvoices = await (await fetch(`${base}/api/billing/invoices`, { headers: { Cookie: cookie } })).json();
    assert.equal(noCustomerInvoices.ok, false);
    assert.equal(noCustomerInvoices.configured, true);
    assert.equal(noCustomerInvoices.customerConfigured, false);
    assert.equal(stripeCalls.length, 0);

    // Link a Stripe customer via the checkout webhook (also upgrades plan to pro).
    const webhook = await fetch(`${base}/api/billing/webhook`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { client_reference_id: team.id, customer: 'cus_usage', subscription: 'sub_usage', customer_details: { email: 'billing@example.com' } } },
      }),
    });
    assert.equal(webhook.status, 200);
    const linkedTeam = (await (await fetch(`${base}/api/team`, { headers: { Cookie: cookie } })).json()).team;
    assert.equal(linkedTeam.stripeCustomerId, 'cus_usage');
    assert.equal(linkedTeam.plan, 'pro');
    const billingLinked = await (await fetch(`${base}/api/billing`, { headers: { Cookie: cookie } })).json();
    assert.equal(billingLinked.limits.seats.used, 3);
    assert.equal(billingLinked.limits.seats.limit, 20);
    assert.equal(billingLinked.limits.seats.status, 'ok');
    assert.equal(billingLinked.estimate.plan, 'pro');
    assert.equal(billingLinked.estimate.estimatedPlanTotal, 99);
    assert.equal(billingLinked.estimate.includedMinutes, 3000);
    assert.equal(billingLinked.warnings.length, 0);

    // Invoices come from the mock Stripe API and are normalized.
    const invoicesRes = await fetch(`${base}/api/billing/invoices?limit=5`, { headers: { Cookie: cookie } });
    assert.equal(invoicesRes.status, 200, `${stderr}\n${await invoicesRes.clone().text().catch(() => '')}`);
    const invoices = await invoicesRes.json();
    assert.equal(invoices.ok, true);
    assert.equal(invoices.invoices.length, 2);
    assert.equal(invoices.invoices[0].id, 'in_001');
    assert.equal(invoices.invoices[0].number, 'INV-001');
    assert.equal(invoices.invoices[0].status, 'paid');
    assert.equal(invoices.invoices[0].amountDue, 2900);
    assert.equal(invoices.invoices[0].amountPaid, 2900);
    assert.equal(invoices.invoices[0].currency, 'USD');
    assert.equal(invoices.invoices[0].created, '2026-01-01T00:00:00.000Z');
    assert.equal(invoices.invoices[0].hostedInvoiceUrl, 'https://invoice.stripe.test/in_001');
    assert.equal(invoices.invoices[0].invoicePdf, 'https://invoice.stripe.test/in_001.pdf');
    assert.equal(invoices.invoices[1].currency, 'EUR');
    assert.equal(invoices.invoices[1].amountPaid, 0);
    assert.equal(stripeCalls.length, 1);
    assert.equal(stripeCalls[0].query.limit, '5');

    // Usage export JSON + CSV (dashboard) and API key route.
    const usageJsonRes = await fetch(`${base}/api/billing/usage/export?format=json`, { headers: { Cookie: cookie } });
    assert.equal(usageJsonRes.status, 200, await usageJsonRes.clone().text().catch(() => ''));
    const usageJson = await usageJsonRes.json();
    assert.equal(usageJson.team.id, team.id);
    assert.equal(usageJson.estimate.plan, 'pro');
    assert.equal(usageJson.usage.sessions, 2);
    assert.equal(usageJson.limits.seats.used, 3);
    assert.ok(Array.isArray(usageJson.byDemo));
    assert.equal(usageJson.byDemo[0].demo_id, flow.id);
    assert.equal(usageJson.byDemo[0].sessions, 2);
    assert.equal(usageJson.byDemo[0].emails, 2);
    assert.ok(usageJson.tokenSources && typeof usageJson.tokenSources === 'object');

    const usageCsvRes = await fetch(`${base}/api/billing/usage/export?format=csv`, { headers: { Cookie: cookie } });
    assert.equal(usageCsvRes.status, 200);
    assert.match(usageCsvRes.headers.get('content-type') || '', /text\/csv/);
    assert.match(usageCsvRes.headers.get('content-disposition') || '', /filename="remona-usage-/);
    const usageCsv = await usageCsvRes.text();
    const csvLines = usageCsv.split('\n');
    assert.equal(
      csvLines[0],
      'record,period_start,team_id,plan,demo_id,demo_name,sessions,minutes,emails,ready,completed,minutes_used,minutes_limit,seats_used,seat_limit,token_total,token_requests,estimated_plan_total_usd'
    );
    assert.match(usageCsv, /"summary"/);
    assert.match(usageCsv, /"demo","/);
    assert.match(usageCsv, /Billing Demo/);

    const key = (await (await fetch(`${base}/api/keys`, { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ name: 'usage key', scope: 'read' }) })).json()).key;
    const v1Export = await fetch(`${base}/api/v1/usage/export?format=json`, { headers: { Authorization: `Bearer ${key.key}` } });
    assert.equal(v1Export.status, 200, await v1Export.clone().text().catch(() => ''));
    const v1Data = await v1Export.json();
    assert.equal(v1Data.usage.sessions, 2);
    assert.equal(v1Data.team.id, team.id);

    // Viewer role cannot export usage or read invoices.
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ email: 'one@example.com', password: 'Password1' }),
    });
    assert.equal(login.status, 200);
    const viewerCookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}/api/billing/invoices`, { headers: { Cookie: viewerCookie } })).status, 403);
    assert.equal((await fetch(`${base}/api/billing/usage/export`, { headers: { Cookie: viewerCookie } })).status, 403);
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
