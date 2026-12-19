import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const dbUrl = process.env.TEST_DATABASE_URL || '';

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

async function waitHealth(base, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not become healthy');
}

function psql(sql) {
  return execFileSync('psql', [dbUrl, '-X', '-q', '-t', '-A', '-c', sql], {
    encoding: 'utf8',
    timeout: 15000,
  }).trim();
}

async function waitSql(sql, expected, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    try {
      last = psql(sql);
      if (last === expected || (expected instanceof RegExp && expected.test(last))) return last;
    } catch (err) {
      last = String(err);
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`SQL did not reach ${expected}: got ${last}`);
}

async function startServer(port, dataDir, extraEnv = {}) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [distServer], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_URL: base,
      DATA_DIR: dataDir,
      DATABASE_URL: dbUrl,
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      LOG_LEVEL: 'error',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  return { child, base, stderr: () => stderr };
}

async function stopServer(child) {
  child.kill('SIGTERM');
  await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

test('Postgres: migrations, normalized mirror tables and reload from state', { timeout: 90000 }, async (t) => {
  if (!dbUrl) {
    t.skip('TEST_DATABASE_URL not set — skipping Postgres migration test');
    return;
  }
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pg-1-'));
  const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pg-2-'));
  const port1 = await freePort();
  const port2 = await freePort();
  const slug = `pg-demo-${Date.now()}`;
  let first;
  let second;
  try {
    first = await startServer(port1, dataDir1);
    const health = await waitHealth(first.base);
    assert.equal(health.postgres, true, `Postgres not active: ${first.stderr()}`);
    // Migration 1 is recorded once and creates the normalized tables.
    assert.equal(psql('SELECT version FROM remona_migrations ORDER BY version LIMIT 1'), '1');
    const tables = psql("SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'remona_%'");
    assert.ok(Number(tables) >= 13, `expected normalized tables, got ${tables}`);

    const flowRes = await fetch(`${first.base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'PG flow', slug, product: 'PG product', targetUrl: `${first.base}/demo-app/` }),
    });
    assert.equal(flowRes.status, 201);
    const flow = (await flowRes.json()).flow;
    await waitSql(`SELECT name FROM remona_flows WHERE id='${flow.id}'`, 'PG flow');
    assert.equal(psql(`SELECT team_id FROM remona_flows WHERE id='${flow.id}'`), 'team-default');
    assert.equal(psql(`SELECT slug FROM remona_flows WHERE id='${flow.id}'`), slug);
    const raw = JSON.parse(psql(`SELECT data::text FROM remona_flows WHERE id='${flow.id}'`));
    assert.equal(raw.id, flow.id);

    const sessionRes = await fetch(`${first.base}/api/d/${slug}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor: { email: 'pg@example.com', name: 'PG User' }, page: '/pricing' }),
    });
    assert.equal(sessionRes.status, 201);
    const session = (await sessionRes.json()).session;
    await waitSql(
      `SELECT coalesce(visitor_email,'') FROM remona_sessions WHERE id='${session.id}'`,
      'pg@example.com'
    );
    assert.equal(psql(`SELECT flow_id FROM remona_sessions WHERE id='${session.id}'`), flow.id);

    const patched = await fetch(`${first.base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'PG flow renamed' }),
    });
    assert.equal(patched.status, 200);
    await waitSql(`SELECT name FROM remona_flows WHERE id='${flow.id}'`, 'PG flow renamed');

    await stopServer(first.child);

    // A fresh data dir still loads the same state from Postgres.
    second = await startServer(port2, dataDir2);
    const health2 = await waitHealth(second.base);
    assert.equal(health2.postgres, true, second.stderr());
    const reloaded = await fetch(`${second.base}/api/flows/${flow.id}`);
    assert.equal(reloaded.status, 200);
    assert.equal((await reloaded.json()).flow.name, 'PG flow renamed');
    const sessionAfter = await fetch(`${second.base}/api/sessions/${session.id}`);
    assert.equal(sessionAfter.status, 200);
    assert.equal((await sessionAfter.json()).session.visitor.email, 'pg@example.com');
    // Normalized mirror is refreshed from the loaded state too.
    await waitSql(`SELECT name FROM remona_flows WHERE id='${flow.id}'`, 'PG flow renamed');
    assert.ok(Number(psql('SELECT count(*) FROM remona_migrations')) >= 1);
  } catch (err) {
    if (first?.stderr()) console.error('first server stderr:\n' + first.stderr());
    if (second?.stderr()) console.error('second server stderr:\n' + second.stderr());
    throw err;
  } finally {
    if (first) await stopServer(first.child);
    if (second) await stopServer(second.child);
    fs.rmSync(dataDir1, { recursive: true, force: true });
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }
});


test('Postgres distributed rate limit: two server instances share the same bucket', { timeout: 90000 }, async (t) => {
  if (!dbUrl) {
    t.skip('TEST_DATABASE_URL not set — skipping distributed rate limit test');
    return;
  }
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgrl-1-'));
  const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgrl-2-'));
  const port1 = await freePort();
  const port2 = await freePort();
  const env = {
    RATE_LIMIT_ENABLED: 'on',
    RATE_LIMIT_BACKEND: 'postgres',
    RATE_LIMIT_SESSIONS_PER_MIN: '1',
    RATE_LIMIT_STT_PER_MIN: '1000',
    RATE_LIMIT_TTS_PER_MIN: '1000',
  };
  let first;
  let second;
  try {
    first = await startServer(port1, dataDir1, env);
    const health = await waitHealth(first.base);
    assert.equal(health.rateLimit?.backend, 'postgres');
    psql('DELETE FROM remona_rate_limits');
    const one = await fetch(`${first.base}/api/d/acme-demo/sessions`, { method: 'POST' });
    assert.equal(one.status, 201, first.stderr());
    const two = await fetch(`${first.base}/api/d/acme-demo/sessions`, { method: 'POST' });
    assert.equal(two.status, 429);
    assert.ok(Number(two.headers.get('retry-after')) >= 1);
    const bucket = psql("SELECT count FROM remona_rate_limits WHERE key LIKE 'sessions:%' ORDER BY count DESC LIMIT 1");
    assert.equal(bucket, '2');

    // A second instance with the same DATABASE_URL sees the shared bucket immediately.
    second = await startServer(port2, dataDir2, env);
    const health2 = await waitHealth(second.base);
    assert.equal(health2.rateLimit?.backend, 'postgres');
    const three = await fetch(`${second.base}/api/d/acme-demo/sessions`, { method: 'POST' });
    assert.equal(three.status, 429);
    assert.ok(Number(three.headers.get('retry-after')) >= 1);
  } catch (err) {
    if (first?.stderr()) console.error('first server stderr:\n' + first.stderr());
    if (second?.stderr()) console.error('second server stderr:\n' + second.stderr());
    throw err;
  } finally {
    if (first) await stopServer(first.child);
    if (second) await stopServer(second.child);
    try {
      psql('DELETE FROM remona_rate_limits');
    } catch {
      /* ignore cleanup */
    }
    fs.rmSync(dataDir1, { recursive: true, force: true });
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }
});

test('Postgres primary state: polling refreshes a second instance without restart', { timeout: 90000 }, async (t) => {
  if (!dbUrl) {
    t.skip('TEST_DATABASE_URL not set — skipping Postgres sync test');
    return;
  }
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgsync-1-'));
  const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgsync-2-'));
  const port1 = await freePort();
  const port2 = await freePort();
  const env = { REMONA_PG_SYNC_INTERVAL_MS: '400' };
  let first;
  let second;
  try {
    first = await startServer(port1, dataDir1, env);
    const health1 = await waitHealth(first.base);
    assert.equal(health1.postgres, true, first.stderr());
    assert.equal(health1.postgresSync?.intervalMs, 400);
    second = await startServer(port2, dataDir2, env);
    const health2 = await waitHealth(second.base);
    assert.equal(health2.postgres, true, second.stderr());
    assert.equal(health2.postgresSync?.intervalMs, 400);

    const slug = `pg-sync-${Date.now()}`;
    const createdRes = await fetch(`${first.base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'PG sync initial', slug, product: 'PG sync product', targetUrl: `${first.base}/demo-app/` }),
    });
    assert.equal(createdRes.status, 201, await createdRes.clone().text().catch(() => ''));
    const flow = (await createdRes.json()).flow;

    // Second instance picks up the new flow through the state-row poll (no restart).
    let seen = false;
    for (let i = 0; i < 80 && !seen; i++) {
      const res = await fetch(`${second.base}/api/flows/${flow.id}`);
      if (res.status === 200) seen = true;
      else await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(seen, true, 'second instance should refresh the new flow from Postgres');

    // Write on the second instance; the first instance sees the rename via polling.
    const patched = await fetch(`${second.base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'PG sync renamed' }),
    });
    assert.equal(patched.status, 200, await patched.clone().text().catch(() => ''));
    let renamed = false;
    for (let i = 0; i < 80 && !renamed; i++) {
      const res = await fetch(`${first.base}/api/flows/${flow.id}`);
      if (res.status === 200) {
        const current = (await res.json()).flow;
        if (current.name === 'PG sync renamed') renamed = true;
      }
      if (!renamed) await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(renamed, true, 'first instance should see the second instance rename');
    assert.ok(Number(psql("SELECT revision FROM opendemo_state WHERE id='default'")) >= 2);
  } catch (err) {
    if (first?.stderr()) console.error('first server stderr:\n' + first.stderr());
    if (second?.stderr()) console.error('second server stderr:\n' + second.stderr());
    throw err;
  } finally {
    if (first) await stopServer(first.child);
    if (second) await stopServer(second.child);
    fs.rmSync(dataDir1, { recursive: true, force: true });
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }
});

test('Postgres concurrent writes: revision conflict merges unrelated changes instead of losing them', { timeout: 90000 }, async (t) => {
  if (!dbUrl) {
    t.skip('TEST_DATABASE_URL not set — skipping Postgres concurrency test');
    return;
  }
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgmerge-1-'));
  const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-pgmerge-2-'));
  const port1 = await freePort();
  const port2 = await freePort();
  // Long poll interval: writes must rely on the optimistic revision guard + merge, not polling.
  const env = { REMONA_PG_SYNC_INTERVAL_MS: '60000' };
  const stamp = Date.now();
  let first;
  let second;
  try {
    first = await startServer(port1, dataDir1, env);
    await waitHealth(first.base);
    const headers = { 'Content-Type': 'application/json' };

    const baseSlug = `pg-merge-base-${stamp}`;
    const baseRes = await fetch(`${first.base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'PG merge base', slug: baseSlug, product: 'Base product', targetUrl: `${first.base}/demo-app/` }),
    });
    assert.equal(baseRes.status, 201, await baseRes.clone().text().catch(() => ''));
    const baseFlow = (await baseRes.json()).flow;
    await waitSql(`SELECT slug FROM remona_flows WHERE id='${baseFlow.id}'`, baseSlug);

    // Second instance starts with the base flow loaded and the same state revision.
    second = await startServer(port2, dataDir2, env);
    await waitHealth(second.base);

    const slugA = `pg-merge-a-${stamp}`;
    const slugB = `pg-merge-b-${stamp}`;
    // Both instances create a different flow concurrently from conflicting bases.
    const [resA, resB] = await Promise.all([
      fetch(`${first.base}/api/flows`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'PG merge flow A', slug: slugA, targetUrl: `${first.base}/demo-app/` }),
      }),
      fetch(`${second.base}/api/flows`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'PG merge flow B', slug: slugB, targetUrl: `${second.base}/demo-app/` }),
      }),
    ]);
    assert.equal(resA.status, 201, await resA.clone().text().catch(() => ''));
    assert.equal(resB.status, 201, await resB.clone().text().catch(() => ''));
    const flowA = (await resA.json()).flow;
    const flowB = (await resB.json()).flow;
    await waitSql(`SELECT count(*) FROM remona_flows WHERE id IN ('${flowA.id}','${flowB.id}')`, '2');

    // Both instances patch the same flow on different fields; the merge must preserve both edits.
    const [patchA, patchB] = await Promise.all([
      fetch(`${first.base}/api/flows/${baseFlow.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'PG merged name from A' }),
      }),
      fetch(`${second.base}/api/flows/${baseFlow.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ product: 'PG merged product from B' }),
      }),
    ]);
    assert.equal(patchA.status, 200, await patchA.clone().text().catch(() => ''));
    assert.equal(patchB.status, 200, await patchB.clone().text().catch(() => ''));
    await waitSql(
      `SELECT (data->>'name') || '|' || (data->>'product') FROM remona_flows WHERE id='${baseFlow.id}'`,
      'PG merged name from A|PG merged product from B'
    );

    const [h1, h2] = await Promise.all([
      (await fetch(`${first.base}/api/health`)).json(),
      (await fetch(`${second.base}/api/health`)).json(),
    ]);
    const merges = Number(h1.postgresSync?.merges || 0) + Number(h2.postgresSync?.merges || 0);
    const writes = Number(h1.postgresSync?.writes || 0) + Number(h2.postgresSync?.writes || 0);
    assert.ok(merges >= 1, `expected at least one conflict merge, got ${JSON.stringify([h1.postgresSync, h2.postgresSync])}`);
    assert.ok(writes >= 6, `expected state writes from both instances, got ${writes}`);
  } catch (err) {
    if (first?.stderr()) console.error('first server stderr:\n' + first.stderr());
    if (second?.stderr()) console.error('second server stderr:\n' + second.stderr());
    throw err;
  } finally {
    if (first) await stopServer(first.child);
    if (second) await stopServer(second.child);
    fs.rmSync(dataDir1, { recursive: true, force: true });
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }
});
