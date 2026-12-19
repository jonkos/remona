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
const distWorker = path.join(root, 'dist', 'meeting-worker.js');
const chromium = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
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

test('Meeting bot external worker: server enqueues and a separate worker process runs the browser bot', { timeout: 120000 }, async (t) => {
  if (!dbUrl) {
    t.skip('TEST_DATABASE_URL not set — external worker uses shared Postgres state');
    return;
  }
  if (!fs.existsSync(distServer) || !fs.existsSync(distWorker)) {
    t.skip('dist not found — run pnpm build first');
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
      return res.end(`<!doctype html><html><head><title>Worker meeting</title></head><body>
        <h1>Worker meeting</h1><input placeholder="Your name" />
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
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const fixtureBase = `http://127.0.0.1:${fixture.address().port}`;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-meeting-worker-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_URL: base,
    DATA_DIR: dataDir,
    DATABASE_URL: dbUrl,
    REMONA_PG_SYNC_INTERVAL_MS: '300',
    TTS_ENABLED: 'off',
    LLM_API_KEY: '',
    RATE_LIMIT_ENABLED: 'off',
    LOG_LEVEL: 'error',
    REMONA_MEETING_BOT: 'off',
    REMONA_MEETING_WORKER: 'external',
    REMONA_MEETING_WORKER_POLL_MS: '200',
    REMONA_MEETING_JOIN_TIMEOUT_MS: '8000',
  };
  const child = spawn(process.execPath, [distServer], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  let worker;
  let workerOut = '';
  let workerErr = '';
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.meetingBot.workerMode, 'external');
    const slug = `worker-demo-${Date.now()}`;
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Worker demo', slug, targetUrl: `${fixtureBase}/product` }),
    });
    assert.equal(flowRes.status, 201, `${stderr}\n${await flowRes.clone().text().catch(() => '')}`);
    const flow = (await flowRes.json()).flow;
    const schedRes = await fetch(`${base}/api/meetings/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flowId: flow.id,
        platform: 'meet',
        meetingUrl: `${fixtureBase}/meeting`,
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        durationMinutes: 5,
        displayName: 'Worker Bot',
      }),
    });
    assert.equal(schedRes.status, 201, await schedRes.clone().text().catch(() => ''));
    const meeting = (await schedRes.json()).meeting;
    const joinRes = await fetch(`${base}/api/meetings/${meeting.id}/join`, { method: 'POST' });
    assert.equal(joinRes.status, 202);
    const queued = (await joinRes.json()).meeting;
    assert.equal(queued.status, 'joining');

    worker = spawn(process.execPath, [distWorker, '--once'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    worker.stdout.on('data', (d) => (workerOut += d.toString()));
    worker.stderr.on('data', (d) => (workerErr += d.toString()));
    await waitFor(async () => {
      const m = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
      return m.status === 'joined' || m.status === 'failed';
    }, 25000, 'external worker to join meeting');
    const joined = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
    assert.equal(joined.status, 'joined', joined.error || workerErr || 'worker should join');
    await waitFor(() => joins.includes('Worker Bot'), 5000, 'fixture join event from worker');

    const stopRes = await fetch(`${base}/api/meetings/${meeting.id}/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`worker did not exit: ${workerErr}`)), 15000);
      worker.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await waitFor(async () => {
      const m = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
      return m.status === 'ended';
    }, 10000, 'meeting ended after external stop');
    const ended = (await (await fetch(`${base}/api/meetings/${meeting.id}`)).json()).meeting;
    assert.ok(ended.endedAt);
    assert.match(workerOut, /meeting-worker-once/);
    assert.match(workerOut, /"processed":true/);
    assert.equal(workerErr.trim(), '');
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    if (workerErr) console.error('worker stderr:\n' + workerErr);
    if (workerOut) console.error('worker stdout:\n' + workerOut);
    throw err;
  } finally {
    if (worker && worker.exitCode === null) worker.kill('SIGTERM');
    await new Promise((resolve) => fixture.close(resolve));
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
