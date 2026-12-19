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
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

test('Public gallery and demo fork', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-gallery-'));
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
      REMONA_API_KEY: 'test-gallery-key',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const create = async (body) => {
      const res = await fetch(`${base}/api/flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 201, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return (await res.json()).flow;
    };
    const pub = await create({
      name: 'Public onboarding demo',
      slug: 'public-onboarding',
      product: 'Acme Invoicing',
      goal: 'Show how a new team sends its first invoice.',
      targetUrl: `${base}/demo-app/`,
      listed: true,
      screens: [
        {
          id: 's1',
          title: 'Invoices',
          url: `${base}/demo-app/`,
          image: '/images/public.png',
          hotspots: [],
        },
      ],
    });
    const hidden = await create({
      name: 'Private sales demo',
      slug: 'private-sales',
      targetUrl: `${base}/demo-app/`,
      listed: false,
    });
    assert.equal(pub.listed, true);
    assert.equal(hidden.listed, false);

    // Public gallery shows active listed demos only.
    const galleryRes = await fetch(`${base}/api/gallery`);
    assert.equal(galleryRes.status, 200);
    const gallery = await galleryRes.json();
    const listed = gallery.demos.find((d) => d.slug === 'public-onboarding');
    assert.ok(listed, 'listed demo is in the gallery');
    assert.equal(listed.name, 'Public onboarding demo');
    assert.equal(listed.screens, 1);
    assert.equal(listed.preview_image, '/images/public.png');
    assert.equal(listed.url, `${base}/d/public-onboarding`);
    assert.ok(listed.token, 'gallery item carries its run token');
    assert.ok(listed.id, 'gallery item carries its id for template use');
    assert.equal(gallery.demos.some((d) => d.slug === 'private-sales'), false);

    // Any public gallery demo can be used as a template from another workspace.
    const tplRes = await fetch(`${base}/api/flows/from-template/public-onboarding`, { method: 'POST' });
    assert.equal(tplRes.status, 201, await tplRes.clone().text().catch(() => ''));
    const tplFork = (await tplRes.json()).flow;
    assert.notEqual(tplFork.id, pub.id);
    assert.equal(tplFork.status, 'paused');
    assert.equal(tplFork.listed, false);
    assert.ok(tplFork.slug.startsWith('public-onboarding-fork'));
    assert.equal(tplFork.screens.length, 1);
    assert.equal((await fetch(`${base}/api/flows/from-template/private-sales`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${base}/api/flows/from-template/does-not-exist`, { method: 'POST' })).status, 404);

    // Pausing removes it from the public gallery; reactivating brings it back.
    let patch = await fetch(`${base}/api/flows/${pub.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    });
    assert.equal(patch.status, 200);
    assert.equal((await (await fetch(`${base}/api/gallery`)).json()).demos.some((d) => d.slug === 'public-onboarding'), false);
    patch = await fetch(`${base}/api/flows/${pub.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(patch.status, 200);
    assert.ok((await (await fetch(`${base}/api/gallery`)).json()).demos.some((d) => d.slug === 'public-onboarding'));

    // Fork from the dashboard creates a paused, unlisted copy with a unique slug.
    const forkRes = await fetch(`${base}/api/flows/${pub.id}/fork`, { method: 'POST' });
    assert.equal(forkRes.status, 201, await forkRes.clone().text().catch(() => ''));
    const fork = (await forkRes.json()).flow;
    assert.notEqual(fork.id, pub.id);
    assert.equal(fork.name, 'Public onboarding demo (fork)');
    assert.equal(fork.status, 'paused');
    assert.equal(fork.listed, false);
    assert.equal(fork.steps.length, pub.steps.length);
    assert.equal(fork.screens.length, 1, 'screens are copied');
    assert.notEqual(fork.slug, pub.slug);
    assert.ok(fork.slug.startsWith('public-onboarding-fork'));
    assert.equal(fork.knowledge, pub.knowledge);
    assert.equal(fork.targetUrl, pub.targetUrl);

    // Editing the fork does not change the source demo.
    await fetch(`${base}/api/flows/${fork.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ opening: 'Changed fork opening.' }),
    });
    const source = (await (await fetch(`${base}/api/flows/${pub.id}`)).json()).flow;
    assert.notEqual(source.opening, 'Changed fork opening.');

    // API v1 exposes the same fork, and MCP has a fork_demo tool.
    const v1Headers = { Authorization: 'Bearer test-gallery-key', 'Content-Type': 'application/json' };
    const v1Fork = await fetch(`${base}/api/v1/demos/public-onboarding/fork`, { method: 'POST', headers: v1Headers, body: '{}' });
    assert.equal(v1Fork.status, 201, await v1Fork.clone().text().catch(() => ''));
    assert.equal((await v1Fork.json()).demo.listed, false);

    const mcpRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { ...v1Headers, Accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'fork_demo', arguments: { demo: 'public-onboarding-fork' } },
      }),
    });
    assert.equal(mcpRes.status, 200);
    const mcp = await mcpRes.json();
    assert.equal(mcp.result.isError, false, JSON.stringify(mcp));
    const mcpFork = JSON.parse(mcp.result.content[0].text).demo;
    assert.equal(mcpFork.status, 'paused');
    assert.equal(mcpFork.listed, false);

    // The public gallery page is served by the frontend shell.
    const page = await fetch(`${base}/gallery`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root">/);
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
