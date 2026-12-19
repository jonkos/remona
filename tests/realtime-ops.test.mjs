import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ZQAAAABJRU5ErkJggg==';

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

function waitFor(fn, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = async () => {
      try {
        if (await fn()) return resolve();
      } catch {
        /* retry */
      }
      if (Date.now() >= deadline) return reject(new Error(`Timed out waiting for ${label}`));
      setTimeout(tick, 100);
    };
    void tick();
  });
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
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${e?.message || 'unknown'}`));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type !== 'frame') messages.push(msg);
      } catch {
        /* ignore */
      }
    });
    ws.addEventListener('close', () => {});
  });
}

test('Realtime ops: live sessions, conversion drop alerts and retry queues', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  let leadMode = 'ok';
  let emailMode = 'ok';
  const leadRequests = [];
  const emailRequests = [];
  const fixture = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      if (req.url === '/lead-hook') {
        leadRequests.push(body);
        if (leadMode === 'fail') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'crm down' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === '/emails') {
        emailRequests.push(body);
        if (emailMode === 'fail') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'mail server down' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: `email_${emailRequests.length}` }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-ops-'));
  const children = [];
  const startServer = async () => {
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
        LEAD_WEBHOOK_URL: `${fixtureBase}/lead-hook`,
        RESEND_API_KEY: 'test_resend_key',
        EMAIL_FROM: 'Remona <demo@example.test>',
        RESEND_API_BASE: fixtureBase,
        REMONA_VIDEO_WORKER: 'external',
        REMONA_API_KEY: 'ops-test-key',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d.toString()));
    await waitHealth(base);
    return { child, base, stderr: () => stderr };
  };
  const stopServer = async (child) => {
    if (child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
  };

  let wsLive;
  try {
    let server = await startServer();
    const headers = { 'Content-Type': 'application/json' };
    const flowRes = await fetch(`${server.base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Realtime Ops Demo',
        slug: 'realtime-ops-demo',
        product: 'Acme Ops',
        goal: 'Resolve an ops ticket',
        opening: 'Hello from ops.',
        targetUrl: `${server.base}/demo-app/`,
        mode: 'mapped',
        agentMode: 'scripted',
        screens: [{ id: 's1', title: 'Home', image: PNG, hotspots: [] }],
        steps: [{ say: 'Ops walkthrough ready.', action: 'done' }],
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const createSession = async (visitor) => {
      const res = await fetch(`${server.base}/api/flows/${flow.id}/sessions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ visitor }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).session;
    };

    // 1) Live monitoring: active session with transcript shows up with visitor, stage, score and last message.
    const liveSession = await createSession({ name: 'Live Visitor', email: 'live@example.test', company: 'Acme Live' });
    wsLive = await connectWs(`ws://127.0.0.1:${new URL(server.base).port}/ws?session=${liveSession.id}`);
    await waitFor(() => wsLive.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'live agent ready');
    wsLive.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
    await waitFor(() => wsLive.messages.some((m) => m.type === 'assistant_message'), 10000, 'live assistant message');
    const live = await (await fetch(`${server.base}/api/ops/live`)).json();
    assert.ok(live.activeCount >= 1);
    const liveRow = live.sessions.find((session) => session.id === liveSession.id);
    assert.ok(liveRow, 'live session appears in monitoring');
    assert.equal(liveRow.demoName, 'Realtime Ops Demo');
    assert.equal(liveRow.visitor.email, 'live@example.test');
    assert.equal(liveRow.visitor.company, 'Acme Live');
    assert.equal(liveRow.leadCaptured, true);
    assert.ok(liveRow.lastMessage && liveRow.lastMessage.text.includes('Ops walkthrough ready'));
    assert.ok(liveRow.turns >= 1);
    assert.equal(typeof liveRow.score, 'number');
    assert.equal(wsLive.messages.some((m) => m.type === 'state' && m.status === 'ready'), true);

    // 2) Email retry queue: fail a recap send, retry succeeds, failed item leaves the queue.
    const queueSession = await createSession({ name: 'Queue Visitor', email: 'queue@example.test' });
    const wsQueue = await connectWs(`ws://127.0.0.1:${new URL(server.base).port}/ws?session=${queueSession.id}`);
    try {
      await waitFor(() => wsQueue.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'queue agent ready');
      wsQueue.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(() => wsQueue.messages.some((m) => m.type === 'assistant_message'), 10000, 'queue assistant message');
      wsQueue.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(async () => (await (await fetch(`${server.base}/api/sessions/${queueSession.id}`)).json()).session?.status === 'ended', 8000, 'queue session ended');
    } finally {
      try {
        wsQueue.ws.close();
      } catch {
        /* ignore */
      }
    }
    let queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    assert.ok(queue.items.some((item) => item.kind === 'email' && item.sessionId === queueSession.id && item.draftKind === 'recap' && item.status === 'queued'));

    emailMode = 'fail';
    const failedEmailRes = await fetch(`${server.base}/api/ops/queue/email/${queueSession.id}/recap/retry`, { method: 'POST', headers, body: '{}' });
    assert.equal(failedEmailRes.status, 200, await failedEmailRes.clone().text().catch(() => ''));
    const failedEmail = await failedEmailRes.json();
    assert.equal(failedEmail.ok, false);
    assert.match(failedEmail.error, /HTTP 500|mail server down/);
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    const failedEmailItem = queue.items.find((item) => item.id === `email-${queueSession.id}-recap`);
    assert.ok(failedEmailItem);
    assert.equal(failedEmailItem.status, 'failed');
    assert.equal(failedEmailItem.retryable, true);

    emailMode = 'ok';
    const okEmailRes = await fetch(`${server.base}/api/ops/queue/email/${queueSession.id}/recap/retry`, { method: 'POST', headers, body: '{}' });
    assert.equal(okEmailRes.status, 200);
    const okEmail = await okEmailRes.json();
    assert.equal(okEmail.ok, true);
    assert.equal(okEmail.draft.sentAt !== undefined, true);
    assert.ok(emailRequests.length >= 2);
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    assert.ok(!queue.items.some((item) => item.id === `email-${queueSession.id}-recap` && item.status === 'failed'));
    assert.ok(!queue.items.some((item) => item.kind === 'crm' && item.sessionId === queueSession.id), 'email sends are not listed as CRM retry items');

    // 3) CRM retry queue: failed lead webhook is listed, retry succeeds and resolves the failed item.
    leadMode = 'fail';
    const crmSession = await createSession({ name: 'CRM Visitor', email: 'crm@example.test' });
    const leadRes = await fetch(`${server.base}/api/sessions/${crmSession.id}/lead`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'CRM Visitor', email: 'crm@example.test', note: 'ops test' }),
    });
    assert.equal(leadRes.status, 200, await leadRes.clone().text().catch(() => ''));
    const leadBody = await leadRes.json();
    assert.ok(leadBody.crm.some((delivery) => delivery.provider === 'webhook' && delivery.ok === false));
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    const crmItem = queue.items.find((item) => item.kind === 'crm' && item.sessionId === crmSession.id);
    assert.ok(crmItem, 'failed CRM delivery appears in queue');
    assert.equal(crmItem.status, 'failed');
    assert.equal(crmItem.retryable, true);

    leadMode = 'ok';
    const crmRetryRes = await fetch(`${server.base}/api/ops/queue/crm/${crmSession.id}/retry`, { method: 'POST', headers, body: '{}' });
    assert.equal(crmRetryRes.status, 200, await crmRetryRes.clone().text().catch(() => ''));
    const crmRetry = await crmRetryRes.json();
    assert.equal(crmRetry.ok, true);
    assert.ok(crmRetry.crm.some((delivery) => delivery.provider === 'webhook' && delivery.ok === true));
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    assert.ok(!queue.items.some((item) => item.kind === 'crm' && item.sessionId === crmSession.id));

    // 4) Video retry queue: failed job is listed, retry requeues it in external-worker mode.
    const videosDir = path.join(dataDir, 'videos');
    fs.mkdirSync(videosDir, { recursive: true });
    const nowIso = new Date().toISOString();
    fs.writeFileSync(
      path.join(videosDir, 'vidfail.json'),
      JSON.stringify({
        id: 'vidfail',
        flowId: flow.id,
        flowName: flow.name,
        status: 'failed',
        progress: 'Failed',
        formats: ['16:9'],
        outputs: [],
        error: 'ffmpeg render failed',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
    );
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    const videoItem = queue.items.find((item) => item.kind === 'video' && item.resourceId === 'vidfail');
    assert.ok(videoItem);
    assert.equal(videoItem.status, 'failed');
    assert.equal(videoItem.retryable, true);
    assert.equal(queue.videoWorker.mode, 'external');

    const videoRetryRes = await fetch(`${server.base}/api/ops/queue/video/vidfail/retry`, { method: 'POST', headers, body: '{}' });
    assert.equal(videoRetryRes.status, 202, await videoRetryRes.clone().text().catch(() => ''));
    const videoRetry = await videoRetryRes.json();
    assert.equal(videoRetry.job.status, 'queued');
    assert.equal(videoRetry.job.error, undefined);
    queue = await (await fetch(`${server.base}/api/ops/queue`)).json();
    const requeuedVideo = queue.items.find((item) => item.kind === 'video' && item.resourceId === 'vidfail');
    assert.ok(requeuedVideo);
    assert.equal(requeuedVideo.status, 'queued');
    assert.equal(requeuedVideo.retryable, false);

    const overviewBefore = await (await fetch(`${server.base}/api/ops/overview`)).json();
    assert.ok(overviewBefore.summary.activeSessions >= 1);
    assert.ok(overviewBefore.queue.totals.total >= 1);
    assert.equal(overviewBefore.queue.byKind.video.total >= 1, true);

    // Close the live WebSocket, then stop the server and seed historical sessions for conversion alerts.
    try {
      wsLive.ws.close();
    } catch {
      /* ignore */
    }
    wsLive = null;
    await stopServer(server.child);

    const dbFile = path.join(dataDir, 'db.json');
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    const now = Date.now();
    const seedSession = (id, offsetHours, converted) => {
      const start = new Date(now - offsetHours * 3_600_000 - 60_000).toISOString();
      const end = new Date(now - offsetHours * 3_600_000).toISOString();
      return {
        id,
        teamId: flow.teamId || 'team-default',
        flowId: flow.id,
        status: 'ended',
        transcript: [{ role: 'assistant', text: 'Hello from ops.', at: start }],
        ...(converted ? { lead: { name: 'Seed Lead', email: `${id}@example.test` }, visitor: { name: 'Seed Lead', email: `${id}@example.test` } } : { visitor: { name: 'Seed Visitor' } }),
        source: {},
        screensReached: [],
        completed: converted,
        durationSeconds: 60,
        createdAt: start,
        startedAt: start,
        endedAt: end,
      };
    };
    for (let i = 1; i <= 5; i += 1) db.sessions.push(seedSession(`seed-baseline-${i}`, 8, true));
    for (let i = 1; i <= 5; i += 1) db.sessions.push(seedSession(`seed-recent-${i}`, 2, false));
    fs.writeFileSync(dbFile, JSON.stringify(db));

    server = await startServer();
    const alertsRes = await fetch(`${server.base}/api/ops/alerts?windowHours=6&baselineHours=6&minSessions=5&dropThreshold=0.5`);
    assert.equal(alertsRes.status, 200, await alertsRes.clone().text().catch(() => ''));
    const alerts = await alertsRes.json();
    assert.equal(alerts.windowHours, 6);
    assert.equal(alerts.baselineHours, 6);
    assert.equal(alerts.alerts.length, 1);
    const alert = alerts.alerts[0];
    assert.equal(alert.type, 'conversion_drop');
    assert.equal(alert.demoId, flow.id);
    assert.equal(alert.severity, 'critical');
    assert.equal(alert.baseline.sessions, 5);
    assert.equal(alert.baseline.conversions, 5);
    assert.equal(alert.baseline.rate, 1);
    assert.ok(alert.recent.sessions >= 5);
    assert.ok(alert.drop >= 0.5);
    assert.match(alert.message, /conversion dropped/i);

    const noAlert = await (await fetch(`${server.base}/api/ops/alerts?windowHours=6&baselineHours=6&minSessions=5&dropThreshold=1`)).json();
    assert.equal(noAlert.alerts.length, 0);

    const overview = await (await fetch(`${server.base}/api/ops/overview?windowHours=6&baselineHours=6&minSessions=5&dropThreshold=0.5`)).json();
    assert.equal(overview.summary.alerts, 1);
    assert.equal(overview.summary.criticalAlerts, 1);
    assert.equal(overview.conversion.alerts[0].demoId, flow.id);
    assert.ok(overview.summary.activeSessions >= 1, 'active CRM session remains live');
    assert.ok(overview.live.sessions.some((session) => session.id === crmSession.id));

    const v1Unauthorized = await fetch(`${server.base}/api/v1/ops/overview`);
    assert.equal(v1Unauthorized.status, 401);
    const v1Authorized = await fetch(`${server.base}/api/v1/ops/overview?windowHours=6&baselineHours=6&minSessions=5&dropThreshold=0.5`, {
      headers: { Authorization: 'Bearer ops-test-key' },
    });
    assert.equal(v1Authorized.status, 200, await v1Authorized.clone().text().catch(() => ''));
    const v1Overview = await v1Authorized.json();
    assert.equal(v1Overview.summary.alerts, 1);
  } finally {
    if (wsLive) {
      try {
        wsLive.ws.close();
      } catch {
        /* ignore */
      }
    }
    for (const child of children) {
      try {
        if (child.exitCode === null) child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    }
    fixture.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
