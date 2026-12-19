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
  });
}

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Session export API, funnel cohorts and scheduled analytics reports', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const reports = [];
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
      reports.push({ path: req.url, body });
      if (req.url === '/fail') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('report sink down');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-analytics-'));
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
      REMONA_REPORT_INTERVAL_MS: '1000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flow = (
      await (
        await fetch(`${base}/api/flows`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Analytics Demo',
            slug: 'analytics-demo',
            product: 'Acme Analytics',
            opening: 'Hello from analytics.',
            targetUrl: `${base}/demo-app/`,
            mode: 'mapped',
            agentMode: 'scripted',
            screens: [{ id: 's1', title: 'Home', image: PNG, hotspots: [] }],
            steps: [{ say: 'Analytics walkthrough ready.', action: 'done' }],
            ab: { enabled: true, openingB: 'Shorter analytics opening.', minSessions: 5 },
          }),
        })
      ).json()
    ).flow;

    const createSession = async (variant, source) => {
      const res = await fetch(`${base}/api/flows/${flow.id}/sessions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ variant, source: { utm_source: source } }),
      });
      assert.equal(res.status, 201, await res.clone().text().catch(() => ''));
      return (await res.json()).session;
    };
    const s1 = await createSession('A', 'email');
    const s2 = await createSession('A', 'email');
    const s3 = await createSession('B', 'ads');
    const names = ['Analytics User One', 'Analytics User Two', 'Analytics User Three'];
    const emails = ['analytics1@example.com', 'analytics2@example.com', 'analytics3@example.com'];
    for (const [i, session] of [s1, s2, s3].entries()) {
      const res = await fetch(`${base}/api/sessions/${session.id}/lead`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: names[i], email: emails[i], note: `note ${i + 1}` }),
      });
      assert.equal(res.status, 200, await res.clone().text().catch(() => ''));
    }
    // Complete s1 through the mapped scripted agent so the funnel has a completed session.
    const ws = await connectWs(`ws://127.0.0.1:${port}/ws?session=${s1.id}`);
    try {
      await waitFor(() => ws.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'agent ready');
      ws.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(() => ws.messages.some((m) => m.type === 'assistant_message'), 10000, 'assistant message');
      await new Promise((r) => setTimeout(r, 3300));
      ws.ws.send(JSON.stringify({ type: 'end' }));
      await waitFor(
        async () => (await (await fetch(`${base}/api/sessions/${s1.id}`)).json()).session?.status === 'ended',
        8000,
        'session ended'
      );
    } finally {
      try {
        ws.ws.close();
      } catch {
        /* ignore */
      }
    }
    // Add user messages to s2 so engagement differs by cohort.
    const ws2 = await connectWs(`ws://127.0.0.1:${port}/ws?session=${s2.id}`);
    try {
      await waitFor(() => ws2.messages.some((m) => m.type === 'state' && m.status === 'ready'), 10000, 'agent ready 2');
      ws2.ws.send(JSON.stringify({ type: 'start', language: 'en' }));
      await waitFor(() => ws2.messages.some((m) => m.type === 'assistant_message'), 10000, 'assistant message 2');
      ws2.ws.send(JSON.stringify({ type: 'user_message', text: 'Tell me about pricing' }));
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      try {
        ws2.ws.close();
      } catch {
        /* ignore */
      }
    }
    await waitFor(
      async () => (await (await fetch(`${base}/api/sessions/${s2.id}`)).json()).session?.status === 'ended',
      8000,
      'second session ended'
    );

    // Server-side CSV export with filters.
    const csvRes = await fetch(`${base}/api/sessions/export?format=csv&demo=analytics-demo`);
    assert.equal(csvRes.status, 200, `${stderr}\n${await csvRes.clone().text().catch(() => '')}`);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="remona-sessions-/);
    const csv = await csvRes.text();
    const lines = csv.split('\n');
    assert.equal(lines.length, 4, 'header + 3 sessions');
    assert.equal(
      lines[0],
      'id,demo_id,demo,demo_name,status,start_time,length_seconds,visitor_id,visitor_email,visitor_name,company,source,page,branch,branch_label,task,language,rating,completed,ready,intelligence_score,intelligence_intent,summary'
    );
    assert.match(csv, /analytics1@example\.com/);
    assert.match(csv, /analytics2@example\.com/);
    assert.ok(csv.includes('""utm_source"":""email""'));

    const exportedJson = await (await fetch(`${base}/api/sessions/export?format=json&demo=analytics-demo&status=completed`)).json();
    assert.equal(exportedJson.count, 1);
    assert.equal(exportedJson.sessions[0].id, s1.id);
    assert.equal(exportedJson.filters.status, 'completed');
    const byQuery = await (await fetch(`${base}/api/sessions/export?format=json&demo=analytics-demo&q=${encodeURIComponent('analytics2@example.com')}`)).json();
    assert.equal(byQuery.count, 1);
    assert.equal(byQuery.sessions[0].id, s2.id);
    const withTranscript = await (await fetch(`${base}/api/sessions/export?format=json&demo=analytics-demo&include=transcript&status=completed`)).json();
    assert.ok(Array.isArray(withTranscript.sessions[0].conversation));
    const future = await (await fetch(`${base}/api/sessions/export?format=json&from=2099-01-01T00:00:00.000Z`)).json();
    assert.equal(future.count, 0);

    // API-key export and funnels endpoints.
    const key = (await (await fetch(`${base}/api/keys`, { method: 'POST', headers, body: JSON.stringify({ name: 'analytics key' }) })).json()).key;
    const apiHeaders = { Authorization: `Bearer ${key.key}` };
    const v1Export = await fetch(`${base}/api/v1/sessions/export?format=json&demo=analytics-demo`, { headers: apiHeaders });
    assert.equal(v1Export.status, 200);
    assert.equal((await v1Export.json()).count, 3);
    const v1Funnels = await fetch(`${base}/api/v1/analytics/funnels?demo=analytics-demo&groupBy=source`, { headers: apiHeaders });
    assert.equal(v1Funnels.status, 200);
    assert.equal((await v1Funnels.json()).cohorts.length, 2);

    const funnels = await (await fetch(`${base}/api/analytics/funnels?demo=analytics-demo&days=30&groupBy=week`)).json();
    assert.equal(funnels.groupBy, 'week');
    assert.equal(funnels.totals.started, 3);
    assert.equal(funnels.totals.completed, 2);
    assert.equal(funnels.totals.email, 3);
    assert.equal(funnels.totals.stages.length, 5);
    assert.equal(funnels.totals.stages[2].key, 'completed');
    assert.equal(funnels.totals.stages[2].count, 2);
    assert.equal(funnels.cohorts.length, 1);
    assert.equal(funnels.cohorts[0].started, 3);
    const bySource = await (await fetch(`${base}/api/analytics/funnels?demo=analytics-demo&groupBy=source`)).json();
    assert.equal(bySource.cohorts.find((c) => c.key === 'email').started, 2);
    assert.equal(bySource.cohorts.find((c) => c.key === 'email').completed, 2);
    assert.equal(bySource.cohorts.find((c) => c.key === 'ads').started, 1);
    const byVariant = await (await fetch(`${base}/api/analytics/funnels?demo=analytics-demo&groupBy=variant`)).json();
    assert.equal(byVariant.cohorts.find((c) => c.key === 'A').started, 2);
    assert.equal(byVariant.cohorts.find((c) => c.key === 'B').started, 1);
    const byBranch = await (await fetch(`${base}/api/analytics/funnels?demo=analytics-demo&groupBy=branch`)).json();
    assert.equal(byBranch.cohorts[0].key, 'main');
    assert.equal(byBranch.cohorts[0].started, 3);

    // Scheduled reports: validation, scheduled webhook delivery and manual send.
    const noDestination = await fetch(`${base}/api/reports/schedule`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true, frequency: 'weekly' }),
    });
    assert.equal(noDestination.status, 400);
    const invalidFrequency = await fetch(`${base}/api/reports/schedule`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ frequency: 'hourly', webhookUrl: `${fixtureBase}/report` }),
    });
    assert.equal(invalidFrequency.status, 400);
    const invalidWebhook = await fetch(`${base}/api/reports/schedule`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ webhookUrl: 'ftp://example.com/report' }),
    });
    assert.equal(invalidWebhook.status, 400);
    const saveReport = await fetch(`${base}/api/reports/schedule`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true, frequency: 'daily', webhookUrl: `${fixtureBase}/report`, days: 30 }),
    });
    assert.equal(saveReport.status, 200, `${stderr}\n${await saveReport.clone().text().catch(() => '')}`);
    const saved = await saveReport.json();
    assert.equal(saved.reporting.enabled, true);
    assert.equal(saved.reporting.frequency, 'daily');
    assert.equal(saved.reporting.days, 30);
    assert.equal(saved.due, true);

    await waitFor(() => reports.length >= 1, 8000, 'scheduled report delivery');
    const scheduledReport = reports.find((entry) => entry.path === '/report').body;
    assert.equal(scheduledReport.event, 'report');
    assert.equal(scheduledReport.trigger, 'scheduled');
    assert.equal(scheduledReport.report.days, 30);
    assert.equal(scheduledReport.report.sessionsStarted, 3);
    assert.equal(scheduledReport.report.funnel.started, 3);
    assert.equal(scheduledReport.report.funnel.completed, 2);
    assert.ok(Array.isArray(scheduledReport.report.topFindings));
    assert.equal(scheduledReport.team, undefined);
    const schedule = await (await fetch(`${base}/api/reports/schedule`)).json();
    assert.equal(schedule.reporting.lastStatus, 'sent');
    assert.ok(schedule.reporting.lastSentAt);
    assert.equal(schedule.due, false);

    const manual = await fetch(`${base}/api/reports/send`, { method: 'POST', headers, body: JSON.stringify({ days: 7 }) });
    assert.equal(manual.status, 200);
    const manualData = await manual.json();
    assert.equal(manualData.ok, true);
    assert.equal(manualData.report.days, 7);
    assert.equal(manualData.deliveries.some((d) => d.provider === 'webhook' && d.ok), true);
    await waitFor(() => reports.length >= 2, 5000, 'manual report delivery');
    assert.equal(reports[reports.length - 1].body.trigger, 'manual');

    // A failing webhook records lastStatus=lastError and ok=false.
    const failSchedule = await fetch(`${base}/api/reports/schedule`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true, frequency: 'weekly', webhookUrl: `${fixtureBase}/fail`, days: 7 }),
    });
    assert.equal(failSchedule.status, 200);
    const failed = await fetch(`${base}/api/reports/send`, { method: 'POST', headers, body: '{}' });
    const failedData = await failed.json();
    assert.equal(failedData.ok, false);
    assert.match(failedData.reporting.lastError, /webhook: HTTP 500/);
    assert.equal(failedData.reporting.lastStatus, 'failed');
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
