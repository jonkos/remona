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
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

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
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.addEventListener('error', () => reject(new Error('WebSocket error')));
    ws.addEventListener('message', (ev) => {
      try {
        messages.push(JSON.parse(ev.data));
      } catch {
        /* ignore */
      }
    });
  });
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Per-visitor sandbox leases: allocate, open, release and key fallback', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  const pageRequests = [];
  const allocations = [];
  const releases = [];
  const html = '<!doctype html><html><body><h1>Lease fixture</h1><button type="button">Continue</button></body></html>';
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/allocate' || url.pathname === '/fail-allocate' || url.pathname === '/release') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        let parsed = {};
        try {
          parsed = JSON.parse(body || '{}');
        } catch {
          parsed = {};
        }
        if (url.pathname === '/allocate') {
          allocations.push(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              url: `http://${req.headers.host}/app?tenant=${encodeURIComponent(parsed.key)}`,
              externalId: `ext-${parsed.key}`,
            })
          );
          return;
        }
        if (url.pathname === '/fail-allocate') {
          allocations.push(parsed);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'allocator down' }));
          return;
        }
        releases.push(parsed);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    pageRequests.push(url.pathname + url.search);
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-lease-'));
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
      LLM_JSON_MODE: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const create = async (body) => {
      const res = await fetch(`${base}/api/flows`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).flow;
    };
    const openSession = async (flow, visitor) => {
      const res = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(visitor ? { visitor } : {}),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      const data = await res.json();
      return { ...data.session, wsUrl: data.wsUrl };
    };
    const getSession = async (id) => (await (await fetch(`${base}/api/sessions/${id}`)).json()).session;

    // 1) External allocator: one fresh URL per visitor, released when the call ends.
    const leased = await create({
      name: 'Leased sandbox demo',
      slug: 'leased-sandbox',
      targetUrl: `${fixtureBase}/shared`,
      mode: 'live',
      agentMode: 'scripted',
      sandbox: {
        url: `${fixtureBase}/shared`,
        perVisitor: true,
        allocateUrl: `${fixtureBase}/allocate`,
        releaseUrl: `${fixtureBase}/release`,
      },
      steps: [{ action: 'done' }],
    });

    const badPatch = await fetch(`${base}/api/flows/${leased.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ sandbox: { ...leased.sandbox, allocateUrl: 'ftp://nope.example' } }),
    });
    assert.equal(badPatch.status, 400, 'allocate URL validation rejects non-http URLs');

    const s1 = await openSession(leased, { id: 'visitor-1', email: 'lead@example.com' });
    assert.equal((await getSession(s1.id)).sandboxLease, undefined);
    const conn1 = await connectWs(`ws://127.0.0.1:${port}${s1.wsUrl}`);
    try {
      await waitFor(() => conn1.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'first agent ready');
      assert.equal(allocations.length, 1);
      const first = allocations[0];
      assert.match(first.key, /^sb_[0-9a-f]{24}$/);
      assert.equal(first.demo, 'leased-sandbox');
      assert.equal(first.sessionId, s1.id);
      assert.equal(first.email, 'lead@example.com');
      assert.equal(first.visitor.id, 'visitor-1');
      assert.ok(
        pageRequests.some((u) => u === `/app?tenant=${encodeURIComponent(first.key)}`),
        `browser opened the allocated sandbox URL (saw ${JSON.stringify(pageRequests)})`
      );
      assert.ok(!pageRequests.some((u) => u.startsWith('/shared')), 'shared target URL is not opened when allocation succeeds');

      const active = await getSession(s1.id);
      assert.equal(active.sandboxLease.key, first.key);
      assert.equal(active.sandboxLease.status, 'active');
      assert.equal(active.sandboxLease.externalId, `ext-${first.key}`);

      conn1.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(() => releases.length === 1, 10000, 'release endpoint');
      assert.equal(releases[0].key, first.key);
      assert.equal(releases[0].externalId, `ext-${first.key}`);
      assert.equal(releases[0].sessionId, s1.id);
      await waitFor(async () => (await getSession(s1.id)).sandboxLease.status === 'released', 10000, 'released lease state');
      const ended = await getSession(s1.id);
      assert.ok(ended.sandboxLease.releasedAt);
      assert.equal(ended.status, 'ended');
    } finally {
      try {
        conn1.ws.close();
      } catch {
        /* ignore */
      }
    }

    // A second visitor gets a different key and URL.
    const s2 = await openSession(leased, { id: 'visitor-2' });
    const conn2 = await connectWs(`ws://127.0.0.1:${port}${s2.wsUrl}`);
    try {
      await waitFor(() => conn2.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'second agent ready');
      assert.equal(allocations.length, 2);
      assert.notEqual(allocations[1].key, allocations[0].key);
      assert.notEqual(
        pageRequests.filter((u) => u.startsWith('/app')).pop(),
        `/app?tenant=${encodeURIComponent(allocations[0].key)}`
      );
      conn2.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(() => releases.length === 2, 10000, 'second release');
      assert.equal(releases[1].key, allocations[1].key);
    } finally {
      try {
        conn2.ws.close();
      } catch {
        /* ignore */
      }
    }

    // 2) No allocator: Remona appends ?remona_sandbox=<key> for the product to provision from.
    const keyed = await create({
      name: 'Keyed sandbox demo',
      slug: 'keyed-sandbox',
      targetUrl: `${fixtureBase}/plain?campaign=x`,
      mode: 'live',
      agentMode: 'scripted',
      sandbox: { url: `${fixtureBase}/plain?campaign=x`, perVisitor: true },
      steps: [{ action: 'done' }],
    });
    const s3 = await openSession(keyed);
    const conn3 = await connectWs(`ws://127.0.0.1:${port}${s3.wsUrl}`);
    try {
      await waitFor(() => conn3.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'keyed agent ready');
      const lease = (await getSession(s3.id)).sandboxLease;
      assert.match(lease.key, /^sb_[0-9a-f]{24}$/);
      assert.ok(
        pageRequests.some((u) => u === `/plain?campaign=x&remona_sandbox=${encodeURIComponent(lease.key)}`),
        `target opened with remona_sandbox key (saw ${JSON.stringify(pageRequests)})`
      );
      conn3.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => (await getSession(s3.id)).sandboxLease.status === 'released', 10000, 'keyed lease released');
    } finally {
      try {
        conn3.ws.close();
      } catch {
        /* ignore */
      }
    }

    // 3) Allocator failure: the call still starts on the fallback keyed URL and records the error.
    const failed = await create({
      name: 'Failed allocation demo',
      slug: 'failed-allocation',
      targetUrl: `${fixtureBase}/fallback`,
      mode: 'live',
      agentMode: 'scripted',
      sandbox: { url: `${fixtureBase}/fallback`, perVisitor: true, allocateUrl: `${fixtureBase}/fail-allocate` },
      steps: [{ action: 'done' }],
    });
    const s4 = await openSession(failed);
    const conn4 = await connectWs(`ws://127.0.0.1:${port}${s4.wsUrl}`);
    try {
      await waitFor(() => conn4.messages.some((m) => m.type === 'state' && m.status === 'ready'), 25000, 'fallback agent ready');
      const lease = (await getSession(s4.id)).sandboxLease;
      assert.equal(lease.status, 'active');
      assert.match(lease.error, /Allocator failed: HTTP 500/);
      assert.ok(
        pageRequests.some((u) => u === `/fallback?remona_sandbox=${encodeURIComponent(lease.key)}`),
        `failed allocation falls back to the keyed target URL (saw ${JSON.stringify(pageRequests)})`
      );
      conn4.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => (await getSession(s4.id)).sandboxLease.status === 'released', 10000, 'fallback lease released');
    } finally {
      try {
        conn4.ws.close();
      } catch {
        /* ignore */
      }
    }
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
