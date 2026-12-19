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
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

async function start(port, dataDir) {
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
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  return { child, base, stderr: () => stderr };
}

async function stop(child) {
  child.kill('SIGTERM');
  await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

test('Monitoring health, GDPR export/delete by email and retention sweep', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-privacy-'));
  const port = await freePort();
  let server = await start(port, dataDir);
  try {
    const health = await waitHealth(server.base);
    const setup = await fetch(`${server.base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Owner', teamName: 'Privacy Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setup.status, 201, `${server.stderr()}\n${await setup.clone().text().catch(() => '')}`);
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    const authHeaders = { Cookie: cookie };
    const authJson = { ...authHeaders, 'Content-Type': 'application/json' };
    assert.equal(typeof health.monitoring?.uptimeSeconds, 'number');
    assert.equal(typeof health.monitoring?.memoryMb, 'number');
    assert.equal(health.monitoring?.errorsTotal, 0);
    assert.equal(health.retention?.days, 0);

    const errorsRes = await fetch(`${server.base}/api/errors`, { headers: authHeaders });
    assert.equal(errorsRes.status, 200);
    assert.deepEqual((await errorsRes.json()).errors, []);
    assert.equal((await fetch(`${server.base}/api/errors`, { method: 'DELETE', headers: authHeaders })).status, 200);

    const createSession = async (email) => {
      const res = await fetch(`${server.base}/api/d/acme-demo/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitor: { name: 'GDPR Person', email }, page: '/pricing' }),
      });
      assert.equal(res.status, 201);
      return (await res.json()).session;
    };
    const gdprSession = await createSession('gdpr@example.com');
    const otherSession = await createSession('keep@example.com');
    // Lead endpoint adds contact details and drafts.
    const lead = await fetch(`${server.base}/api/sessions/${gdprSession.id}/lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'GDPR Person', email: 'gdpr@example.com' }),
    });
    assert.equal(lead.status, 200);

    const exportedRes = await fetch(`${server.base}/api/privacy/export?email=${encodeURIComponent('gdpr@example.com')}`, { headers: authHeaders });
    assert.equal(exportedRes.status, 200, await exportedRes.clone().text().catch(() => ''));
    const exported = await exportedRes.json();
    assert.equal(exported.sessions.length, 1);
    assert.equal(exported.sessions[0].id, gdprSession.id);
    assert.equal(exported.sessions[0].visitor.email, 'gdpr@example.com');
    assert.equal((await fetch(`${server.base}/api/privacy/export?email=nope`, { headers: authHeaders })).status, 400);

    const deletedRes = await fetch(`${server.base}/api/privacy/delete`, {
      method: 'POST',
      headers: authJson,
      body: JSON.stringify({ email: 'gdpr@example.com' }),
    });
    assert.equal(deletedRes.status, 200);
    const deleted = await deletedRes.json();
    assert.equal(deleted.sessions, 1);
    assert.equal((await fetch(`${server.base}/api/sessions/${gdprSession.id}`, { headers: authHeaders })).status, 404);
    assert.equal((await fetch(`${server.base}/api/sessions/${otherSession.id}`, { headers: authHeaders })).status, 200);
    const after = await (await fetch(`${server.base}/api/privacy/export?email=${encodeURIComponent('gdpr@example.com')}`, { headers: authHeaders })).json();
    assert.equal(after.sessions.length, 0);
    const audit = await (await fetch(`${server.base}/api/audit?limit=50`, { headers: authHeaders })).json();
    assert.ok(audit.events.some((e) => e.action === 'privacy.deleted'));
    assert.ok(audit.events.some((e) => e.action === 'privacy.exported'));

    // Retention: invalid days rejected; an old session is deleted by the sweep.
    const badRetention = await fetch(`${server.base}/api/retention/run`, {
      method: 'POST',
      headers: authJson,
      body: JSON.stringify({ days: 0 }),
    });
    assert.equal(badRetention.status, 400);

    await stop(server.child);
    const dbFile = path.join(dataDir, 'db.json');
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    const target = db.sessions.find((s) => s.id === otherSession.id);
    assert.ok(target, 'session persisted');
    target.createdAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    fs.writeFileSync(dbFile, JSON.stringify(db, null, 2));
    server = await start(port, dataDir);
    await waitHealth(server.base);
    const retentionRes = await fetch(`${server.base}/api/retention/run`, {
      method: 'POST',
      headers: authJson,
      body: JSON.stringify({ days: 2 }),
    });
    assert.equal(retentionRes.status, 200, await retentionRes.clone().text().catch(() => ''));
    const retention = await retentionRes.json();
    assert.equal(retention.sessions, 1);
    assert.equal((await fetch(`${server.base}/api/sessions/${otherSession.id}`, { headers: authHeaders })).status, 404);
    const auditAfter = await (await fetch(`${server.base}/api/audit?limit=50`, { headers: authHeaders })).json();
    assert.ok(auditAfter.events.some((e) => e.action === 'privacy.retention_run'));
  } catch (err) {
    if (server?.stderr()) console.error('server stderr:\n' + server.stderr());
    throw err;
  } finally {
    await stop(server.child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
