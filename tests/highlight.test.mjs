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

test('Brand kit and highlight clip from session recording', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run `pnpm build` first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendemo-highlight-'));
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
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Highlight demo',
        product: 'Acme Invoicing',
        targetUrl: `${base}/demo-app/`,
        language: 'en',
        brandColor: '#12ab34',
        brandAccent: '#3344ff',
        brandTagline: 'Invoicing for small teams',
        brandLogo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
        videoTemplate: 'bold',
        ctaLabel: 'Book a demo',
        ctaUrl: 'https://example.com/demo',
        steps: [
          { say: 'Welcome to the demo.', action: 'click', matchText: 'New Invoice' },
          { say: 'This is where you create an invoice.', action: 'wait', ms: 400 },
          { say: 'Ask me anything.', action: 'done' },
        ],
      }),
    });
    assert.equal(flowRes.status, 201, await flowRes.clone().text().catch(() => ''));
    const flow = (await flowRes.json()).flow;
    assert.equal(flow.brandColor, '#12ab34');
    assert.equal(flow.brandAccent, '#3344ff');
    assert.equal(flow.brandTagline, 'Invoicing for small teams');
    assert.equal(flow.videoTemplate, 'bold');

    const sessRes = await fetch(`${base}/api/flows/${flow.id}/sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${sess.wsUrl}`);
    const events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type !== 'frame' && msg.type !== 'cursor') events.push(msg);
    });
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
    ws.send(JSON.stringify({ type: 'start', language: 'en' }));
    await new Promise((r) => setTimeout(r, 1200));
    ws.send(JSON.stringify({ type: 'user_message', text: 'How do I create an invoice?' }));
    await new Promise((r) => setTimeout(r, 1800));
    ws.send(JSON.stringify({ type: 'end' }));

    // Wait for the session recording to finish.
    let session = null;
    const recDeadline = Date.now() + 15000;
    while (Date.now() < recDeadline) {
      const data = await (await fetch(`${base}/api/sessions/${sess.session.id}`)).json();
      session = data.session;
      if (session.recording && session.recording.status !== 'recording') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.equal(session.recording?.status, 'ready', session.recording?.error || 'recording not ready');
    try {
      ws.close();
    } catch {
      /* ignore */
    }

    const hlRes = await fetch(`${base}/api/sessions/${sess.session.id}/highlight`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formats: ['16:9', '9:16'] }),
    });
    assert.equal(hlRes.status, 202, await hlRes.clone().text().catch(() => ''));
    let job = (await hlRes.json()).job;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline && job.status !== 'ready' && job.status !== 'failed') {
      await new Promise((r) => setTimeout(r, 500));
      job = (await (await fetch(`${base}/api/video-jobs/${job.id}`)).json()).job;
    }
    assert.equal(job.status, 'ready', job.error || 'highlight export failed');
    assert.equal(job.kind, 'highlight');
    assert.equal(job.sessionId, sess.session.id);
    assert.equal(job.outputs.length, 2);
    const wide = job.outputs.find((o) => o.format === '16:9');
    const tall = job.outputs.find((o) => o.format === '9:16');
    assert.equal(wide.width, 1280);
    assert.equal(tall.width, 720);
    assert.equal(tall.height, 1280);
    const unsignedVideo = await fetch(`${base}${wide.url.split('?')[0]}`);
    assert.equal(unsignedVideo.status, 403, 'unsigned video URL must be rejected');
    for (const out of [wide, tall]) {
      const res = await fetch(`${base}${out.url}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /video\/mp4/);
      assert.ok((await res.arrayBuffer()).byteLength > 5000, `expected MP4 bytes for ${out.format}`);
    }
    const captionsRes = await fetch(`${base}${job.captionsUrl}`);
    assert.equal(captionsRes.status, 200);
    const captions = await captionsRes.text();
    assert.match(captions, /-->|Agent:|Visitor:|Highlight demo/);
    assert.ok(job.durationSeconds > 0);
  } catch (err) {
    if (stderr) console.error('highlight server stderr:\n' + stderr);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
