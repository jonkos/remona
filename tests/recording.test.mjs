import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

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

test('Session video recording and deeper analytics', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-rec-'));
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
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    await waitHealth(base);
    const sessRes = await fetch(`${base}/api/flows/acme-demo/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: { utm_source: 'test-recording' } }),
    });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('ws error')));
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('agent ready timeout')), 20000);
      const handler = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'state' && msg.status === 'ready') {
          clearTimeout(timer);
          ws.removeEventListener('message', handler);
          resolve();
        }
      };
      ws.addEventListener('message', handler);
    });
    ws.send(JSON.stringify({ type: 'start', visitor: { email: 'video@example.com' }, language: 'en' }));
    await new Promise((r) => setTimeout(r, 900));
    ws.send(JSON.stringify({ type: 'end' }));

    const deadline = Date.now() + 10000;
    let session = null;
    while (Date.now() < deadline) {
      const data = await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json();
      session = data.session;
      if (session.recording && session.recording.status !== 'recording') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(session, 'session fetched');
    assert.equal(session.recording?.status, 'ready', session.recording?.error || 'recording not ready');
    assert.match(session.recording.videoUrl, /^\/recordings\/[a-zA-Z0-9_-]+\.mp4\?exp=\d+&sig=[a-f0-9]+$/);
    const unsignedRes = await fetch(`${base}${session.recording.videoUrl.split('?')[0]}`);
    assert.equal(unsignedRes.status, 403, 'unsigned recording URL must be rejected');
    const videoRes = await fetch(`${base}${session.recording.videoUrl}`);
    assert.equal(videoRes.status, 200);
    assert.match(videoRes.headers.get('content-type') || '', /video\/mp4/);
    const video = Buffer.from(await videoRes.arrayBuffer());
    assert.ok(video.length > 1000, 'expected MP4 bytes');
    try {
      ws.close();
    } catch {
      /* ignore */
    }

    const insightsRes = await fetch(`${base}/api/dashboard/insights?days=7`);
    assert.equal(insightsRes.status, 200);
    const insights = await insightsRes.json();
    assert.equal(insights.sessions_started, 1);
    assert.ok(insights.completion_rate >= 0);
    assert.ok(Array.isArray(insights.by_day) && insights.by_day.length === 7);
    assert.ok(Array.isArray(insights.by_demo) && insights.by_demo.length === 1);
    assert.equal(insights.by_demo[0].sessions, 1);
    assert.ok(Array.isArray(insights.by_source));
    assert.equal(insights.by_source[0].source, 'test-recording');
    assert.ok(Array.isArray(insights.by_page));
    assert.ok(insights.by_page.length >= 1);
    assert.ok(Array.isArray(insights.dropoff));
    assert.ok(insights.dropoff.length >= 1);
    assert.equal(insights.dropoff[0].step, 1);
    assert.ok(Array.isArray(insights.exit_screens));
    assert.ok(insights.exit_screens.length >= 1);
    assert.ok(insights.funnel && insights.funnel.started === 1);
    assert.ok(insights.recordings >= 1);
    assert.equal(typeof insights.ratings, 'object');
  } catch (err) {
    if (stderr) console.error('server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
