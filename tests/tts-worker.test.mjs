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
const distWorker = path.join(root, 'dist', 'tts-worker.js');
const distTts = path.join(root, 'dist', 'tts.js');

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

test('TTS worker: web synthesize routes to REMONA_TTS_WORKER_URL and the worker exposes health/synthesize', { timeout: 60000 }, async (t) => {
  if (!fs.existsSync(distWorker) || !fs.existsSync(distTts)) {
    t.skip('dist not found — run pnpm build first');
    return;
  }
  const calls = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push({ url: req.url, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ hash: 'workerhash', file: '/tmp/worker.wav', mime: 'audio/wav', durationSeconds: 1.5, audioUrl: '/audio/workerhash.wav', engine: 'kokoro', voice: 'af_heart' }));
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockUrl = `http://127.0.0.1:${mock.address().port}`;
  try {
    process.env.REMONA_TTS_WORKER_URL = mockUrl;
    const { synthesize } = await import(`../dist/tts.js?test=${Date.now()}`);
    const audio = await synthesize('Hello from the web process', 'en', 'voice-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/synthesize');
    assert.deepEqual(calls[0].body, { text: 'Hello from the web process', language: 'en', voiceProfileId: 'voice-1' });
    assert.equal(audio.hash, 'workerhash');
    assert.equal(audio.audioUrl, '/audio/workerhash.wav');
  } finally {
    await new Promise((resolve) => mock.close(resolve));
  }

  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-tts-worker-'));
  const worker = spawn(process.execPath, [distWorker], {
    cwd: root,
    env: {
      ...process.env,
      REMONA_TTS_WORKER_URL: '',
      REMONA_TTS_WORKER_HOST: '127.0.0.1',
      REMONA_TTS_WORKER_PORT: String(port),
      DATA_DIR: dataDir,
      TTS_ENABLED: 'off',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  worker.stdout.on('data', (d) => (out += d.toString()));
  worker.stderr.on('data', (d) => (err += d.toString()));
  try {
    const deadline = Date.now() + 15000;
    let health = null;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) { health = await res.json(); break; }
      } catch { /* retry */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(health?.ok, `worker did not start: ${out}\n${err}`);
    assert.equal(health.tts.enabled, false);
    const res = await fetch(`http://127.0.0.1:${port}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'disabled', language: 'en' }),
    });
    assert.equal(res.status, 200);
    assert.equal(await res.json(), null);
    const missing = await fetch(`http://127.0.0.1:${port}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '' }),
    });
    assert.equal(missing.status, 400);
  } finally {
    worker.kill('SIGTERM');
    await Promise.race([new Promise((r) => worker.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
    if (worker.exitCode === null && worker.signalCode === null) worker.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
