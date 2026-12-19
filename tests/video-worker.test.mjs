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
const distWorker = path.join(root, 'dist', 'video-worker.js');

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

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function spawnWorker(dataDir) {
  const child = spawn(process.execPath, [distWorker, '--once'], {
    cwd: root,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const exit = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  return { child, exit, stdout: () => stdout, stderr: () => stderr };
}

test('External video worker: web process only enqueues; worker processes claim jobs atomically', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer) || !fs.existsSync(distWorker)) {
    t.skip('dist/server.js or dist/video-worker.js not found — run pnpm build first');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-video-worker-'));
  fs.mkdirSync(path.join(dataDir, 'videos'), { recursive: true });
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [distServer], {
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
      REMONA_VIDEO_WORKER: 'external',
      REMONA_VIDEO_CONCURRENCY: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverStderr = '';
  server.stderr.on('data', (d) => (serverStderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitFor(
      async () => {
        try {
          return (await fetch(`${base}/api/health`)).ok;
        } catch {
          return false;
        }
      },
      15000,
      'server health'
    );
    const flowRes = await fetch(`${base}/api/flows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'External Worker Demo',
        slug: 'external-worker-demo',
        targetUrl: `${base}/demo-app/`,
        mode: 'mapped',
        screens: [{ id: 's1', title: 'Home', image: '/images/screen.png', hotspots: [] }],
        steps: [{ say: 'Hello from the worker demo.', action: 'done' }],
        opening: 'Hello from the worker demo.',
      }),
    });
    assert.equal(flowRes.status, 201, serverStderr);
    const flow = (await flowRes.json()).flow;

    const seedJob = (id) => {
      const now = new Date().toISOString();
      fs.writeFileSync(
        path.join(dataDir, 'videos', `${id}.json`),
        JSON.stringify({
          id,
          flowId: flow.id,
          flowName: flow.name,
          kind: 'promo',
          status: 'queued',
          progress: 'Queued',
          formats: ['16:9'],
          outputs: [],
          template: 'clean',
          music: 'none',
          language: 'en',
          request: { useCaptions: false },
          createdAt: now,
          updatedAt: now,
        })
      );
    };
    seedJob('ext-test');

    await waitFor(async () => {
      const q = await (await fetch(`${base}/api/queue`)).json();
      return q.video.mode === 'external' && q.video.queued === 1;
    }, 10000, 'external queue visibility');
    const initialQueue = await (await fetch(`${base}/api/queue`)).json();
    assert.equal(initialQueue.video.mode, 'external');
    assert.equal(initialQueue.video.active, 0);

    // The web process must not execute the jobs itself.
    await new Promise((r) => setTimeout(r, 700));
    const stillQueued = (await (await fetch(`${base}/api/video-jobs/ext-test`)).json()).job;
    assert.equal(stillQueued.status, 'queued');
    assert.equal(stillQueued.attempts, undefined);

    const worker1 = spawnWorker(dataDir);
    const exit1 = await worker1.exit;
    assert.equal(exit1.code, 0, worker1.stderr());
    const result1 = JSON.parse(worker1.stdout().trim().split('\n').filter(Boolean).pop() || '{}');
    assert.equal(result1.event, 'video-worker-once');
    assert.equal(result1.processed, true);
    assert.equal(result1.jobId, 'ext-test');

    const afterFirst = (await (await fetch(`${base}/api/video-jobs/ext-test`)).json()).job;
    assert.equal(afterFirst.status, 'failed');
    assert.match(afterFirst.error, /Voiceover requires local TTS/);
    assert.equal(afterFirst.attempts, 1);
    assert.ok(afterFirst.startedAt);
    assert.ok(afterFirst.finishedAt);
    assert.equal(
      fs.existsSync(path.join(dataDir, 'videos', '.locks', 'ext-test.lock')),
      false,
      'the worker releases its claim lock after finishing'
    );

    // Two workers racing for the same queued job: atomic lock directories let exactly one execute it.
    seedJob('ext-race');
    const [a, b] = [spawnWorker(dataDir), spawnWorker(dataDir)];
    const [exitA, exitB] = await Promise.all([a.exit, b.exit]);
    assert.equal(exitA.code, 0, a.stderr());
    assert.equal(exitB.code, 0, b.stderr());
    const outcomes = [a, b]
      .map((w) => JSON.parse(w.stdout().trim().split('\n').filter(Boolean).pop() || '{}'))
      .filter((o) => o.processed);
    assert.equal(outcomes.length, 1, 'exactly one worker claims the job');
    assert.equal(outcomes[0].jobId, 'ext-race');

    const afterRace = (await (await fetch(`${base}/api/video-jobs/ext-race`)).json()).job;
    assert.equal(afterRace.status, 'failed');
    assert.equal(afterRace.attempts, 1, 'the job was executed only once');
    assert.match(afterRace.error, /Voiceover requires local TTS/);

    const queue = await (await fetch(`${base}/api/queue`)).json();
    assert.equal(queue.video.mode, 'external');
    assert.equal(queue.video.queued, 0);
    assert.equal(queue.video.active, 0);
  } catch (err) {
    if (serverStderr) console.error('server stderr:\n' + serverStderr);
    throw err;
  } finally {
    server.kill('SIGTERM');
    await Promise.race([new Promise((r) => server.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
