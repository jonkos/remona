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
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not become healthy');
}

test('Video batch export expands selected demos and templates; music setting is validated', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-videobatch-'));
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
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const jsonHeaders = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const create = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: 'Batch demo',
        slug: 'batch-demo',
        targetUrl: 'http://127.0.0.1:1/unreachable',
        videoMusic: 'soft',
        steps: [{ say: 'One.' }],
      }),
    });
    assert.equal(create.status, 201, await create.clone().text().catch(() => ''));
    const flow = (await create.json()).flow;
    assert.equal(flow.videoMusic, 'soft');

    // Invalid music value rejected.
    const badMusic = await fetch(`${base}/api/flows/${flow.id}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ videoMusic: 'loud' }),
    });
    assert.equal(badMusic.status, 400);

    // Unknown flow or empty selection refuses.
    const empty = await fetch(`${base}/api/videos/batch`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ flowIds: ['does-not-exist'], templates: ['clean'] }),
    });
    assert.equal(empty.status, 400);

    const batch = await fetch(`${base}/api/videos/batch`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        flowIds: [flow.id],
        formats: ['16:9'],
        templates: ['clean', 'bold', 'minimal'],
        music: 'upbeat',
      }),
    });
    assert.equal(batch.status, 202, `${stderr}\n${await batch.clone().text().catch(() => '')}`);
    const data = await batch.json();
    assert.equal(data.jobs.length, 3);
    assert.deepEqual(data.jobs.map((j) => j.template).sort(), ['bold', 'clean', 'minimal']);
    assert.ok(data.jobs.every((j) => j.music === 'upbeat'));
    assert.ok(data.jobs.every((j) => j.formats.includes('16:9')));

    // Jobs fail fast because the target URL is unreachable; no render hangs.
    for (const job of data.jobs) {
      let status = job.status;
      for (let i = 0; i < 30 && status !== 'failed' && status !== 'ready'; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const res = await fetch(`${base}/api/video-jobs/${job.id}`);
        status = (await res.json()).job.status;
      }
      assert.ok(status === 'failed' || status === 'ready', `unexpected batch job status: ${status}`);
    }
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
