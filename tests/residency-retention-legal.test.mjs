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

function start(port, dataDir) {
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
      REMONA_DATA_REGION: 'eu-central-1',
      REMONA_RETENTION_DAYS: '30',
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

test('Data residency policy, workspace retention override and legal documents', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-residency-'));
  const port = await freePort();
  let server = start(port, dataDir);
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(server.base);
    const health = await (await fetch(`${server.base}/api/health`)).json();
    assert.equal(health.residency.region, 'eu-central-1');
    assert.equal(health.retention.days, 30);

    const setupRes = await fetch(`${server.base}/api/auth/setup`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Owner', teamName: 'Residency Team', email: 'owner@example.com', password: 'Password1' }),
    });
    assert.equal(setupRes.status, 201, `${server.stderr()}\n${await setupRes.clone().text().catch(() => '')}`);
    const cookie = setupRes.headers.get('set-cookie').split(';')[0];
    const ownerHeaders = { ...jsonHeaders, Cookie: cookie };

    const policyRes = await fetch(`${server.base}/api/privacy/policy`, { headers: { Cookie: cookie } });
    assert.equal(policyRes.status, 200, await policyRes.clone().text().catch(() => ''));
    const policy = await policyRes.json();
    assert.equal(policy.region, 'eu-central-1');
    assert.equal(policy.residency.region, 'eu-central-1');
    assert.equal(policy.residency.state.provider, 'local-json');
    assert.equal(policy.residency.media.configured, false);
    assert.equal(policy.residency.processing.offline, false);
    assert.equal(policy.residency.processing.llm.configured, false);
    assert.equal(policy.retention.effectiveDays, 30);
    assert.equal(policy.retention.defaultDays, 30);
    assert.equal(policy.retention.workspaceOverrideDays, null);
    assert.equal(policy.retention.mediaCleanup, true);
    assert.ok(policy.subprocessors.some((s) => s.category === 'Payments' && s.configured === false));
    assert.ok(policy.subprocessors.some((s) => s.category === 'Object storage'));
    assert.equal(policy.documents.dpa, '/legal/dpa');
    assert.match(policy.subjectRights.export, /\/api\/privacy\/export/);

    // Workspace retention override.
    const setRetention = await fetch(`${server.base}/api/team`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ dataRetentionDays: 2 }),
    });
    assert.equal(setRetention.status, 200, await setRetention.clone().text().catch(() => ''));
    assert.equal((await setRetention.json()).team.dataRetentionDays, 2);
    const policyOverride = await (await fetch(`${server.base}/api/privacy/policy`, { headers: { Cookie: cookie } })).json();
    assert.equal(policyOverride.retention.effectiveDays, 2);
    assert.equal(policyOverride.retention.workspaceOverrideDays, 2);
    assert.equal(policyOverride.retention.scheduled, true);
    const invalidRetention = await fetch(`${server.base}/api/team`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ dataRetentionDays: 4000 }),
    });
    assert.equal(invalidRetention.status, 400);
    const audit = await (await fetch(`${server.base}/api/audit?limit=50`, { headers: { Cookie: cookie } })).json();
    assert.ok(audit.events.some((e) => e.action === 'team.retention_updated' && e.detail === '2d'));

    // Create sessions; we later backdate one and run retention without explicit days.
    const createSession = async (email) => {
      const res = await fetch(`${server.base}/api/d/acme-demo/sessions`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ visitor: { name: 'Retention Person', email } }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).session;
    };
    const oldSession = await createSession('old@example.com');
    const freshSession = await createSession('fresh@example.com');

    // Restart with a backdated session; workspace override (2 days) should govern.
    await stop(server.child);
    const dbFile = path.join(dataDir, 'db.json');
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    const storedOld = db.sessions.find((session) => session.id === oldSession.id);
    assert.ok(storedOld);
    storedOld.createdAt = new Date(Date.now() - 5 * 86_400_000).toISOString();
    fs.writeFileSync(dbFile, JSON.stringify(db, null, 2));
    server = start(port, dataDir);
    await waitHealth(server.base);
    const sweepRes = await fetch(`${server.base}/api/retention/run`, {
      method: 'POST',
      headers: ownerHeaders,
      body: '{}',
    });
    assert.equal(sweepRes.status, 200, `${server.stderr()}\n${await sweepRes.clone().text().catch(() => '')}`);
    const sweep = await sweepRes.json();
    assert.equal(sweep.days, 2);
    assert.equal(sweep.sessions, 1);
    assert.equal((await fetch(`${server.base}/api/sessions/${oldSession.id}`, { headers: { Cookie: cookie } })).status, 404);
    assert.equal((await fetch(`${server.base}/api/sessions/${freshSession.id}`, { headers: { Cookie: cookie } })).status, 200);

    // Clearing the override falls back to the global default.
    const clearRetention = await fetch(`${server.base}/api/team`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ dataRetentionDays: null }),
    });
    assert.equal(clearRetention.status, 200);
    assert.equal((await clearRetention.json()).team.dataRetentionDays, undefined);
    const policyDefault = await (await fetch(`${server.base}/api/privacy/policy`, { headers: { Cookie: cookie } })).json();
    assert.equal(policyDefault.retention.effectiveDays, 30);
    assert.equal(policyDefault.retention.workspaceOverrideDays, null);

    // Legal documents are served as markdown.
    const docs = {
      dpa: { heading: '# Data Processing Agreement', marker: 'Subprocessors' },
      soc2: { heading: '# SOC 2 readiness mapping', marker: 'CC6.1' },
      subprocessors: { heading: '# Subprocessors', marker: 'Stripe' },
      'data-residency': { heading: '# Data residency', marker: 'REMONA_DATA_REGION' },
    };
    for (const [slug, expected] of Object.entries(docs)) {
      const res = await fetch(`${server.base}/legal/${slug}`);
      assert.equal(res.status, 200, `legal/${slug}`);
      assert.match(res.headers.get('content-type') || '', /text\/markdown/);
      const text = await res.text();
      assert.match(text, new RegExp(expected.heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(text, new RegExp(expected.marker));
    }
    assert.equal((await fetch(`${server.base}/legal/unknown`)).status, 404);

    // Non-staff viewers cannot read the privacy policy report.
    const viewerRes = await fetch(`${server.base}/api/team/members`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'Vera Viewer', email: 'viewer@example.com', password: 'Password1', role: 'viewer' }),
    });
    assert.equal(viewerRes.status, 201, await viewerRes.clone().text().catch(() => ''));
    const viewerLogin = await fetch(`${server.base}/api/auth/login`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ email: 'viewer@example.com', password: 'Password1' }),
    });
    const viewerCookie = viewerLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${server.base}/api/privacy/policy`, { headers: { Cookie: viewerCookie } })).status, 403);
  } catch (err) {
    if (server?.stderr()) console.error('server stderr:\n' + server.stderr());
    throw err;
  } finally {
    await stop(server.child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
