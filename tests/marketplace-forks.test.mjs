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

test('Marketplace templates, install counters and private forks with lineage', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-marketplace-'));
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const makeFlow = async (body) => {
      const res = await fetch(`${base}/api/flows`, { method: 'POST', headers, body: JSON.stringify(body) });
      assert.equal(res.status, 201, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return (await res.json()).flow;
    };
    const sales = await makeFlow({
      name: 'Sales Outreach Demo',
      slug: 'sales-outreach-demo',
      product: 'Acme CRM',
      goal: 'Book a sales call',
      opening: 'Hi, let me show you how Acme CRM works.',
      targetUrl: `${base}/demo-app/`,
      listed: true,
      branches: [{ id: 'outbound', label: 'Outbound pipeline', task: 'Create an outbound sequence' }],
      marketplace: {
        category: 'Sales',
        tags: ['crm', 'outbound'],
        description: 'A complete outbound sales walkthrough with a private fork-ready script.',
        author: 'Acme RevOps',
        featured: true,
      },
    });
    assert.equal(sales.marketplace.category, 'Sales');
    assert.equal(sales.marketplace.featured, true);
    assert.equal(sales.marketplace.installs, 0);
    const support = await makeFlow({
      name: 'Support Triage Demo',
      slug: 'support-triage-demo',
      product: 'Acme Helpdesk',
      goal: 'Resolve a ticket',
      targetUrl: `${base}/demo-app/`,
      listed: true,
      marketplace: { category: 'Support', tags: ['helpdesk'], description: 'Triage a customer ticket.' },
    });
    const privateDraft = await makeFlow({
      name: 'Private Internal Demo',
      slug: 'private-internal-demo',
      product: 'Acme Internal',
      targetUrl: `${base}/demo-app/`,
      listed: false,
      marketplace: { category: 'Internal', tags: ['secret'], description: 'Must not appear in marketplace.' },
    });

    const catalogRes = await fetch(`${base}/api/marketplace/templates`);
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.equal(catalog.total, 2);
    assert.deepEqual(catalog.templates.map((tpl) => tpl.id).sort(), [sales.id, support.id].sort());
    assert.ok(catalog.categories.some((cat) => cat.name === 'Sales' && cat.count === 1));
    assert.ok(catalog.categories.some((cat) => cat.name === 'Support' && cat.count === 1));
    assert.ok(catalog.tags.some((tag) => tag.name === 'crm' && tag.count === 1));
    assert.equal(catalog.templates.find((tpl) => tpl.id === sales.id).marketplace.featured, true);
    assert.equal(catalog.templates.find((tpl) => tpl.id === support.id).marketplace.author, undefined);

    const bySearch = await (await fetch(`${base}/api/marketplace/templates?q=helpdesk`)).json();
    assert.deepEqual(bySearch.templates.map((tpl) => tpl.id), [support.id]);
    const byCategory = await (await fetch(`${base}/api/marketplace/templates?category=Sales`)).json();
    assert.deepEqual(byCategory.templates.map((tpl) => tpl.id), [sales.id]);
    const byTag = await (await fetch(`${base}/api/marketplace/templates?tag=outbound`)).json();
    assert.deepEqual(byTag.templates.map((tpl) => tpl.id), [sales.id]);
    const byName = await (await fetch(`${base}/api/marketplace/templates?sort=name`)).json();
    assert.deepEqual(byName.templates.map((tpl) => tpl.name), ['Sales Outreach Demo', 'Support Triage Demo']);
    const paged = await (await fetch(`${base}/api/marketplace/templates?limit=1&offset=1`)).json();
    assert.equal(paged.total, 2);
    assert.equal(paged.templates.length, 1);

    const gallery = await (await fetch(`${base}/api/gallery`)).json();
    assert.equal(gallery.demos.length, 2);
    assert.ok(gallery.demos.every((demo) => demo.id !== privateDraft.id));
    assert.equal(gallery.demos.find((demo) => demo.id === sales.id).marketplace.category, 'Sales');

    // Install a template as a private fork.
    const installRes = await fetch(`${base}/api/marketplace/templates/${sales.slug}/fork`, { method: 'POST', headers, body: '{}' });
    assert.equal(installRes.status, 201, `${stderr}\n${await installRes.clone().text().catch(() => '')}`);
    const installed = await installRes.json();
    const fork = installed.flow;
    assert.equal(installed.template.marketplace.installs, 1);
    assert.equal(fork.status, 'paused');
    assert.equal(fork.listed, false);
    assert.equal(fork.privateFork, true);
    assert.equal(fork.marketplace, undefined);
    assert.equal(fork.forkedFrom.demoId, sales.id);
    assert.equal(fork.forkedFrom.name, sales.name);
    assert.equal(fork.forkedFrom.slug, sales.slug);
    assert.ok(fork.forkedFrom.at);
    assert.equal(fork.branches.length, 1);
    assert.equal(fork.branches[0].id, 'outbound');

    // Source install count incremented; private fork is not a public template.
    const afterInstall = await (await fetch(`${base}/api/marketplace/templates`)).json();
    assert.equal(afterInstall.templates.find((tpl) => tpl.id === sales.id).marketplace.installs, 1);
    assert.ok(!afterInstall.templates.some((tpl) => tpl.id === fork.id));
    const galleryAfter = await (await fetch(`${base}/api/gallery`)).json();
    assert.ok(!galleryAfter.demos.some((demo) => demo.id === fork.id));

    // Lineage endpoints.
    const sourceForks = await (await fetch(`${base}/api/flows/${sales.id}/forks`)).json();
    assert.equal(sourceForks.source.id, sales.id);
    assert.equal(sourceForks.forkedFrom, null);
    assert.ok(sourceForks.forks.some((item) => item.id === fork.id));
    const forkLineage = await (await fetch(`${base}/api/flows/${fork.id}/forks`)).json();
    assert.equal(forkLineage.forkedFrom.demoId, sales.id);
    assert.equal(forkLineage.forks.length, 0);

    // from-template alias increments installs and keeps private fork semantics.
    const fromTemplateRes = await fetch(`${base}/api/flows/from-template/${sales.slug}`, { method: 'POST', headers, body: '{}' });
    assert.equal(fromTemplateRes.status, 201, await fromTemplateRes.clone().text().catch(() => ''));
    const forkTwo = (await fromTemplateRes.json()).flow;
    assert.equal(forkTwo.privateFork, true);
    assert.equal(forkTwo.forkedFrom.demoId, sales.id);
    const afterSecond = await (await fetch(`${base}/api/marketplace/templates`)).json();
    assert.equal(afterSecond.templates.find((tpl) => tpl.id === sales.id).marketplace.installs, 2);
    // Popular sort puts the most installed template first.
    assert.equal(afterSecond.templates[0].id, sales.id);

    // A private fork stays private until explicitly listed and activated.
    assert.ok(!afterSecond.templates.some((tpl) => tpl.id === fork.id));
    const publish = await fetch(`${base}/api/flows/${fork.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        listed: true,
        status: 'active',
        marketplace: { category: 'Ops', tags: ['fork'], description: 'Published fork template.' },
      }),
    });
    assert.equal(publish.status, 200, `${stderr}\n${await publish.clone().text().catch(() => '')}`);
    const published = (await publish.json()).flow;
    assert.equal(published.listed, true);
    assert.equal(published.status, 'active');
    assert.equal(published.privateFork, false);
    assert.equal(published.marketplace.category, 'Ops');
    assert.equal(published.marketplace.installs, 0);
    assert.equal(published.forkedFrom.demoId, sales.id);
    const withFork = await (await fetch(`${base}/api/marketplace/templates?category=Ops`)).json();
    assert.deepEqual(withFork.templates.map((tpl) => tpl.id), [fork.id]);

    const invalidMarketplace = await fetch(`${base}/api/flows/${sales.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ marketplace: { tags: 'not-an-array' } }),
    });
    assert.equal(invalidMarketplace.status, 400);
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
