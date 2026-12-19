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

test('Named links: code propagation, unique daily clicks, stats, rename and soft removal', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-links-'));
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
      REMONA_API_KEY: 'test-links-key',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  try {
    await waitHealth(base);
    const flows = (await (await fetch(`${base}/api/flows`)).json()).flows || [];
    const flow = flows[0];
    assert.ok(flow, 'default demo exists');
    const key = flow.slug || flow.token;

    const createdRes = await fetch(`${base}/api/flows/${flow.id}/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Launch email' }),
    });
    assert.equal(createdRes.status, 201, stderr);
    const created = (await createdRes.json()).link;
    assert.ok(created.code);

    const openLink = async (code, query = '', ua = 'Mozilla/5.0') => {
      const res = await fetch(`${base}/l/${code}${query}`, { redirect: 'manual', headers: { 'user-agent': ua } });
      assert.equal(res.status, 302);
      return res.headers.get('location');
    };

    const loc1 = new URL(await openLink(created.code, '?uid=u1'));
    assert.equal(loc1.pathname, `/d/${key}`);
    assert.equal(loc1.searchParams.get('remona_link'), created.code);
    assert.equal(loc1.searchParams.get('utm_source'), 'Launch email');

    // Same visitor on the same day does not inflate clicks; a bot never counts.
    await openLink(created.code, '?uid=u1');
    await openLink(created.code, '?uid=u2', 'Slackbot-LinkExpanding 1.0');
    await openLink(created.code, '?email=u3%40example.com');

    const sessionRes = await fetch(`${base}/api/d/${key}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        linkCode: created.code,
        visitor: { id: 'u1' },
        source: { utm_source: 'Launch email', plan: 'pro' },
        page: '/pricing',
      }),
    });
    assert.equal(sessionRes.status, 201, await sessionRes.clone().text().catch(() => ''));
    const session = (await sessionRes.json()).session;

    const sessionFull = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).session;
    assert.equal(sessionFull.linkCode, created.code);
    assert.equal(sessionFull.source?.remona_link, undefined, 'link code is not duplicated in source params');

    const listed = (await (await fetch(`${base}/api/flows/${flow.id}/links`)).json()).links;
    assert.equal(listed.length, 1);
    assert.equal(listed[0].clicks, 2, 'two unique non-bot visitors counted');
    assert.equal(listed[0].sessions, 1);
    assert.equal(listed[0].minutes, 0);

    const renamedRes = await fetch(`${base}/api/links/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed campaign' }),
    });
    assert.equal(renamedRes.status, 200);
    const renamed = (await renamedRes.json()).link;
    assert.equal(renamed.name, 'Renamed campaign');
    assert.equal(renamed.code, created.code, 'rename keeps the address');
    assert.equal(renamed.clicks, 2, 'rename keeps the numbers');

    // API v1 exposes the enriched link stats and creates links.
    const v1Headers = { Authorization: 'Bearer test-links-key', 'Content-Type': 'application/json' };
    const v1List = await (await fetch(`${base}/api/v1/demos/${key}/links`, { headers: v1Headers })).json();
    assert.equal(v1List.links[0].sessions, 1);
    assert.equal(v1List.links[0].avg_rating, null);

    const removed = await fetch(`${base}/api/links/${created.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.deepEqual((await (await fetch(`${base}/api/flows/${flow.id}/links`)).json()).links, []);
    const stillWorks = new URL(await openLink(created.code, '?uid=u4'));
    assert.equal(stillWorks.pathname, `/d/${key}`, 'old link address keeps working after removal');
    assert.equal(stillWorks.searchParams.get('remona_link'), created.code);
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
