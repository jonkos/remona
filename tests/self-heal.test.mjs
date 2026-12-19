import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Self-healing demo: drift detection, re-record, snapshots, rollback, alerts and scheduled monitoring', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
  } catch {
    t.skip('ffmpeg not installed — visual drift uses ffmpeg');
    return;
  }

  let variant = 'a';
  const alerts = [];
  const pageA = `<!doctype html><html><head><title>Acme home A</title></head>
    <body style="margin:0;background:#1d4ed8;color:#fff;font-family:sans-serif">
      <div style="padding:48px"><h1 style="font-size:56px;margin:0 0 24px">Acme home</h1>
      <button style="font-size:24px;padding:16px 28px">New Invoice</button></div>
    </body></html>`;
  const pageB = `<!doctype html><html><head><title>Different dashboard B</title></head>
    <body style="margin:0;background:#f97316;color:#111;font-family:sans-serif">
      <div style="padding:48px"><h1 style="font-size:56px;margin:0 0 24px">Completely different layout</h1>
      <p style="font-size:28px">Reports, charts and settings only.</p>
      <div style="width:500px;height:180px;background:#111;border-radius:24px"></div></div>
    </body></html>`;
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/toggle') {
      variant = 'b';
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('b');
    }
    if (url.pathname === '/toggle-a') {
      variant = 'a';
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('a');
    }
    if (url.pathname === '/alert') {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        try {
          alerts.push(JSON.parse(raw));
        } catch {
          alerts.push({ raw });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    if (url.pathname === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(variant === 'b' ? pageB : pageA);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-self-heal-'));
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
      REMONA_SELF_HEAL_INTERVAL_MS: '1000',
      REMONA_API_KEY: 'test-self-heal-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  const apiHeaders = { ...headers, Authorization: 'Bearer test-self-heal-key' };
  try {
    await waitHealth(base);
    const createdRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Self-heal demo',
        slug: 'self-heal-demo',
        product: 'Acme Invoicing',
        goal: 'Book a sales call',
        opening: 'Hello, let me show you Acme.',
        targetUrl: `${fixtureBase}/page`,
        allowedOrigins: [fixtureBase],
        mode: 'mapped',
        knowledge: 'Acme creates invoices and sends reminders.',
        steps: [{ action: 'done' }],
      }),
    });
    assert.equal(createdRes.status, 201, `${stderr}\n${await createdRes.clone().text().catch(() => '')}`);
    const flow = (await createdRes.json()).flow;

    const recRes = await fetch(`${base}/api/flows/${flow.id}/screens/record`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        startUrl: `${fixtureBase}/page`,
        actions: [{ url: `${fixtureBase}/page` }],
        waitMs: 350,
        setSteps: false,
      }),
    });
    assert.equal(recRes.status, 201, `${stderr}\n${await recRes.clone().text().catch(() => '')}`);
    const rec = await recRes.json();
    assert.equal(rec.screens.length, 1);

    // Initial self-heal config: defaults, patch, validation.
    const initial = await (await fetch(`${base}/api/flows/${flow.id}/self-heal`)).json();
    assert.equal(initial.selfHeal.enabled, false);
    assert.equal(initial.selfHeal.autoRepair, true);
    assert.equal(initial.selfHeal.autoRollback, true);
    assert.deepEqual(initial.snapshots, []);

    const invalidPatch = await fetch(`${base}/api/flows/${flow.id}/self-heal`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ webhookUrl: 'ftp://example.test/alert' }),
    });
    assert.equal(invalidPatch.status, 400);

    const patchRes = await fetch(`${base}/api/flows/${flow.id}/self-heal`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: false, autoRepair: true, autoRollback: true, webhookUrl: `${fixtureBase}/alert` }),
    });
    assert.equal(patchRes.status, 200, await patchRes.clone().text().catch(() => ''));
    const patched = await patchRes.json();
    assert.equal(patched.selfHeal.enabled, false);
    assert.equal(patched.selfHeal.autoRepair, true);
    assert.equal(patched.selfHeal.webhookUrl, `${fixtureBase}/alert`);

    // Healthy run captures the first healthy snapshot and reports healthy.
    const healthyRes = await fetch(`${base}/api/flows/${flow.id}/self-heal/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ deep: true }),
    });
    assert.equal(healthyRes.status, 200, `${stderr}\n${await healthyRes.clone().text().catch(() => '')}`);
    const healthy = await healthyRes.json();
    assert.equal(healthy.status, 'healthy');
    assert.equal(healthy.actions.length, 0);
    assert.equal(healthy.snapshotCreated, true);
    assert.ok(healthy.report.health.score >= 75, `health ${healthy.report.health.score}`);
    assert.equal(healthy.snapshots.length, 1);
    assert.equal(healthy.selfHeal.lastStatus, 'healthy');
    assert.equal(healthy.selfHeal.consecutiveFailures, 0);

    const duplicateSnapshot = await fetch(`${base}/api/flows/${flow.id}/self-heal/snapshot`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'manual snapshot' }),
    });
    assert.equal(duplicateSnapshot.status, 200);
    const duplicatePayload = await duplicateSnapshot.json();
    assert.equal(duplicatePayload.created, false);
    assert.equal(duplicatePayload.snapshots.length, 1);

    // Break the mapped page visually: self-heal re-records a new healthy version and captures a new snapshot.
    assert.equal((await fetch(`${fixtureBase}/toggle`)).status, 200);
    const healedRes = await fetch(`${base}/api/flows/${flow.id}/self-heal/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ deep: true }),
    });
    assert.equal(healedRes.status, 200, `${stderr}\n${await healedRes.clone().text().catch(() => '')}`);
    const healed = await healedRes.json();
    assert.equal(healed.status, 'healed');
    assert.ok(healed.actions.some((action) => action.startsWith('rerecord:')), JSON.stringify(healed.actions));
    assert.ok(healed.report.health.score >= 75, `healed health ${healed.report.health.score}`);
    assert.equal(healed.snapshotCreated, true);
    assert.equal(healed.snapshots.length, 2);
    assert.equal(healed.selfHeal.lastStatus, 'healed');
    assert.ok(healed.selfHeal.lastHealAt);
    assert.ok(healed.flow.screenDrift === undefined || healed.flow.screenDrift.results.every((result) => result.status === 'ok') || healed.report.health.status === 'healthy');
    const reRecordedImage = healed.flow.screens[0].image;
    assert.notEqual(reRecordedImage, rec.screens[0].image);
    assert.ok(alerts.some((alert) => alert.event === 'remona.self_heal' && alert.status === 'healed'), 'healed alert delivered');

    // Failed repair: disable auto-repair, leave a changed page and a bad opening; rollback restores the last healthy snapshot.
    const breakRes = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ opening: '', selfHeal: { enabled: false, autoRepair: false, autoRollback: true, webhookUrl: `${fixtureBase}/alert` } }),
    });
    assert.equal(breakRes.status, 200, await breakRes.clone().text().catch(() => ''));
    assert.equal((await fetch(`${fixtureBase}/toggle-a`)).status, 200);
    const alertCountBeforeRollback = alerts.length;
    const rolledRes = await fetch(`${base}/api/flows/${flow.id}/self-heal/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ deep: true }),
    });
    assert.equal(rolledRes.status, 200, `${stderr}\n${await rolledRes.clone().text().catch(() => '')}`);
    const rolled = await rolledRes.json();
    assert.equal(rolled.status, 'rolled_back');
    assert.ok(rolled.actions.some((action) => action.startsWith('rollback:')), JSON.stringify(rolled.actions));
    assert.ok(rolled.actions.some((action) => action.startsWith('autofix:')), 'safe config autofix ran before rollback');
    assert.equal(rolled.flow.opening, 'Hello, let me show you Acme.');
    assert.equal(rolled.flow.screens[0].image, reRecordedImage);
    assert.equal(rolled.selfHeal.lastStatus, 'rolled_back');
    assert.ok(rolled.selfHeal.lastRollbackAt);
    assert.ok(rolled.selfHeal.consecutiveFailures >= 1);
    assert.ok(alerts.length > alertCountBeforeRollback);
    assert.equal(alerts[alerts.length - 1].status, 'rolled_back');
    assert.equal(alerts[alerts.length - 1].event, 'remona.self_heal');
    assert.equal(alerts[alerts.length - 1].demoId, flow.id);

    // Scheduled synthetic monitor runs enabled flows and alerts on failure.
    const alertsBeforeSchedule = alerts.length;
    const scheduledPatch = await fetch(`${base}/api/flows/${flow.id}/self-heal`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true, autoRepair: false, autoRollback: true, webhookUrl: `${fixtureBase}/alert` }),
    });
    assert.equal(scheduledPatch.status, 200);
    await waitFor(async () => alerts.length > alertsBeforeSchedule, 12000, 'scheduled self-heal alert');
    const scheduledAlert = alerts[alerts.length - 1];
    assert.equal(scheduledAlert.event, 'remona.self_heal');
    assert.equal(scheduledAlert.demoId, flow.id);
    const afterSchedule = (await (await fetch(`${base}/api/flows/${flow.id}`)).json()).flow;
    assert.ok(afterSchedule.selfHeal.lastRunAt);
    assert.equal(afterSchedule.selfHeal.lastStatus, 'rolled_back');

    // Manual rollback endpoint and v1 surface.
    const manualRollback = await fetch(`${base}/api/flows/${flow.id}/self-heal/rollback`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ snapshotId: healthy.snapshot.id }),
    });
    assert.equal(manualRollback.status, 200, await manualRollback.clone().text().catch(() => ''));
    const manualRollbackBody = await manualRollback.json();
    assert.equal(manualRollbackBody.rolledBackTo, healthy.snapshot.id);
    assert.equal(manualRollbackBody.selfHeal.lastStatus, 'rolled_back');

    const v1Unauthorized = await fetch(`${base}/api/v1/demos/${flow.slug}/self-heal`);
    assert.equal(v1Unauthorized.status, 401);
    const v1Res = await fetch(`${base}/api/v1/demos/${flow.slug}/self-heal`, { headers: apiHeaders });
    assert.equal(v1Res.status, 200, await v1Res.clone().text().catch(() => ''));
    const v1 = await v1Res.json();
    assert.equal(v1.selfHeal.enabled, true);
    assert.ok(v1.snapshots.length >= 2);
  } finally {
    child.kill('SIGTERM');
    fixture.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
