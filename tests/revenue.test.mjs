import test from 'node:test';
import assert from 'node:assert/strict';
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

test('Revenue attribution: deals from a session inherit demo/source/page and roll up pipeline and won revenue', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-revenue-'));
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
      REMONA_API_KEY: 'test-revenue-key',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer test-revenue-key' };
  try {
    await waitHealth(base);
    const sessRes = await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitor: { id: 'u-rev', email: 'buyer@acme.com', name: 'Buyer', company: 'Acme Inc.' },
        source: { utm_source: 'newsletter', utm_campaign: 'launch' },
        page: '/pricing',
      }),
    });
    assert.equal(sessRes.status, 201, stderr);
    const session = (await sessRes.json()).session;

    const dealRes = await fetch(`${base}/api/v1/deals`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId: session.id, amount: 1200, currency: 'USD', stage: 'open', note: 'Annual plan' }),
    });
    assert.equal(dealRes.status, 201, await dealRes.clone().text().catch(() => ''));
    const deal = (await dealRes.json()).deal;
    assert.equal(deal.amount, 1200);
    assert.equal(deal.email, 'buyer@acme.com');
    assert.equal(deal.company, 'Acme Inc.');
    assert.equal(deal.source, 'newsletter');
    assert.equal(deal.page, '/pricing');
    assert.equal(deal.demoId, 'acme-demo');

    const wonRes = await fetch(`${base}/api/v1/deals`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ demoId: 'acme-demo', email: 'other@example.com', amount: 5000, currency: 'USD', stage: 'won' }),
    });
    assert.equal(wonRes.status, 201);
    const wonDeal = (await wonRes.json()).deal;

    const patchRes = await fetch(`${base}/api/v1/deals/${deal.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ stage: 'won', amount: 1500 }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).deal.stage, 'won');

    const attr = await (await fetch(`${base}/api/v1/attribution?days=30`, { headers })).json();
    assert.equal(attr.totals.dealCount, 2);
    assert.equal(attr.totals.won, 6500);
    assert.equal(attr.totals.open, 0);
    assert.equal(attr.totals.winRate, 100);
    assert.ok(attr.by_demo.some((r) => r.key === 'acme-demo' && r.won_amount === 6500));
    assert.ok(attr.by_source.some((r) => r.key === 'newsletter' && r.deals === 1 && r.won_amount === 1500));
    assert.ok(attr.by_page.some((r) => r.key === '/pricing' && r.won_amount === 1500));

    // Dashboard endpoints (no auth on local self-hosted by default) expose the same records.
    const dashDeals = await (await fetch(`${base}/api/deals`)).json();
    assert.equal(dashDeals.deals.length, 2);
    const dashAttr = await (await fetch(`${base}/api/attribution?days=30`)).json();
    assert.equal(dashAttr.totals.won, 6500);

    // MCP exposes deal tools too.
    const mcp = await (await fetch(`${base}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_attribution', arguments: { days: 30 } } }),
    })).json();
    assert.match(mcp.result.content[0].text, /"won": 6500/);

    const delRes = await fetch(`${base}/api/v1/deals/${wonDeal.id}`, { method: 'DELETE', headers: { Authorization: headers.Authorization } });
    assert.equal(delRes.status, 200);
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
