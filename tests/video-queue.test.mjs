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
const poster = path.join(root, 'web', 'public', 'site', 'poster-promo.jpg');
const kokoro = path.join(root, 'models', 'kokoro', 'kokoro-v1.0.onnx');
const ttsPython = path.join(root, '.venv-tts', 'bin', 'python');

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

async function startServer(env) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [distServer], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_URL: base,
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  await waitHealth(base);
  return {
    base,
    stderr: () => stderr,
    stop: async () => {
      child.kill('SIGTERM');
      await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

test('Durable video queue: crash recovery, bounded concurrency and queue status', { timeout: 120000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }

  // 1) A job persisted as "running" by a previous process is requeued and finished/failed after restart.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-video-queue-'));
  fs.mkdirSync(path.join(dataDir, 'videos'), { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(
    path.join(dataDir, 'videos', 'resume-test.json'),
    JSON.stringify({
      id: 'resume-test',
      flowId: 'acme-demo',
      flowName: 'Acme Invoicing',
      kind: 'promo',
      status: 'running',
      progress: 'Rendering frames…',
      formats: ['16:9'],
      outputs: [],
      template: 'clean',
      music: 'none',
      language: 'en',
      request: { useCaptions: false },
      attempts: 1,
      createdAt: now,
      updatedAt: now,
    })
  );
  let server = await startServer({ DATA_DIR: dataDir, TTS_ENABLED: 'off', REMONA_VIDEO_CONCURRENCY: '1' });
  try {
    await waitFor(async () => {
      const res = await fetch(`${server.base}/api/video-jobs/resume-test`);
      if (!res.ok) return false;
      const job = (await res.json()).job;
      return job.status === 'failed' || job.status === 'ready';
    }, 30000, 'resumed job settling');
    const resumed = (await (await fetch(`${server.base}/api/video-jobs/resume-test`)).json()).job;
    assert.equal(resumed.status, 'failed', 'TTS is off in this server, so the requeued job fails cleanly');
    assert.match(resumed.error, /Voiceover requires local TTS/);
    assert.equal(resumed.attempts, 2, 'restart adds an attempt');
    assert.equal(resumed.progress, 'Failed');
    assert.ok(resumed.finishedAt, 'finishedAt is recorded');
    await waitFor(async () => {
      const q = await (await fetch(`${server.base}/api/queue`)).json();
      return q.video.active === 0 && q.video.queued === 0;
    }, 10000, 'queue idle');
    const queue = await (await fetch(`${server.base}/api/queue`)).json();
    assert.equal(queue.video.concurrency, 1);
    assert.equal(queue.video.scheduled, 0);
    const health = await (await fetch(`${server.base}/api/health`)).json();
    assert.equal(health.queue.video.concurrency, 1);
  } finally {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  // 2) With local TTS available, mapped demo renders queue behind REMONA_VIDEO_CONCURRENCY.
  if (!fs.existsSync(poster) || !fs.existsSync(kokoro) || !fs.existsSync(ttsPython)) {
    t.skip('local TTS/image assets missing — skipping concurrency check');
    return;
  }
  const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-video-queue-run-'));
  fs.mkdirSync(path.join(dataDir2, 'images'), { recursive: true });
  fs.copyFileSync(poster, path.join(dataDir2, 'images', 'screen.jpg'));
  server = await startServer({
    DATA_DIR: dataDir2,
    TTS_ENABLED: 'on',
    TTS_CLOUD_FIRST: 'off',
    REMONA_VIDEO_CONCURRENCY: '1',
  });
  try {
    const headers = { 'Content-Type': 'application/json' };
    const createRes = await fetch(`${server.base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Queue render demo',
        slug: 'queue-render-demo',
        product: 'Acme Invoicing',
        targetUrl: `${server.base}/demo-app/`,
        mode: 'mapped',
        screens: [{ id: 's1', title: 'Home', image: '/images/screen.jpg', hotspots: [] }],
        steps: [{ say: 'Hello from the queue test.', action: 'done' }],
        opening: 'Hello from the queue test.',
      }),
    });
    assert.equal(createRes.status, 201, await createRes.clone().text().catch(() => ''));
    const flow = (await createRes.json()).flow;
    const jobs = [];
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${server.base}/api/flows/${flow.id}/video`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ formats: ['16:9'], useCaptions: false, template: 'clean', music: 'none' }),
      });
      assert.equal(res.status, 202, await res.clone().text().catch(() => ''));
      jobs.push((await res.json()).job);
    }
    const qNow = await (await fetch(`${server.base}/api/queue`)).json();
    assert.equal(qNow.video.concurrency, 1);
    assert.ok(qNow.video.active <= 1, `at most one active job, got ${qNow.video.active}`);
    assert.ok(qNow.video.scheduled <= 3);
    const listNow = (await (await fetch(`${server.base}/api/flows/${flow.id}/videos`)).json()).jobs;
    assert.ok(listNow.filter((j) => j.status === 'running').length <= 1, 'only one job runs at a time');
    assert.ok(listNow.some((j) => j.status === 'queued') || qNow.video.queued > 0, 'later jobs wait in the queue');

    await waitFor(async () => {
      const list = (await (await fetch(`${server.base}/api/flows/${flow.id}/videos`)).json()).jobs;
      return list.length === 3 && list.every((j) => j.status === 'ready' || j.status === 'failed');
    }, 90000, 'all queued jobs settling');
    const list = (await (await fetch(`${server.base}/api/flows/${flow.id}/videos`)).json()).jobs;
    for (const job of list) {
      assert.equal(job.status, 'ready', `job ${job.id} should render: ${job.error || ''}`);
      assert.ok(job.attempts >= 1);
      assert.ok(job.startedAt);
      assert.ok(job.finishedAt);
      assert.equal(job.outputs.length, 1);
    }
    await waitFor(async () => {
      const q = await (await fetch(`${server.base}/api/queue`)).json();
      return q.video.active === 0 && q.video.queued === 0;
    }, 10000, 'render queue idle');
  } catch (err) {
    if (server.stderr()) console.error('server stderr:\n' + server.stderr());
    throw err;
  } finally {
    await server.stop();
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }
});
