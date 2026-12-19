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

test('Lead routing, alerts, CRM context refresh and two-way deal stage sync', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const calls = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      calls.push({ method: req.method, path: url.pathname, headers: req.headers, body });
      const send = (status, payload) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (url.pathname === '/slack') return send(200, { ok: true });
      if (url.pathname === '/alert') return send(200, { ok: true });
      if (url.pathname === '/crm/v3/objects/contacts/search') {
        return send(200, {
          results: [
            {
              id: 'hs-contact-1',
              updatedAt: '2026-01-02T03:04:05.000Z',
              properties: {
                email: 'ada@example.com',
                firstname: 'Ada',
                lastname: 'Lovelace',
                company: 'Northstar Labs',
                lifecyclestage: 'salesqualifiedlead',
                hubspot_owner_id: 'owner-42',
              },
            },
          ],
        });
      }
      if (url.pathname === '/crm/v3/objects/deals/search') {
        return send(200, {
          results: [
            {
              id: 'hs-deal-1',
              properties: {
                dealname: 'CRM sync demo — Ada Lovelace',
                dealstage: 'qualifiedtobuy',
                amount: '12000',
                deal_currency_code: 'USD',
                hubspot_owner_id: 'owner-42',
              },
            },
          ],
        });
      }
      if (url.pathname === '/crm/v3/objects/contacts') return send(201, { id: 'hs-contact-1' });
      if (url.pathname === '/crm/v3/objects/contacts/hs-contact-1') return send(200, { id: 'hs-contact-1' });
      if (url.pathname === '/crm/v3/objects/notes') return send(201, { id: 'hs-note-1' });
      if (url.pathname === '/crm/v3/objects/tasks') return send(201, { id: 'hs-task-1' });
      if (url.pathname === '/crm/v3/objects/deals') return send(201, { id: 'hs-deal-1' });
      if (url.pathname.startsWith('/crm/v3/objects/deals/hs-deal-1')) return send(200, { id: 'hs-deal-1' });
      if (url.pathname.startsWith('/crm/v4/objects/')) return send(200, { ok: true });
      return send(404, { error: 'not found' });
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-lead-routing-'));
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
      HUBSPOT_ACCESS_TOKEN: 'hs-token',
      HUBSPOT_API_BASE: fixtureBase,
      SLACK_WEBHOOK_URL: `${fixtureBase}/slack`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'CRM sync demo',
        slug: 'crm-sync-demo',
        product: 'Acme Invoicing',
        targetUrl: `${fixtureBase}/product`,
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const routing = {
      defaultAssignee: 'Fallback sales',
      rules: [
        {
          name: 'Pro newsletter',
          when: { demoId: 'crm-sync-demo', source: 'newsletter', minScore: 20, emailDomain: 'example.com', plan: 'pro' },
          assignee: 'Enterprise AE',
          email: 'ae@example.com',
          slack: true,
          note: 'Route to enterprise team within 5 minutes.',
        },
      ],
      alerts: { hotScore: 20, slack: true, webhookUrl: `${fixtureBase}/alert` },
    };
    const teamPatch = await fetch(`${base}/api/team`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ leadRouting: routing }),
    });
    assert.equal(teamPatch.status, 200, `${stderr}\n${await teamPatch.clone().text().catch(() => '')}`);
    const teamData = await teamPatch.json();
    assert.equal(teamData.team.leadRouting.rules[0].assignee, 'Enterprise AE');
    assert.equal(teamData.team.leadRouting.alerts.hotScore, 20);

    const sessionRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        visitor: { id: 'v-ada', email: 'ada@example.com', name: 'Ada Lovelace', company: 'Northstar Labs' },
        source: { utm_source: 'newsletter', plan: 'pro' },
        personalization: { plan: 'pro' },
      }),
    });
    assert.equal(sessionRes.status, 201);
    const session = (await sessionRes.json()).session;

    const leadRes = await fetch(`${base}/api/sessions/${session.id}/lead`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'ada@example.com', name: 'Ada Lovelace', note: 'Wants Pro' }),
    });
    assert.equal(leadRes.status, 200, `${stderr}\n${await leadRes.clone().text().catch(() => '')}`);
    const lead = await leadRes.json();
    assert.equal(lead.routing.ruleName, 'Pro newsletter');
    assert.equal(lead.routing.assignee, 'Enterprise AE');
    assert.equal(lead.routing.email, 'ae@example.com');
    assert.equal(lead.routing.score, 25);
    assert.ok(lead.routing.matches.includes('source=newsletter'));
    assert.ok(lead.routing.matches.includes('email=@example.com'));
    assert.ok(lead.alerts.some((a) => a.provider === 'slack' && a.ok && a.kind === 'hot_lead'));
    assert.ok(lead.alerts.some((a) => a.provider === 'webhook' && a.ok));

    const hotspot = lead.crm.find((d) => d.provider === 'hubspot');
    assert.equal(hotspot.externalId, 'hs-contact-1');
    assert.equal(hotspot.externalDealId, 'hs-deal-1');

    const routedSlack = calls.filter((c) => c.path === '/slack').map((c) => JSON.stringify(c.body));
    assert.ok(
      routedSlack.some((text) => text.includes('Hot demo lead') && text.includes('Enterprise AE')),
      'Slack alert includes routed owner and hot-lead heading'
    );
    const alertCall = calls.find((c) => c.path === '/alert');
    assert.ok(alertCall, 'routing alert webhook called');
    assert.equal(alertCall.body.event, 'lead.routed');
    assert.equal(alertCall.body.routing.assignee, 'Enterprise AE');
    assert.equal(alertCall.body.lead.email, 'ada@example.com');

    // Pull the contact + deal context back from the CRM.
    const refreshRes = await fetch(`${base}/api/sessions/${session.id}/crm/refresh`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(refreshRes.status, 200);
    const refreshed = await refreshRes.json();
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.context.provider, 'hubspot');
    assert.equal(refreshed.context.externalId, 'hs-contact-1');
    assert.equal(refreshed.context.externalDealId, 'hs-deal-1');
    assert.equal(refreshed.context.owner, 'owner-42');
    assert.equal(refreshed.context.lifecycleStage, 'salesqualifiedlead');
    assert.equal(refreshed.context.dealStage, 'qualifiedtobuy');
    assert.equal(refreshed.context.dealAmount, 12000);
    assert.equal(refreshed.context.dealCurrency, 'USD');
    assert.equal(refreshed.session.crmContext.externalDealId, 'hs-deal-1');
    const pullDelivery = refreshed.session.crm.find((d) => String(d.detail || '').startsWith('pull:'));
    assert.ok(pullDelivery, 'pull delivery logged on the session');
    assert.equal(pullDelivery.ok, true);

    // A new deal linked to the session pushes to HubSpot.
    const dealRes = await fetch(`${base}/api/deals`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: session.id,
        email: 'ada@example.com',
        name: 'Ada Lovelace',
        company: 'Northstar Labs',
        amount: 12000,
        currency: 'USD',
        stage: 'open',
      }),
    });
    assert.equal(dealRes.status, 201, `${stderr}\n${await dealRes.clone().text().catch(() => '')}`);
    const dealData = await dealRes.json();
    assert.equal(dealData.crm.provider, 'hubspot');
    assert.equal(dealData.crm.ok, true);
    assert.equal(dealData.crm.externalDealId, 'hs-deal-1');

    // Changing the deal stage/amount updates the CRM deal and local context.
    const dealPatch = await fetch(`${base}/api/deals/${dealData.deal.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ stage: 'won', amount: 15000 }),
    });
    assert.equal(dealPatch.status, 200);
    const patched = await dealPatch.json();
    assert.equal(patched.deal.stage, 'won');
    assert.equal(patched.crm.ok, true);

    const dealPushes = calls.filter((c) => c.method === 'PATCH' && c.path === '/crm/v3/objects/deals/hs-deal-1');
    assert.equal(dealPushes.length, 2);
    assert.equal(dealPushes[0].body.properties.dealstage, 'appointmentscheduled');
    assert.equal(dealPushes[1].body.properties.dealstage, 'closedwon');
    assert.equal(dealPushes[1].body.properties.amount, '15000');

    const savedRes = await fetch(`${base}/api/sessions/${session.id}`);
    const saved = (await savedRes.json()).session;
    assert.equal(saved.routing.assignee, 'Enterprise AE');
    assert.equal(saved.alerts.length, 2);
    assert.equal(saved.crmContext.dealStage, 'won');
    assert.equal(saved.crmContext.dealAmount, 15000);

    // Clearing routing restores a clean workspace config.
    const clearedRes = await fetch(`${base}/api/team`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ leadRouting: null }),
    });
    const cleared = await clearedRes.json();
    assert.equal(cleared.team.leadRouting, undefined);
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
