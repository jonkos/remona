import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('First-party site pageviews and claim UTM attribution reach Insights', { timeout: 60000 }, async (t) => {
  const distServer = path.join(root, 'dist', 'server.js');
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-attribution-'));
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
      RATE_LIMIT_ENABLED: 'off',
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      REMONA_AUTH: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  try {
    await waitHealth(base);

    const pageview = await fetch(`${base}/api/site/pageview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (test)' },
      body: JSON.stringify({
        path: '/claim',
        referrer: 'https://x.com/someone/status/1?s=20&secret=query',
        source: {
          utm_source: 'x',
          utm_medium: 'social',
          utm_campaign: 'launch',
          utm_content: 'thread',
          utm_term: 'ai demo',
          bad_key: 'ignored?',
        },
      }),
    });
    assert.equal(pageview.status, 200);
    const pageviewData = await pageview.json();
    assert.equal(pageviewData.recorded, true);

    const bot = await fetch(`${base}/api/site/pageview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Slackbot-LinkExpanding 1.0' },
      body: JSON.stringify({ path: '/bot', source: { utm_source: 'bot' } }),
    });
    assert.equal((await bot.json()).ignored, true);

    const claimRes = await fetch(`${base}/api/change-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'demo',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        message: 'I want a demo for our invoicing flow.',
        source: { utm_source: 'x', utm_medium: 'social', utm_campaign: 'launch', utm_content: 'thread' },
        page: '/claim',
        referrer: 'https://getremona.com/?utm_source=x&utm_medium=social&utm_campaign=launch',
      }),
    });
    assert.equal(claimRes.status, 201);
    const claim = await claimRes.json();
    assert.equal(claim.request.source.utm_content, 'thread');
    assert.equal(claim.request.page, '/claim');
    assert.equal(claim.request.referrer, 'https://getremona.com/');

    const sessionRes = await fetch(`${base}/api/d/acme-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: { utm_source: 'x', utm_medium: 'social', utm_campaign: 'launch', utm_content: 'thread' },
        page: 'https://getremona.com/',
      }),
    });
    assert.equal(sessionRes.status, 201);

    const insightsRes = await fetch(`${base}/api/dashboard/insights?days=7`);
    assert.equal(insightsRes.status, 200);
    const insights = await insightsRes.json();

    assert.equal(insights.site.pageviews, 1);
    assert.ok(insights.site.by_source.some((row) => row.source === 'x' && row.views === 1));
    assert.ok(insights.site.by_page.some((row) => row.page === '/claim' && row.views === 1));
    assert.ok(
      insights.site.by_utm.some(
        (row) => row.source === 'x' && row.campaign === 'launch' && row.content === 'thread' && row.views === 1
      )
    );

    assert.equal(insights.claims.total, 1);
    assert.equal(insights.claims.by_source[0].source, 'x');
    assert.equal(insights.claims.by_source[0].claims, 1);
    assert.equal(insights.claims.by_utm[0].content, 'thread');

    assert.ok(
      insights.by_utm.some(
        (row) => row.source === 'x' && row.campaign === 'launch' && row.content === 'thread' && row.sessions === 1
      )
    );

    const requests = await (await fetch(`${base}/api/change-requests`)).json();
    assert.equal(requests.requests[0].source.utm_content, 'thread');
    assert.equal(requests.requests[0].referrer, 'https://getremona.com/');
  } catch (err) {
    console.error(logs);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
  }
});
