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
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('Meeting bot: schedule, auto-join, manual join, stop and cancel', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  if (!fs.existsSync(chromium)) {
    t.skip(`Chromium not found at ${chromium}`);
    return;
  }
  const joins = [];
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fixture.local');
    if (url.pathname === '/meeting') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<!doctype html><html><head><title>Mock meeting</title></head><body>
        <h1>Mock meeting</h1>
        <input placeholder="Your name" />
        <button type="button" id="join">Join now</button>
        <div id="joined" hidden>You joined the meeting</div>
        <script>
          document.getElementById('join').addEventListener('click', function () {
            var name = document.querySelector('input').value || '';
            fetch('/joined?name=' + encodeURIComponent(name)).catch(function () {});
            document.body.dataset.joined = '1';
            document.getElementById('joined').hidden = false;
            document.getElementById('joined').setAttribute('data-meeting-joined', '1');
          });
        </script>
      </body></html>`);
    }
    if (url.pathname === '/joined') {
      joins.push(url.searchParams.get('name') || '');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.pathname === '/product') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<html><body><h1>Product fixture</h1></body></html>');
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-meeting-bot-'));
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
      REMONA_MEETING_BOT: 'on',
      REMONA_MEETING_SCHEDULER_INTERVAL_MS: '300',
      REMONA_MEETING_JOIN_TIMEOUT_MS: '8000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Meeting demo', slug: 'meeting-demo', targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;

    const schedule = async (body) => {
      const res = await fetch(`${base}/api/meetings/schedule`, { method: 'POST', headers, body: JSON.stringify(body) });
      return { res, data: await res.json() };
    };
    const getMeeting = async (id) => (await (await fetch(`${base}/api/meetings/${id}`)).json()).meeting;

    // Validation
    const noFlow = await schedule({ flowId: 'missing', meetingUrl: `${fixtureBase}/meeting` });
    assert.equal(noFlow.res.status, 404);
    const badUrl = await schedule({ flowId: flow.id, meetingUrl: 'not-a-url' });
    assert.equal(badUrl.res.status, 400);

    // Manual join: the bot fills the name, clicks Join now and stays until stopped.
    const future = new Date(Date.now() + 10 * 60_000).toISOString();
    const { res: s1Res, data: s1Data } = await schedule({
      flowId: flow.id,
      platform: 'meet',
      meetingUrl: `${fixtureBase}/meeting`,
      scheduledAt: future,
      durationMinutes: 1,
      displayName: 'Remona Bot',
      note: 'manual join test',
    });
    assert.equal(s1Res.status, 201, `${stderr}\n${JSON.stringify(s1Data)}`);
    const m1 = s1Data.meeting;
    assert.equal(m1.status, 'scheduled');
    assert.equal(m1.displayName, 'Remona Bot');
    assert.equal(m1.platform, 'meet');

    const joinRes = await fetch(`${base}/api/meetings/${m1.id}/join`, { method: 'POST' });
    assert.equal(joinRes.status, 202, await joinRes.clone().text().catch(() => ''));
    await waitFor(async () => {
      const m = await getMeeting(m1.id);
      return m.status === 'joined' || m.status === 'failed';
    }, 20000, 'manual meeting bot joined');
    const joined1 = await getMeeting(m1.id);
    assert.equal(joined1.status, 'joined', joined1.error || 'bot should join mock meeting');
    assert.ok(joined1.joinedAt);
    assert.match(joined1.detail || '', /Joined: Mock meeting/);
    await waitFor(() => joins.includes('Remona Bot'), 5000, 'fixture join event for manual bot');
    assert.ok(joins.includes('Remona Bot'));

    const stopRes = await fetch(`${base}/api/meetings/${m1.id}/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    await waitFor(async () => (await getMeeting(m1.id)).status === 'ended', 10000, 'manual bot ended');
    const ended1 = await getMeeting(m1.id);
    assert.ok(ended1.endedAt);

    // Scheduler auto-joins a due meeting without a manual /join call.
    const { res: s2Res, data: s2Data } = await schedule({
      flowId: flow.id,
      platform: 'custom',
      meetingUrl: `${fixtureBase}/meeting`,
      scheduledAt: new Date(Date.now() + 600).toISOString(),
      durationMinutes: 1,
      displayName: 'Scheduled Bot',
    });
    assert.equal(s2Res.status, 201, JSON.stringify(s2Data));
    const m2 = s2Data.meeting;
    await waitFor(async () => {
      const m = await getMeeting(m2.id);
      return m.status === 'joined' || m.status === 'failed' || m.status === 'ended';
    }, 20000, 'scheduled meeting auto-join');
    const auto = await getMeeting(m2.id);
    assert.equal(auto.status, 'joined', auto.error || 'scheduler should auto-join due meeting');
    await waitFor(() => joins.includes('Scheduled Bot'), 5000, 'fixture join event for scheduled bot');
    assert.ok(joins.includes('Scheduled Bot'));
    await fetch(`${base}/api/meetings/${m2.id}/stop`, { method: 'POST' });
    await waitFor(async () => (await getMeeting(m2.id)).status === 'ended', 10000, 'scheduled bot ended');

    // Cancelled scheduled meetings never join.
    const { res: s3Res, data: s3Data } = await schedule({
      flowId: flow.id,
      platform: 'zoom',
      meetingUrl: `${fixtureBase}/meeting`,
      scheduledAt: new Date(Date.now() + 60_000).toISOString(),
      durationMinutes: 5,
      displayName: 'Never Bot',
    });
    assert.equal(s3Res.status, 201);
    const m3 = s3Data.meeting;
    const cancel = await fetch(`${base}/api/meetings/${m3.id}/cancel`, { method: 'POST' });
    assert.equal(cancel.status, 200);
    assert.equal((await cancel.json()).meeting.status, 'cancelled');
    const joinCancelled = await fetch(`${base}/api/meetings/${m3.id}/join`, { method: 'POST' });
    assert.equal(joinCancelled.status, 400);

    const list = await (await fetch(`${base}/api/meetings`)).json();
    assert.ok(list.meetings.some((m) => m.id === m1.id && m.status === 'ended'));
    assert.ok(list.meetings.some((m) => m.id === m2.id && m.status === 'ended'));
    assert.ok(list.meetings.some((m) => m.id === m3.id && m.status === 'cancelled'));
    assert.ok(!joins.includes('Never Bot'));

    // Deleting a meeting removes it from the list.
    const del = await fetch(`${base}/api/meetings/${m3.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    const afterDelete = await (await fetch(`${base}/api/meetings/${m3.id}`)).status;
    assert.equal(afterDelete, 404);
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
