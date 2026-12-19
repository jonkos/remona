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

test('Knowledge connectors: GitHub, Notion, Zendesk, Confluence and GitBook', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const seen = [];
  let fixtureBase = '';
  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    seen.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization || '', notion: req.headers['notion-version'] || '' });

    // GitHub contents API
    if (url.pathname === '/github/repos/acme/docs/contents/docs') {
      assert.equal(req.headers.authorization, 'Bearer ghp_test');
      return json(res, 200, [
        { type: 'file', name: 'getting-started.md', path: 'docs/getting-started.md', size: 120, download_url: `${fixtureBase}/raw/getting-started.md` },
        { type: 'dir', name: 'guides', path: 'docs/guides' },
        { type: 'file', name: 'logo.png', path: 'docs/logo.png', size: 20, download_url: `${fixtureBase}/raw/logo.png` },
      ]);
    }
    if (url.pathname === '/github/repos/acme/docs/contents/docs/guides') {
      return json(res, 200, [{ type: 'file', name: 'billing.md', path: 'docs/guides/billing.md', size: 80, download_url: `${fixtureBase}/raw/billing.md` }]);
    }
    if (url.pathname === '/raw/getting-started.md') {
      res.writeHead(200, { 'Content-Type': 'text/markdown' });
      return res.end('# Getting started\n\nCreate your first workspace in two minutes.');
    }
    if (url.pathname === '/raw/billing.md') {
      res.writeHead(200, { 'Content-Type': 'text/markdown' });
      return res.end('# Billing\n\nInvoices are sent on the first of the month.');
    }

    // Notion blocks
    if (url.pathname === '/notion/v1/blocks/page1/children') {
      assert.equal(req.headers.authorization, 'Bearer notion-secret');
      assert.match(String(req.headers['notion-version'] || ''), /^2022-06-28$/);
      return json(res, 200, {
        results: [
          { id: 'b1', type: 'heading_2', has_children: false, heading_2: { rich_text: [{ plain_text: 'Notion heading' }] } },
          { id: 'b2', type: 'paragraph', has_children: false, paragraph: { rich_text: [{ plain_text: 'Notion paragraph content' }] } },
        ],
        has_more: false,
      });
    }

    // Zendesk Help Center
    if (url.pathname === '/zendesk/api/v2/help_center/articles.json') {
      assert.match(String(req.headers.authorization || ''), /^Basic /);
      return json(res, 200, { articles: [{ title: 'Reset a password', body: '<p>Open <b>Settings</b> and choose reset.</p>' }] });
    }

    // Confluence content
    if (url.pathname === '/confluence/rest/api/content') {
      assert.match(String(req.headers.authorization || ''), /^Basic /);
      return json(res, 200, { results: [{ title: 'Confluence home', body: { view: { value: '<p>Confluence page body</p>' } } }] });
    }

    // GitBook sitemap + pages
    if (url.pathname === '/gitbook/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      return res.end(
        `<urlset><url><loc>${fixtureBase}/gitbook/page-1</loc></url><url><loc>${fixtureBase}/gitbook/page-2</loc></url></urlset>`
      );
    }
    if (url.pathname === '/gitbook/page-1' || url.pathname === '/gitbook/page-2') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<html><body><h1>${url.pathname}</h1><p>GitBook content for ${url.pathname}</p></body></html>`);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-connectors-'));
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
      GITHUB_API_BASE: `${fixtureBase}/github`,
      NOTION_API_BASE: `${fixtureBase}/notion`,
      REMONA_API_KEY: 'test-connector-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const createdRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Connector demo', slug: 'connector-demo', targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(createdRes.status, 201, await createdRes.clone().text().catch(() => ''));
    const flow = (await createdRes.json()).flow;

    const sync = async (body, expectedStatus = 200) => {
      const res = await fetch(`${base}/api/flows/${flow.id}/knowledge/connectors`, { method: 'POST', headers, body: JSON.stringify(body) });
      assert.equal(res.status, expectedStatus, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return res.json();
    };

    const gh = await sync({ provider: 'github', owner: 'acme', repo: 'docs', path: 'docs', ref: 'main', token: 'ghp_test', maxPages: 5 });
    assert.equal(gh.connector.provider, 'github');
    assert.equal(gh.connector.pages, 2);
    assert.match(gh.connector.text, /Getting started/);
    assert.match(gh.connector.text, /Invoices are sent on the first/);
    assert.ok(!gh.connector.text.includes('logo.png'), 'non-document files are skipped');
    assert.equal(gh.sync.provider, 'github');
    assert.match(gh.knowledge, /Create your first workspace/);
    assert.ok(gh.knowledge_length > 100);

    const notion = await sync({ provider: 'notion', pageIds: 'page1', token: 'notion-secret', maxPages: 3 });
    assert.equal(notion.connector.provider, 'notion');
    assert.equal(notion.connector.pages, 1);
    assert.match(notion.connector.text, /Notion heading/);
    assert.match(notion.connector.text, /Notion paragraph content/);

    const zendesk = await sync({ provider: 'zendesk', baseUrl: `${fixtureBase}/zendesk`, email: 'agent@acme.test', token: 'zd-token', maxPages: 4 });
    assert.match(zendesk.connector.text, /Reset a password/);
    assert.match(zendesk.connector.text, /Open Settings and choose reset/);
    assert.match(zendesk.knowledge, /Reset a password/);
    assert.ok(seen.some((s) => s.path === '/zendesk/api/v2/help_center/articles.json' && s.auth.startsWith('Basic ')));

    const confluence = await sync({ provider: 'confluence', baseUrl: `${fixtureBase}/confluence`, spaceKey: 'PROD', email: 'docs@acme.test', token: 'cf-token', maxPages: 4 });
    assert.match(confluence.connector.text, /Confluence home/);
    assert.match(confluence.connector.text, /Confluence page body/);
    assert.ok(seen.some((s) => s.path === '/confluence/rest/api/content' && s.query.spaceKey === 'PROD' && s.auth.startsWith('Basic ')));

    // Replace mode imports GitBook only and leaves the sync log intact.
    const gitbook = await sync({ provider: 'gitbook', baseUrl: `${fixtureBase}/gitbook`, maxPages: 5, replace: true });
    assert.equal(gitbook.connector.provider, 'gitbook');
    assert.equal(gitbook.connector.pages, 2);
    assert.match(gitbook.connector.text, /GitBook content for \/gitbook\/page-1/);
    assert.match(gitbook.connector.text, /GitBook content for \/gitbook\/page-2/);
    assert.match(gitbook.knowledge, /GitBook content/);
    assert.ok(!gitbook.knowledge.includes('Create your first workspace'), 'replace cleared previous knowledge');

    const saved = await (await fetch(`${base}/api/flows/${flow.id}`)).json();
    assert.equal(saved.flow.knowledgeSyncs.length, 5);
    assert.equal(saved.flow.knowledgeSyncs[0].provider, 'github');
    assert.equal(saved.flow.knowledgeSyncs[4].provider, 'gitbook');
    assert.equal(saved.flow.knowledgeSyncs[4].pages, 2);
    assert.ok(!JSON.stringify(saved.flow.knowledgeSyncs).includes('ghp_test'), 'credentials are not stored in sync history');
    assert.ok(!JSON.stringify(saved.flow.knowledgeSyncs).includes('notion-secret'), 'credentials are not stored in sync history');

    // Validation and API v1/MCP surfaces.
    await sync({ provider: 'not-a-provider' }, 400);
    const missing = await sync({ provider: 'github' }, 400);
    assert.match(missing.error, /owner and repo/);

    const v1 = await fetch(`${base}/api/v1/demos/connector-demo/knowledge/connectors`, {
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer test-connector-key' },
      body: JSON.stringify({ provider: 'github', owner: 'acme', repo: 'docs', path: 'docs', token: 'ghp_test', maxPages: 5 }),
    });
    assert.equal(v1.status, 200, await v1.clone().text().catch(() => ''));
    const v1Data = await v1.json();
    assert.equal(v1Data.demo.slug, 'connector-demo');
    assert.ok(v1Data.demo.knowledge_syncs.some((s) => s.provider === 'github'));

    const mcpList = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer test-connector-key', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const tools = (await mcpList.json()).result.tools.map((x) => x.name);
    assert.ok(tools.includes('sync_knowledge_connector'));

    const mcpCall = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer test-connector-key', Accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'sync_knowledge_connector', arguments: { demo: 'connector-demo', provider: 'gitbook', baseUrl: `${fixtureBase}/gitbook`, maxPages: 2 } },
      }),
    });
    const mcpData = await mcpCall.json();
    assert.equal(mcpData.result.isError, false, JSON.stringify(mcpData));
    const mcpPayload = JSON.parse(mcpData.result.content[0].text);
    assert.equal(mcpPayload.connector.provider, 'gitbook');
    assert.equal(mcpPayload.connector.pages, 2);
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
