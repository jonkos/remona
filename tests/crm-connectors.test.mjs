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

test('CRM connectors: Salesforce, Intercom, Pipedrive and monday.com sync on lead capture', { timeout: 90000 }, async (t) => {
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
      if (url.pathname === '/services/data/v60.0/sobjects/Lead') {
        assert.equal(req.headers.authorization, 'Bearer sf-token');
        assert.equal(body.Email, 'ada@example.com');
        assert.equal(body.LastName, 'Lovelace');
        assert.equal(body.FirstName, 'Ada');
        assert.equal(body.Company, 'Northstar Labs');
        assert.match(String(body.Description || ''), /Demo: http/);
        return send(201, { id: '00Q000000000001', success: true });
      }
      if (url.pathname === '/intercom/contacts') {
        assert.equal(req.headers.authorization, 'Bearer ic-token');
        assert.equal(req.headers['intercom-version'], '2.10');
        assert.equal(body.role, 'lead');
        assert.equal(body.email, 'ada@example.com');
        assert.equal(body.name, 'Ada Lovelace');
        return send(200, { id: 'ic_1', type: 'contact' });
      }
      if (url.pathname === '/pipedrive/api/v1/persons') {
        assert.equal(req.headers['x-api-token'], 'pd-token');
        assert.equal(body.name, 'Ada Lovelace');
        assert.equal(body.email[0].value, 'ada@example.com');
        assert.equal(body.email[0].primary, true);
        return send(201, { data: { id: 101 } });
      }
      if (url.pathname === '/pipedrive/api/v1/deals') {
        assert.equal(req.headers['x-api-token'], 'pd-token');
        assert.equal(body.person_id, 101);
        assert.match(body.title, /Connector CRM demo/);
        return send(201, { data: { id: 202 } });
      }
      if (url.pathname === '/monday') {
        assert.equal(req.headers.authorization, 'm-token');
        assert.match(String(body.query || ''), /create_item/);
        assert.equal(body.variables.board, 'board-1');
        assert.match(body.variables.name, /Ada Lovelace <ada@example.com>/);
        const cols = JSON.parse(body.variables.cols || '{}');
        assert.equal(cols.email_col, 'ada@example.com');
        return send(200, { data: { create_item: { id: 'm_1' } } });
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-crm-connectors-'));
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
      SALESFORCE_ACCESS_TOKEN: 'sf-token',
      SALESFORCE_INSTANCE_URL: fixtureBase,
      SALESFORCE_API_VERSION: 'v60.0',
      INTERCOM_ACCESS_TOKEN: 'ic-token',
      INTERCOM_API_BASE: `${fixtureBase}/intercom`,
      PIPEDRIVE_API_TOKEN: 'pd-token',
      PIPEDRIVE_API_BASE: `${fixtureBase}/pipedrive`,
      MONDAY_API_TOKEN: 'm-token',
      MONDAY_BOARD_ID: 'board-1',
      MONDAY_API_URL: `${fixtureBase}/monday`,
      MONDAY_EMAIL_COLUMN_ID: 'email_col',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.crm.salesforce, true);
    assert.equal(health.crm.intercom, true);
    assert.equal(health.crm.pipedrive, true);
    assert.equal(health.crm.monday, true);
    assert.equal(health.crm.hubspot, false);
    assert.equal(health.crm.webhook, false);

    const createdRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Connector CRM demo', slug: 'connector-crm-demo', product: 'Acme Invoicing', targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(createdRes.status, 201, await createdRes.clone().text().catch(() => ''));
    const flow = (await createdRes.json()).flow;
    const sessionRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ visitor: { id: 'v-ada', email: 'ada@example.com', name: 'Ada Lovelace', company: 'Northstar Labs' }, source: { utm_source: 'newsletter' } }),
    });
    assert.equal(sessionRes.status, 201, await sessionRes.clone().text().catch(() => ''));
    const session = (await sessionRes.json()).session;

    const leadRes = await fetch(`${base}/api/sessions/${session.id}/lead`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'ada@example.com', name: 'Ada Lovelace', note: 'Wants the Pro plan' }),
    });
    assert.equal(leadRes.status, 200, `${stderr}\n${await leadRes.clone().text().catch(() => '')}`);
    const leadData = await leadRes.json();
    const byProvider = Object.fromEntries((leadData.crm || []).map((d) => [d.provider, d]));
    for (const provider of ['salesforce', 'intercom', 'pipedrive', 'monday']) {
      assert.ok(byProvider[provider], `${provider} delivery recorded`);
      assert.equal(byProvider[provider].ok, true, `${provider}: ${byProvider[provider].detail}`);
    }
    assert.match(byProvider.salesforce.detail, /lead 00Q000000000001/);
    assert.match(byProvider.intercom.detail, /contact ic_1/);
    assert.match(byProvider.pipedrive.detail, /person 101; deal 202/);
    assert.match(byProvider.monday.detail, /item m_1 on board board-1/);

    const paths = calls.map((c) => c.path);
    for (const expected of [
      '/services/data/v60.0/sobjects/Lead',
      '/intercom/contacts',
      '/pipedrive/api/v1/persons',
      '/pipedrive/api/v1/deals',
      '/monday',
    ]) {
      assert.ok(paths.includes(expected), `called ${expected}`);
    }

    const saved = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).session;
    assert.equal(saved.crm.length, 4);
    assert.deepEqual(saved.crm.map((d) => d.provider).sort(), ['intercom', 'monday', 'pipedrive', 'salesforce']);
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
